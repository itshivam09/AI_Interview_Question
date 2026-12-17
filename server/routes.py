import os
import sys
import uuid
import json
import secrets
import datetime
from typing import Optional
from dotenv import dotenv_values
from fastapi import APIRouter, UploadFile, File, Header, Depends, HTTPException
from sqlalchemy.orm import Session

# Ensure server folder is in Python path for intra-folder imports
SERVER_DIR = os.path.dirname(os.path.abspath(__file__))
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

from database import get_db
from models import Resume, RAGChunk, InterviewSession, InterviewQuestion, InterviewAnswer, User, OTPCode
from schemas import (
    StartInterviewRequest,
    SubmitAnswerRequest,
    UploadResumeTextRequest,
    AnalyzeJDRequest,
    HintRequest,
    FollowUpRequest,
    SubmitFollowUpRequest,
    RegisterRequest,
    VerifyRegistrationRequest,
    LoginRequest,
    SendOTPRequest,
    VerifyOTPRequest,
    GoogleAuthRequest,
)
from rag_service import RAGService
from ai_interviewer import AIInterviewer
from auth_service import (
    get_env_setting,
    hash_password,
    verify_password,
    hash_otp,
    create_access_token,
    decode_access_token,
    send_mobile_otp_sms,
    send_email_otp,
    verify_google_id_token,
)

ROOT_DIR = os.path.abspath(os.path.join(SERVER_DIR, ".."))
ENV_PATH = os.path.join(ROOT_DIR, ".env") if os.path.exists(os.path.join(ROOT_DIR, ".env")) else ".env"
MAX_RESUME_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_GUEST_INTERVIEWS = 2

router = APIRouter(prefix="/api", tags=["Interview API"])
rag_service = RAGService()
ai_interviewer = AIInterviewer()


def _serialize_user(user: User) -> dict:
    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "phone": user.phone,
        "auth_provider": user.auth_provider,
    }


def get_optional_user(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """Decode Bearer JWT if supplied; return None for guest requests."""
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    user_id = decode_access_token(token)
    if not user_id:
        return None
    return db.query(User).filter_by(id=user_id).first()


def require_user(user: Optional[User] = Depends(get_optional_user)) -> User:
    """Reject unauthenticated requests with 401."""
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
    return user


def _claim_guest_sessions(db: Session, guest_id: Optional[str], user_id: int) -> None:
    """Link anonymous guest sessions from this browser to the newly logged-in user."""
    if not guest_id:
        return
    db.query(InterviewSession).filter(
        InterviewSession.guest_id == guest_id,
        InterviewSession.user_id.is_(None),
    ).update({"user_id": user_id}, synchronize_session=False)
    db.commit()


def _verify_session_access(session: InterviewSession, user: Optional[User], x_guest_id: Optional[str]) -> None:
    """Ensure private user sessions are only accessible to their owner."""
    if session.user_id is not None:
        if not user or user.id != session.user_id:
            raise HTTPException(status_code=403, detail="You are not authorized to access this interview session.")
    elif session.guest_id and x_guest_id and session.guest_id != x_guest_id:
        raise HTTPException(status_code=403, detail="Guest session mismatch. Please sign in to view saved reports.")


def resolve_api_key(explicit_key: Optional[str] = None, header_key: Optional[str] = None) -> Optional[str]:
    """Dynamically get Gemini API key from request, header, or .env file."""
    env_vals = dotenv_values(ENV_PATH) if os.path.exists(ENV_PATH) else dotenv_values(".env")
    key = (
        explicit_key
        or header_key
        or env_vals.get("GEMINI_API_KEY")
        or env_vals.get("GOOGLE_API_KEY")
        or os.environ.get("GEMINI_API_KEY")
        or os.environ.get("GOOGLE_API_KEY")
    )
    return str(key).strip("'\" ") if key else None


def _index_resume_in_db(raw_text: str, filename: str, db: Session, api_key: Optional[str] = None) -> dict:
    """Shared helper: parse sections, chunk text, embed with Gemini (if key available), and save to SQLite."""
    sections = rag_service.parse_resume_sections(raw_text)
    resume = Resume(filename=filename, full_text=raw_text, parsed_sections=json.dumps(sections))
    db.add(resume)
    db.commit()
    db.refresh(resume)

    chunks = rag_service.chunk_resume(sections)
    chunk_texts = [c.get("text", "") for c in chunks]
    embeddings = rag_service.embed_texts(chunk_texts, api_key=api_key)
    embedding_mode = "gemini" if embeddings else "tfidf"

    for idx, c in enumerate(chunks):
        emb_json = json.dumps(embeddings[idx]) if embeddings else "[]"
        db.add(RAGChunk(
            resume_id=resume.id,
            chunk_index=idx,
            section_name=c.get("section", "GENERAL"),
            chunk_text=c.get("text", ""),
            embedding=emb_json,
        ))
    db.commit()

    return {
        "success": True,
        "resume_id": resume.id,
        "filename": resume.filename,
        "detected_sections": list(sections.keys()),
        "chunks_indexed": len(chunks),
        "embedding_mode": embedding_mode,
        "text_preview": raw_text[:300] + "...",
    }


def _find_question(db: Session, session_id: str, question_id: int, fallback_index: int) -> InterviewQuestion:
    """Lookup question by primary ID, then q_index, then current session index."""
    question = (
        db.query(InterviewQuestion).filter_by(id=question_id, session_id=session_id).first()
        or db.query(InterviewQuestion).filter_by(q_index=question_id, session_id=session_id).first()
        or db.query(InterviewQuestion).filter_by(q_index=fallback_index, session_id=session_id).first()
    )
    if not question:
        raise HTTPException(status_code=404, detail="Question not found in current session.")
    return question


@router.get("/health")
def health_check():
    """Check API status and verify if an API key is available."""
    return {
        "status": "online",
        "timestamp": datetime.datetime.utcnow().isoformat(),
        "has_server_gemini_key": bool(resolve_api_key()),
    }


@router.get("/auth/config")
def get_auth_config(x_guest_id: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Return Google Client ID and guest interview quota status."""
    used = 0
    if x_guest_id:
        used = db.query(InterviewSession).filter(
            InterviewSession.guest_id == x_guest_id,
            InterviewSession.user_id.is_(None),
        ).count()
    return {
        "google_client_id": get_env_setting("GOOGLE_CLIENT_ID"),
        "guest_limit": MAX_GUEST_INTERVIEWS,
        "guest_used": used,
        "guest_remaining": max(0, MAX_GUEST_INTERVIEWS - used),
    }


@router.get("/auth/me")
def get_me(user: User = Depends(require_user)):
    """Verify active token and return current user profile."""
    return {"user": _serialize_user(user)}


def _issue_and_send_otp(db: Session, target: str) -> tuple[str, str]:
    """Generate a 6-digit OTP, store its hash, and deliver via Email or SMS (or dev fallback)."""
    is_email = "@" in target
    otp = f"{secrets.randbelow(900000) + 100000}"
    record = OTPCode(
        phone=target,
        otp_hash=hash_otp(target, otp),
        expires_at=datetime.datetime.utcnow() + datetime.timedelta(minutes=5),
    )
    db.add(record)
    db.commit()

    try:
        delivery = send_email_otp(target, otp) if is_email else send_mobile_otp_sms(target, otp)
    except RuntimeError as err:
        raise HTTPException(status_code=500, detail=str(err))
    return otp, delivery


def _verify_otp_record(db: Session, target: str, otp_code: str) -> None:
    """Validate latest unused OTP for target; increments attempts or marks used."""
    record = (
        db.query(OTPCode)
        .filter(OTPCode.phone == target, OTPCode.used.is_(False))
        .order_by(OTPCode.created_at.desc())
        .first()
    )
    if not record or record.expires_at < datetime.datetime.utcnow():
        raise HTTPException(status_code=400, detail="OTP expired or not requested.")
    if record.attempts >= 5:
        raise HTTPException(status_code=429, detail="Too many failed attempts. Please request a new OTP.")
    if record.otp_hash != hash_otp(target, otp_code.strip()):
        record.attempts += 1
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid OTP code.")
    record.used = True
    db.commit()


@router.post("/auth/register")
def register_user(req: RegisterRequest, db: Session = Depends(get_db)):
    """Create unverified account and send 6-digit verification OTP to email before login."""
    email = req.email.strip().lower() if req.email else None
    phone = req.phone.strip() if req.phone else None
    if not email or "@" not in email or "." not in email.split("@", 1)[-1]:
        raise HTTPException(status_code=400, detail="A valid email address is required for OTP verification.")
    if len(req.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    existing_email = db.query(User).filter_by(email=email).first()
    if existing_email and existing_email.is_verified:
        raise HTTPException(status_code=409, detail="An account with this email already exists. Please sign in.")
    if phone:
        existing_phone = db.query(User).filter_by(phone=phone).first()
        if existing_phone and (not existing_email or existing_phone.id != existing_email.id):
            raise HTTPException(status_code=409, detail="An account with this mobile number already exists.")

    if existing_email and not existing_email.is_verified:
        existing_email.name = req.name.strip() or existing_email.name
        existing_email.phone = phone or existing_email.phone
        existing_email.password_hash = hash_password(req.password)
        db.commit()
    else:
        user = User(
            name=req.name.strip() or "Candidate",
            email=email,
            phone=phone,
            password_hash=hash_password(req.password),
            auth_provider="password",
            is_verified=False,
        )
        db.add(user)
        db.commit()

    otp, delivery = _issue_and_send_otp(db, email)
    return {
        "requires_verification": True,
        "email": email,
        "delivery": delivery,
        "message": "OTP sent. Check your email." if delivery == "email" else "OTP generated (Dev mode).",
        "dev_otp": otp if delivery == "dev" else None,
    }


@router.post("/auth/verify-registration")
def verify_registration(req: VerifyRegistrationRequest, db: Session = Depends(get_db)):
    """Verify signup email OTP, activate account, and issue JWT token."""
    email = req.email.strip().lower()
    user = db.query(User).filter_by(email=email).first()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found. Please register first.")

    _verify_otp_record(db, email, req.otp)
    user.is_verified = True
    db.commit()
    db.refresh(user)
    _claim_guest_sessions(db, req.guest_id, user.id)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": _serialize_user(user)}


@router.post("/auth/login")
def login_user(req: LoginRequest, db: Session = Depends(get_db)):
    """Authenticate user via email or phone + password; prompts OTP if unverified."""
    ident = req.identifier.strip()
    user = (
        db.query(User).filter_by(email=ident.lower()).first()
        or db.query(User).filter_by(phone=ident).first()
    )
    if not user or not verify_password(req.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email/phone or password.")

    if not getattr(user, "is_verified", True) and user.email:
        otp, delivery = _issue_and_send_otp(db, user.email)
        return {
            "requires_verification": True,
            "email": user.email,
            "delivery": delivery,
            "message": "OTP sent. Check your email.",
            "dev_otp": otp if delivery == "dev" else None,
        }

    _claim_guest_sessions(db, req.guest_id, user.id)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": _serialize_user(user)}


@router.post("/auth/send-otp")
def send_otp(req: SendOTPRequest, db: Session = Depends(get_db)):
    """Generate a 6-digit OTP for Email or Mobile login."""
    raw_target = (req.identifier or req.phone or "").strip()
    is_email = "@" in raw_target
    target = raw_target.lower() if is_email else raw_target

    if is_email:
        if "." not in target.split("@", 1)[-1] or len(target) < 5:
            raise HTTPException(status_code=400, detail="Please enter a valid email address.")
    elif len(target) < 8:
        raise HTTPException(status_code=400, detail="Please enter a valid email address or mobile number.")

    otp, delivery = _issue_and_send_otp(db, target)
    msg = (
        "OTP sent. Check your email." if delivery == "email"
        else "OTP sent. Check your mobile messages." if delivery == "sms"
        else "OTP generated (Dev mode — add SMTP_EMAIL & SMTP_APP_PASSWORD in .env for real email delivery)."
    )
    return {
        "success": True,
        "message": msg,
        "delivery": delivery,
        "dev_otp": otp if delivery == "dev" else None,
    }


@router.post("/auth/verify-otp")
def verify_otp(req: VerifyOTPRequest, db: Session = Depends(get_db)):
    """Verify 6-digit OTP for Email or Mobile and sign in or auto-register the user."""
    raw_target = (req.identifier or req.phone or "").strip()
    is_email = "@" in raw_target
    target = raw_target.lower() if is_email else raw_target

    _verify_otp_record(db, target, req.otp)
    user = db.query(User).filter_by(email=target).first() if is_email else db.query(User).filter_by(phone=target).first()
    if not user:
        default_name = target.split("@")[0] if is_email else f"User {target[-4:]}"
        user = User(
            name=(req.name or default_name).strip(),
            email=target if is_email else None,
            phone=None if is_email else target,
            auth_provider="otp",
            is_verified=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    else:
        user.is_verified = True
        db.commit()

    _claim_guest_sessions(db, req.guest_id, user.id)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": _serialize_user(user)}


@router.post("/auth/google")
def google_login(req: GoogleAuthRequest, db: Session = Depends(get_db)):
    """Verify Google Sign-In ID token and log in or create the user account."""
    try:
        info = verify_google_id_token(req.credential)
    except ValueError as err:
        raise HTTPException(status_code=401, detail=str(err))

    user = (
        db.query(User).filter_by(google_sub=info["sub"]).first()
        or (db.query(User).filter_by(email=info["email"].lower()).first() if info.get("email") else None)
    )
    if not user:
        user = User(
            name=info["name"],
            email=info["email"].lower() if info.get("email") else None,
            auth_provider="google",
            google_sub=info["sub"],
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    elif not user.google_sub:
        user.google_sub = info["sub"]
        db.commit()

    _claim_guest_sessions(db, req.guest_id, user.id)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": _serialize_user(user)}


@router.post("/upload-resume")
async def upload_resume(
    file: UploadFile = File(...),
    x_api_key: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    """Step 1A: Upload resume PDF/DOCX/TXT, validate size, parse sections, and index RAG chunks."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="No file provided")
    if not file.filename.lower().endswith((".pdf", ".docx", ".txt")):
        raise HTTPException(status_code=400, detail="Only .pdf, .docx, and .txt files are supported.")

    file_bytes = await file.read()
    if len(file_bytes) > MAX_RESUME_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds the 10MB limit.")

    raw_text = rag_service.extract_text_from_file(file_bytes, file.filename)
    if not raw_text or len(raw_text.strip()) < 50:
        raise HTTPException(status_code=400, detail="Could not extract readable text from resume.")

    return _index_resume_in_db(raw_text, file.filename, db, api_key=resolve_api_key(None, x_api_key))


@router.post("/upload-resume-text")
def upload_resume_text(
    req: UploadResumeTextRequest,
    x_api_key: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    """Step 1B: Index pasted plain-text resume directly."""
    cleaned = req.resume_text.strip()
    if len(cleaned) < 50:
        raise HTTPException(status_code=400, detail="Please paste at least 50 characters of resume text.")
    return _index_resume_in_db(cleaned, req.filename, db, api_key=resolve_api_key(req.api_key, x_api_key))


@router.post("/sample-resume")
def load_sample_resume(x_api_key: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Step 1C: Load built-in sample_resume.txt for instant testing."""
    sample_path = os.path.join(SERVER_DIR, "sample_resume.txt")
    if not os.path.exists(sample_path):
        raise HTTPException(status_code=404, detail="sample_resume.txt not found on server.")
    with open(sample_path, "r", encoding="utf-8") as f:
        raw_text = f.read()
    return _index_resume_in_db(raw_text, "sample_resume.txt", db, api_key=resolve_api_key(None, x_api_key))


@router.post("/analyze-jd")
def analyze_jd(
    req: AnalyzeJDRequest,
    x_api_key: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    """Compare uploaded resume against a pasted Job Description for skill-gap analysis."""
    resume = db.query(Resume).filter_by(id=req.resume_id).first()
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")
    return ai_interviewer.analyze_job_description(
        resume_text=resume.full_text,
        job_description=req.job_description,
        target_role=req.target_role,
        api_key_override=resolve_api_key(req.api_key, x_api_key),
    )


@router.post("/start-interview")
def start_interview(
    req: StartInterviewRequest,
    x_api_key: Optional[str] = Header(None),
    x_guest_id: Optional[str] = Header(None),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Step 2: Generate tailored questions (enforces 2-interview limit for guests)."""
    guest_remaining = None
    if not user and x_guest_id:
        used = db.query(InterviewSession).filter(
            InterviewSession.guest_id == x_guest_id,
            InterviewSession.user_id.is_(None),
        ).count()
        if used >= MAX_GUEST_INTERVIEWS:
            raise HTTPException(
                status_code=403,
                detail="Guest limit reached (2/2 free interviews used). Please create an account or sign in to continue.",
            )
        guest_remaining = MAX_GUEST_INTERVIEWS - (used + 1)

    resume = db.query(Resume).filter_by(id=req.resume_id).first()
    if not resume:
        raise HTTPException(status_code=404, detail="Resume not found")

    sections = json.loads(resume.parsed_sections or "{}")
    chunks = db.query(RAGChunk).filter_by(resume_id=resume.id).all()
    chunk_dicts = [{"section": c.section_name, "text": c.chunk_text} for c in chunks]

    questions = ai_interviewer.generate_interview_questions(
        resume_sections=sections,
        chunks_sample=chunk_dicts,
        target_role=req.target_role,
        difficulty=req.difficulty,
        num_questions=req.total_questions,
        interview_mode=req.interview_mode,
        job_description=req.job_description,
        api_key_override=resolve_api_key(req.api_key, x_api_key),
    )

    session_id = str(uuid.uuid4())
    session = InterviewSession(
        id=session_id,
        resume_id=resume.id,
        user_id=user.id if user else None,
        guest_id=x_guest_id or "",
        target_role=req.target_role,
        difficulty=req.difficulty,
        interview_mode=req.interview_mode,
        job_description=req.job_description or "",
        total_questions=len(questions),
        current_question_index=1,
        status="in_progress",
    )
    db.add(session)

    first_question = None
    for idx, q in enumerate(questions, 1):
        db.add(InterviewQuestion(
            session_id=session_id,
            q_index=idx,
            question_text=q.get("question", ""),
            category=q.get("category", "Technical"),
            resume_context=q.get("resume_context", ""),
            ideal_points=json.dumps(q.get("ideal_points", [])),
        ))
        if idx == 1:
            first_question = {
                "q_index": 1,
                "question_text": q.get("question", ""),
                "category": q.get("category", "Technical"),
                "resume_context": q.get("resume_context", ""),
            }
    db.commit()

    return {
        "session_id": session_id,
        "target_role": req.target_role,
        "difficulty": req.difficulty,
        "interview_mode": req.interview_mode,
        "total_questions": len(questions),
        "guest_remaining": guest_remaining,
        "first_question": first_question,
    }


@router.get("/session/{session_id}/question/{q_index}")
def get_question(
    session_id: str,
    q_index: int,
    x_guest_id: Optional[str] = Header(None),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Step 3: Retrieve a specific question and candidate answer if already given."""
    session = db.query(InterviewSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Interview session not found")
    _verify_session_access(session, user, x_guest_id)

    question = db.query(InterviewQuestion).filter_by(session_id=session_id, q_index=q_index).first()
    if not question:
        raise HTTPException(status_code=404, detail="Question not found")

    ans = db.query(InterviewAnswer).filter_by(question_id=question.id).first()
    ans_data = {
        "candidate_answer": ans.candidate_answer,
        "score": ans.score,
        "correctness_status": ans.correctness_status,
        "feedback": ans.feedback,
        "strengths": json.loads(ans.strengths or "[]"),
        "improvements": json.loads(ans.improvements or "[]"),
        "ideal_answer_summary": ans.ideal_answer_summary,
        "evaluated_by": getattr(ans, "evaluated_by", "ai") or "ai",
        "rag_evidence": [],
    } if ans else None

    return {
        "session_id": session_id,
        "q_index": question.q_index,
        "question_id": question.id,
        "question_text": question.question_text,
        "category": question.category,
        "resume_context": question.resume_context,
        "total_questions": session.total_questions,
        "is_answered": ans is not None,
        "answer_data": ans_data,
    }


@router.post("/session/{session_id}/hint")
def get_question_hint(
    session_id: str,
    req: HintRequest,
    x_guest_id: Optional[str] = Header(None),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Provide a subtle nudge derived from the question's ideal evaluation points."""
    session = db.query(InterviewSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Interview session not found")
    _verify_session_access(session, user, x_guest_id)

    question = _find_question(db, session_id, req.question_id, session.current_question_index)
    ideal_points = json.loads(question.ideal_points or "[]")
    hint_msg = (
        f"Try addressing concepts like: {', '.join(ideal_points[:2])}."
        if ideal_points
        else "Break your answer into architecture, concrete tools, and measurable trade-offs."
    )
    return {"hint": hint_msg, "hints_used": 1}


@router.post("/session/{session_id}/submit-answer")
def submit_answer(
    session_id: str,
    req: SubmitAnswerRequest,
    x_api_key: Optional[str] = Header(None),
    x_guest_id: Optional[str] = Header(None),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Step 4: Evaluate candidate answer with hybrid RAG resume verification and grading."""
    session = db.query(InterviewSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(
            status_code=404,
            detail="Session expired or not found (server was restarted). Please start a new interview session.",
        )
    _verify_session_access(session, user, x_guest_id)

    question = _find_question(db, session_id, req.question_id, session.current_question_index)
    api_key = resolve_api_key(req.api_key, x_api_key)

    # Fetch RAG context (uses Gemini embeddings if stored, else TF-IDF)
    chunks = db.query(RAGChunk).filter_by(resume_id=session.resume_id).all()
    relevant_chunks = rag_service.retrieve_relevant_chunks(
        query=f"{question.question_text} {req.candidate_answer[:200]}",
        chunk_texts=[c.chunk_text for c in chunks],
        chunk_metadata=[{"section": c.section_name} for c in chunks],
        top_k=3,
        chunk_embeddings=[json.loads(c.embedding or "[]") for c in chunks],
        api_key=api_key,
    )

    eval_result = ai_interviewer.evaluate_candidate_answer(
        question_text=question.question_text,
        category=question.category,
        resume_context=question.resume_context,
        ideal_points=json.loads(question.ideal_points or "[]"),
        candidate_answer=req.candidate_answer,
        relevant_rag_chunks=relevant_chunks,
        api_key_override=api_key,
    )

    ans = db.query(InterviewAnswer).filter_by(question_id=question.id).first() or InterviewAnswer(
        question_id=question.id, session_id=session.id
    )
    ans.candidate_answer = req.candidate_answer
    ans.score = eval_result["score"]
    ans.correctness_status = eval_result["correctness_status"]
    ans.is_correct = eval_result["is_correct"]
    ans.feedback = eval_result["feedback"]
    ans.strengths = json.dumps(eval_result["strengths"])
    ans.improvements = json.dumps(eval_result["improvements"])
    ans.ideal_answer_summary = eval_result["ideal_answer_summary"]
    ans.evaluated_by = eval_result.get("evaluated_by", "ai")
    ans.submitted_at = datetime.datetime.utcnow()
    db.add(ans)

    if question.q_index >= session.current_question_index and question.q_index < session.total_questions:
        session.current_question_index = question.q_index + 1
    db.commit()

    has_next = question.q_index < session.total_questions
    return {
        "success": True,
        "evaluation": eval_result,
        "has_next": has_next,
        "next_q_index": question.q_index + 1 if has_next else None,
        "is_final_question": not has_next,
    }


@router.post("/session/{session_id}/followup")
def create_followup(
    session_id: str,
    req: FollowUpRequest,
    x_api_key: Optional[str] = Header(None),
    x_guest_id: Optional[str] = Header(None),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Generate an adaptive follow-up probe for the current question."""
    session = db.query(InterviewSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Interview session not found")
    _verify_session_access(session, user, x_guest_id)

    question = _find_question(db, session_id, req.question_id, session.current_question_index)
    ans = db.query(InterviewAnswer).filter_by(question_id=question.id).first()
    if not ans:
        raise HTTPException(status_code=404, detail="Submit your primary answer before requesting a follow-up.")

    return ai_interviewer.generate_followup_question(
        question_text=question.question_text,
        candidate_answer=ans.candidate_answer,
        ideal_points=json.loads(question.ideal_points or "[]"),
        api_key_override=resolve_api_key(req.api_key, x_api_key),
    )


@router.post("/session/{session_id}/submit-followup")
def submit_followup(
    session_id: str,
    req: SubmitFollowUpRequest,
    x_api_key: Optional[str] = Header(None),
    x_guest_id: Optional[str] = Header(None),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Evaluate follow-up response and update the question's score."""
    session = db.query(InterviewSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Interview session not found")
    _verify_session_access(session, user, x_guest_id)

    question = _find_question(db, session_id, req.question_id, session.current_question_index)
    ans = db.query(InterviewAnswer).filter_by(question_id=question.id).first()
    if not ans:
        raise HTTPException(status_code=404, detail="Answer record not found")

    result = ai_interviewer.evaluate_followup_answer(
        followup_question=req.followup_question,
        followup_answer=req.followup_answer,
        original_score=ans.score,
        api_key_override=resolve_api_key(req.api_key, x_api_key),
    )

    ans.followup_question = req.followup_question
    ans.followup_answer = req.followup_answer
    ans.score = result["updated_score"]
    ans.correctness_status = "Correct" if ans.score >= 8.0 else "Partially Correct" if ans.score >= 5.0 else "Incorrect"
    ans.is_correct = ans.score >= 7.5
    db.commit()
    return result


@router.get("/session/{session_id}/scorecard")
def get_scorecard(
    session_id: str,
    x_api_key: Optional[str] = Header(None),
    x_guest_id: Optional[str] = Header(None),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Step 5: Generate complete scorecard, statistics, and hiring decision."""
    session = db.query(InterviewSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Interview session not found")
    _verify_session_access(session, user, x_guest_id)

    questions = db.query(InterviewQuestion).filter_by(session_id=session_id).order_by(InterviewQuestion.q_index).all()
    qa_list = []
    for q in questions:
        ans = db.query(InterviewAnswer).filter_by(question_id=q.id).first()
        qa_list.append({
            "q_index": q.q_index,
            "question_id": q.id,
            "question": q.question_text,
            "category": q.category,
            "resume_context": q.resume_context,
            "candidate_answer": ans.candidate_answer if ans else "Not Answered",
            "score": ans.score if ans else 0.0,
            "correctness_status": ans.correctness_status if ans else "Incorrect",
            "is_correct": ans.is_correct if ans else False,
            "feedback": ans.feedback if ans else "Candidate did not submit an answer.",
            "strengths": json.loads(ans.strengths) if (ans and ans.strengths) else [],
            "improvements": json.loads(ans.improvements) if (ans and ans.improvements) else ["Answer was omitted."],
            "ideal_answer_summary": ans.ideal_answer_summary if ans else "",
        })

    summary = ai_interviewer.generate_overall_scorecard(
        questions_and_answers=qa_list,
        target_role=session.target_role,
        difficulty=session.difficulty,
        api_key_override=resolve_api_key(None, x_api_key),
    )

    session.overall_score = summary["overall_score"]
    session.correct_count = summary["correct_count"]
    session.partially_correct_count = summary["partially_correct_count"]
    session.incorrect_count = summary["incorrect_count"]
    session.hiring_recommendation = summary["hiring_recommendation"]
    session.summary_feedback = summary["summary_feedback"]
    session.skill_breakdown = json.dumps(summary["skill_breakdown"])
    session.status = "completed"
    session.completed_at = datetime.datetime.utcnow()
    db.commit()

    return {
        "session_id": session.id,
        "target_role": session.target_role,
        "difficulty": session.difficulty,
        "interview_mode": getattr(session, "interview_mode", "Mixed") or "Mixed",
        "total_questions": session.total_questions,
        "overall_score": summary["overall_score"],
        "correct_count": summary["correct_count"],
        "partially_correct_count": summary["partially_correct_count"],
        "incorrect_count": summary["incorrect_count"],
        "hiring_recommendation": summary["hiring_recommendation"],
        "summary_feedback": summary["summary_feedback"],
        "top_strengths": summary.get("top_strengths", []),
        "areas_for_growth": summary.get("areas_for_growth", []),
        "skill_breakdown": summary["skill_breakdown"],
        "questions_review": qa_list,
    }


@router.get("/sessions")
def list_sessions(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """Return past interview sessions belonging strictly to the authenticated user."""
    sessions = (
        db.query(InterviewSession)
        .filter_by(user_id=user.id)
        .order_by(InterviewSession.created_at.desc())
        .limit(30)
        .all()
    )
    return {
        "sessions": [
            {
                "session_id": s.id,
                "target_role": s.target_role,
                "difficulty": s.difficulty,
                "interview_mode": getattr(s, "interview_mode", "Mixed") or "Mixed",
                "total_questions": s.total_questions,
                "current_question_index": s.current_question_index,
                "status": s.status,
                "overall_score": s.overall_score,
                "hiring_recommendation": s.hiring_recommendation,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in sessions
        ]
    }


@router.delete("/session/{session_id}")
def delete_session(
    session_id: str,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    """Delete an interview session owned by the authenticated user."""
    session = db.query(InterviewSession).filter_by(id=session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.user_id != user.id:
        raise HTTPException(status_code=403, detail="You are not authorized to delete this session.")
    db.query(InterviewAnswer).filter_by(session_id=session_id).delete()
    db.delete(session)
    db.commit()
    return {"success": True}
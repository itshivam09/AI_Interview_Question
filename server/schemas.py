from typing import Optional
from pydantic import BaseModel


class UploadResumeTextRequest(BaseModel):
    resume_text: str
    filename: str = "Pasted_Resume.txt"
    api_key: Optional[str] = None


class AnalyzeJDRequest(BaseModel):
    resume_id: int
    job_description: str
    target_role: str = ""
    api_key: Optional[str] = None


class StartInterviewRequest(BaseModel):
    resume_id: int
    target_role: str
    difficulty: str = "Mid-Level"
    interview_mode: str = "Mixed"
    total_questions: int = 5
    job_description: Optional[str] = None
    api_key: Optional[str] = None


class SubmitAnswerRequest(BaseModel):
    question_id: int
    candidate_answer: str
    api_key: Optional[str] = None


class HintRequest(BaseModel):
    question_id: int
    api_key: Optional[str] = None


class FollowUpRequest(BaseModel):
    question_id: int
    api_key: Optional[str] = None


class SubmitFollowUpRequest(BaseModel):
    question_id: int
    followup_question: str
    followup_answer: str
    api_key: Optional[str] = None


class RegisterRequest(BaseModel):
    name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    password: str
    guest_id: Optional[str] = None


class VerifyRegistrationRequest(BaseModel):
    email: str
    otp: str
    guest_id: Optional[str] = None


class LoginRequest(BaseModel):
    identifier: str
    password: str
    guest_id: Optional[str] = None


class SendOTPRequest(BaseModel):
    identifier: Optional[str] = None
    phone: Optional[str] = None


class VerifyOTPRequest(BaseModel):
    identifier: Optional[str] = None
    phone: Optional[str] = None
    otp: str
    name: Optional[str] = None
    guest_id: Optional[str] = None


class GoogleAuthRequest(BaseModel):
    credential: str
    guest_id: Optional[str] = None

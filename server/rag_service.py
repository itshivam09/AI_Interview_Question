import io
import re
import numpy as np
from typing import List, Dict, Optional
from pypdf import PdfReader
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

# Common section keywords in resumes
SECTION_KEYWORDS = {
    "SUMMARY": ["summary", "profile", "objective", "about me"],
    "SKILLS": ["skills", "technologies", "competencies", "tools"],
    "PROJECTS": ["projects", "key projects", "academic projects"],
    "EXPERIENCE": ["experience", "employment", "work history", "internship"],
    "EDUCATION": ["education", "academic", "qualifications"],
    "CERTIFICATIONS": ["certification", "licenses", "awards", "achievements"]
}


class RAGService:
    """
    4-Step Hybrid RAG Pipeline:
    1. extract_text_from_file   -> Read PDF, DOCX, or TXT
    2. parse_resume_sections    -> Group text into sections (SKILLS, PROJECTS, etc.)
    3. chunk_resume             -> Split text into small searchable paragraphs
    4. embed_texts & retrieve   -> Semantic Gemini embeddings (with TF-IDF fallback)
    """
    def __init__(self, gemini_api_key: Optional[str] = None):
        self.api_key = gemini_api_key

    def extract_text_from_file(self, file_bytes: bytes, filename: str) -> str:
        """Step 1: Extract text from PDF, DOCX, or TXT file."""
        lower = filename.lower()
        if lower.endswith(".pdf"):
            reader = PdfReader(io.BytesIO(file_bytes))
            return "\n\n".join(page.extract_text().strip() for page in reader.pages if page.extract_text())

        if lower.endswith(".docx"):
            from docx import Document
            doc = Document(io.BytesIO(file_bytes))
            paragraphs = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
            return "\n\n".join(paragraphs)

        return file_bytes.decode("utf-8", errors="replace").strip()

    def parse_resume_sections(self, text: str) -> Dict[str, str]:
        """Step 2: Group resume text into logical sections."""
        sections: Dict[str, List[str]] = {"GENERAL": []}
        current_sec = "GENERAL"

        for line in text.splitlines():
            cleaned = line.strip()
            if not cleaned:
                continue

            # Check if line looks like a section header
            line_lower = re.sub(r"[#\*\-\:\d\.]+", " ", cleaned).strip().lower()
            if len(line_lower) < 40:
                matched = next((sec for sec, words in SECTION_KEYWORDS.items() if any(w in line_lower for w in words)), None)
                if matched:
                    current_sec = matched
                    sections.setdefault(current_sec, [])
                    continue

            sections.setdefault(current_sec, []).append(cleaned)

        return {sec: "\n".join(lines) for sec, lines in sections.items() if lines}

    def chunk_resume(self, sections: Dict[str, str], max_words: int = 180) -> List[Dict[str, str]]:
        """Step 3: Split sections into small paragraph chunks for AI retrieval."""
        chunks = []
        for sec, content in sections.items():
            paragraphs = [p.strip() for p in content.split("\n\n") if p.strip()]
            for p in paragraphs:
                words = p.split()
                if len(words) <= max_words:
                    if len(words) >= 4:
                        chunks.append({"section": sec, "text": p})
                else:
                    for i in range(0, len(words), max_words - 20):
                        sub = " ".join(words[i:i + max_words])
                        if len(sub.split()) >= 4:
                            chunks.append({"section": sec, "text": sub})

        return chunks or [{"section": "GENERAL", "text": " ".join(sections.values())}]

    def embed_texts(self, texts: List[str], api_key: Optional[str] = None) -> Optional[List[List[float]]]:
        """Generate dense vector embeddings using Gemini; returns None if unavailable."""
        key = api_key or self.api_key
        if not key or not texts:
            return None
        try:
            from google import genai
            client = genai.Client(api_key=str(key).strip("'\" "))
            for model in ("gemini-embedding-001", "text-embedding-004"):
                try:
                    res = client.models.embed_content(model=model, contents=texts)
                    if getattr(res, "embeddings", None):
                        return [list(e.values) for e in res.embeddings]
                except Exception:
                    continue
        except Exception:
            pass
        return None

    def retrieve_relevant_chunks(
        self,
        query: str,
        chunk_texts: List[str],
        chunk_metadata: List[Dict],
        top_k: int = 3,
        chunk_embeddings: Optional[List[List[float]]] = None,
        api_key: Optional[str] = None,
    ) -> List[Dict]:
        """Step 4: Search top matching chunks using Gemini embeddings, with TF-IDF fallback."""
        if not chunk_texts:
            return []

        # 1. Semantic Dense Embedding Search (if stored embeddings + API key exist)
        effective_key = api_key or self.api_key
        if (
            chunk_embeddings
            and len(chunk_embeddings) == len(chunk_texts)
            and all(isinstance(e, list) and len(e) > 0 for e in chunk_embeddings)
            and effective_key
        ):
            q_embs = self.embed_texts([query], api_key=effective_key)
            if q_embs:
                q_vec = np.array(q_embs[0], dtype=float)
                q_norm = np.linalg.norm(q_vec) or 1.0
                scores = []
                for emb in chunk_embeddings:
                    c_vec = np.array(emb, dtype=float)
                    c_norm = np.linalg.norm(c_vec) or 1.0
                    scores.append(float(np.dot(q_vec, c_vec) / (q_norm * c_norm)))

                top_indices = np.argsort(scores)[::-1][:top_k]
                return [
                    {
                        "text": chunk_texts[i],
                        "section": chunk_metadata[i].get("section", "GENERAL"),
                        "similarity": round(float(scores[i]), 4),
                    }
                    for i in top_indices
                ]

        # 2. TF-IDF Sparse Search Fallback
        try:
            vectorizer = TfidfVectorizer(ngram_range=(1, 2), stop_words="english")
            tfidf_matrix = vectorizer.fit_transform(chunk_texts)
            query_vec = vectorizer.transform([query])
            scores = cosine_similarity(query_vec, tfidf_matrix).flatten()

            top_indices = np.argsort(scores)[::-1][:top_k]
            return [
                {
                    "text": chunk_texts[i],
                    "section": chunk_metadata[i].get("section", "GENERAL"),
                    "similarity": round(float(scores[i]), 4)
                }
                for i in top_indices
            ]
        except Exception:
            # 3. Simple keyword matching fallback
            q_words = set(query.lower().split())
            scored = sorted(
                enumerate(chunk_texts),
                key=lambda item: len(q_words.intersection(set(item[1].lower().split()))),
                reverse=True
            )
            return [
                {"text": text, "section": chunk_metadata[i].get("section", "GENERAL"), "similarity": 0.5}
                for i, text in scored[:top_k]
            ]
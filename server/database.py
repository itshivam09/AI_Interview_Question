import os
import sys
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker

SERVER_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.abspath(os.path.join(SERVER_DIR, ".."))
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

DEFAULT_DB_PATH = os.path.join(ROOT_DIR, "interview_rag.db").replace(os.sep, "/")
DATABASE_URL = os.environ.get("DATABASE_URL", f"sqlite:///{DEFAULT_DB_PATH}")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

IS_SQLITE = DATABASE_URL.startswith("sqlite")
engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if IS_SQLITE else {},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def init_db():
    import models  # noqa: F401 (Ensure all models are registered with Base.metadata)
    Base.metadata.create_all(bind=engine)

    if not IS_SQLITE:
        return

    # Purani SQLite tables me naye columns safely add karne ke liye
    migrations = [
        ("users", "is_verified", "BOOLEAN DEFAULT 1"),
        ("interview_sessions", "user_id", "INTEGER"),
        ("interview_sessions", "guest_id", "VARCHAR(100) DEFAULT ''"),
        ("interview_sessions", "interview_mode", "VARCHAR(50) DEFAULT 'Mixed'"),
        ("interview_sessions", "job_description", "TEXT DEFAULT ''"),
        ("interview_answers", "evaluated_by", "VARCHAR(20) DEFAULT 'ai'"),
        ("interview_answers", "followup_question", "TEXT DEFAULT ''"),
        ("interview_answers", "followup_answer", "TEXT DEFAULT ''"),
    ]
    with engine.begin() as conn:
        for table, col, col_type in migrations:
            existing_cols = [
                row[1] for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()
            ]
            if col not in existing_cols:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_type}"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
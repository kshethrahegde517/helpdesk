from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", extra="ignore")

    database_url: str
    test_database_url: str | None = None
    # Optional folder containing libpq (e.g. PostgreSQL's bin dir) for psycopg's pure-Python mode,
    # needed where compiled driver wheels are blocked (e.g. Windows Application Control).
    libpq_dir: str | None = None
    secret_key: str = Field(min_length=32)

    access_token_minutes: int = 480
    cookie_name: str = "hd_session"
    cookie_secure: bool = False
    cors_origins: list[str] = ["http://localhost:3000"]

    max_failed_logins: int = 5
    lockout_minutes: int = 15

    upload_dir: Path = BASE_DIR / "storage" / "attachments"
    max_upload_mb: int = 10
    max_files_per_upload: int = 5
    allowed_extensions: list[str] = [
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".txt", ".log", ".csv",
        ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".zip",
    ]

    # Fraction of an SLA target that, once elapsed, marks the ticket "At Risk".
    sla_at_risk_ratio: float = 0.75

    log_dir: Path = BASE_DIR / "logs"

    @field_validator("allowed_extensions")
    @classmethod
    def _lower_ext(cls, v: list[str]) -> list[str]:
        return [e.lower() if e.startswith(".") else f".{e.lower()}" for e in v]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]


settings = get_settings()

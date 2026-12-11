from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", extra="ignore")

    # PostgreSQL connection. No defaults: every machine sets its own in .env.
    db_host: str
    db_port: int = Field(ge=1, le=65535)
    db_name: str
    db_user: str
    db_password: str = ""  # may be empty when the server uses trust/pgpass authentication
    test_db_name: str | None = None  # database the test suite uses, on the same server
    # Optional folder containing libpq (e.g. PostgreSQL's bin dir) for psycopg's pure-Python mode,
    # needed where compiled driver wheels are blocked (e.g. Windows Application Control).
    libpq_dir: str | None = None
    secret_key: str = Field(min_length=32)

    # Where `python -m app` serves the API. PORT has no default: set it in .env.
    host: str = "127.0.0.1"
    port: int | None = Field(default=None, ge=1, le=65535)

    access_token_minutes: int = 480
    cookie_name: str = "hd_session"
    cookie_secure: bool = False
    cors_origins: list[str] = []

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

    @property
    def database_url(self) -> str:
        # URL.create escapes special characters in the user name and password.
        return URL.create(
            "postgresql+psycopg", username=self.db_user, password=self.db_password or None,
            host=self.db_host, port=self.db_port, database=self.db_name,
        ).render_as_string(hide_password=False)

    @field_validator("allowed_extensions")
    @classmethod
    def _lower_ext(cls, v: list[str]) -> list[str]:
        return [e.lower() if e.startswith(".") else f".{e.lower()}" for e in v]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]


settings = get_settings()

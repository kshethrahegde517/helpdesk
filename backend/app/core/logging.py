import logging
from logging.handlers import RotatingFileHandler

from app.core.config import settings


def configure_logging() -> None:
    settings.log_dir.mkdir(parents=True, exist_ok=True)
    fmt = logging.Formatter("%(asctime)s %(levelname)s [%(name)s] %(message)s")

    root = logging.getLogger()
    if any(getattr(h, "_helpdesk", False) for h in root.handlers):
        return
    root.setLevel(logging.INFO)

    file_handler = RotatingFileHandler(settings.log_dir / "app.log", maxBytes=5_000_000, backupCount=5, encoding="utf-8")
    file_handler.setFormatter(fmt)
    file_handler._helpdesk = True  # type: ignore[attr-defined]

    error_handler = RotatingFileHandler(settings.log_dir / "error.log", maxBytes=5_000_000, backupCount=5, encoding="utf-8")
    error_handler.setLevel(logging.ERROR)
    error_handler.setFormatter(fmt)
    error_handler._helpdesk = True  # type: ignore[attr-defined]

    console = logging.StreamHandler()
    console.setFormatter(fmt)
    console._helpdesk = True  # type: ignore[attr-defined]

    root.addHandler(file_handler)
    root.addHandler(error_handler)
    root.addHandler(console)

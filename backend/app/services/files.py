"""Secure attachment storage: extension allow-list, size cap, random server-side names,
files kept outside any public web root and partitioned per tenant."""

import mimetypes
import uuid
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile

from app.core.config import settings
from app.core.deps import bad_request

CHUNK = 1024 * 1024


@dataclass
class StoredFile:
    original_filename: str
    stored_filename: str
    content_type: str
    size_bytes: int
    path: Path


def _safe_name(name: str) -> str:
    name = Path(name or "file").name.replace("\x00", "")
    return name[:255] or "file"


def tenant_dir(tenant_id: int) -> Path:
    d = settings.upload_dir / str(tenant_id)
    d.mkdir(parents=True, exist_ok=True)
    return d


def validate_uploads(files: list[UploadFile]) -> list[UploadFile]:
    files = [f for f in files if f and f.filename]
    if len(files) > settings.max_files_per_upload:
        raise bad_request(f"You can attach at most {settings.max_files_per_upload} files at once")
    for f in files:
        ext = Path(f.filename).suffix.lower()
        if ext not in settings.allowed_extensions:
            raise bad_request(f"File type '{ext or 'unknown'}' is not allowed")
    return files


async def save_upload(tenant_id: int, upload: UploadFile) -> StoredFile:
    original = _safe_name(upload.filename or "file")
    ext = Path(original).suffix.lower()
    stored = f"{uuid.uuid4().hex}{ext}"
    path = tenant_dir(tenant_id) / stored
    limit = settings.max_upload_mb * 1024 * 1024
    size = 0
    try:
        with path.open("wb") as out:
            while chunk := await upload.read(CHUNK):
                size += len(chunk)
                if size > limit:
                    raise bad_request(f"'{original}' exceeds the {settings.max_upload_mb} MB limit")
                out.write(chunk)
        if size == 0:
            raise bad_request(f"'{original}' is empty")
    except Exception:
        path.unlink(missing_ok=True)
        raise
    content_type = mimetypes.guess_type(original)[0] or "application/octet-stream"
    return StoredFile(original, stored, content_type, size, path)


def stored_path(tenant_id: int, stored_filename: str) -> Path:
    return settings.upload_dir / str(tenant_id) / Path(stored_filename).name

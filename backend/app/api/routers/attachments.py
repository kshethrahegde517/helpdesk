from fastapi import APIRouter
from fastapi.responses import FileResponse

from app.core.deps import DB, TenantMember, not_found
from app.models import Attachment
from app.services import tickets as svc
from app.services.files import stored_path

router = APIRouter(prefix="/attachments", tags=["attachments"])


@router.get("/{attachment_id}")
def download(attachment_id: int, user: TenantMember, db: DB) -> FileResponse:
    att = db.get(Attachment, attachment_id)
    if not att or att.tenant_id != user.tenant_id:
        raise not_found("Attachment")
    svc.get_ticket(db, user, att.ticket_id)  # enforces ticket visibility for this user
    if att.is_internal and not svc.is_support(user):
        raise not_found("Attachment")
    path = stored_path(att.tenant_id, att.stored_filename)
    if not path.is_file():
        raise not_found("Attachment file")
    return FileResponse(
        path,
        media_type=att.content_type,
        filename=att.original_filename,
        content_disposition_type="attachment",
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"},
    )

"""Images a user has chosen to keep with their conversations. Only their owner can reach them."""

import uuid

from fastapi import APIRouter
from starlette.responses import Response

from app.api.deps import CurrentPrincipal, DbDep
from app.services import images

router = APIRouter(prefix="/images", tags=["images"])


@router.get("/{image_id}", response_class=Response, responses={200: {"content": {"image/*": {}}}})
async def get_image(image_id: uuid.UUID, principal: CurrentPrincipal, db: DbDep) -> Response:
    image = await images.find(db, principal.user.id, image_id)
    return Response(image.data, media_type=image.media_type, headers={"Content-Disposition": "inline"})


@router.delete("/{image_id}", status_code=204)
async def delete_image(image_id: uuid.UUID, principal: CurrentPrincipal, db: DbDep) -> None:
    await images.remove(db, principal.user.id, image_id)


@router.delete("", status_code=204)
async def delete_all_images(principal: CurrentPrincipal, db: DbDep) -> None:
    """Delete every image kept for this user. The conversations stay."""
    await images.remove(db, principal.user.id)

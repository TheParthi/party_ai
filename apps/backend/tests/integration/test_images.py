import base64
import io
import json
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from PIL import Image
from sqlalchemy import func, select, update

from app.core.security import AccessClaims, create_access_token
from app.models import MessageImage
from app.models.enums import TaskType
from app.schemas.asks import ImageAction
from app.services import images
from tests.integration.ai_support import ASK, BACKUP, PRIMARY, Events, Platform, answer, failure, parse_events

IMAGE = "/api/v1/answer/image"
SETTINGS = "/api/v1/settings"
ME = "/api/v1/auth/me"


def picture(kind: str = "PNG", size: tuple[int, int] = (64, 32), mode: str = "RGB", **options: Any) -> str:
    output = io.BytesIO()
    Image.new(mode, size, "red" if mode == "RGB" else 0).save(output, kind, **options)
    return base64.b64encode(output.getvalue()).decode()


def ask(**values: Any) -> dict[str, Any]:
    return {"images": [{"data": picture()}], **values}


@pytest.fixture
async def vision(platform: Platform) -> Platform:
    for url in (PRIMARY, BACKUP):
        await platform.edit_model(url, supports_image_input=True)
    await platform.route(TaskType.IMAGE, PRIMARY, BACKUP)
    return platform


def sent(platform: Platform, call: int = -1) -> list[dict[str, Any]]:
    messages: list[dict[str, Any]] = json.loads(platform.mock.calls[call].request.content)["messages"]
    return messages


async def test_a_captured_problem_follows_the_preferences(user: httpx.AsyncClient, vision: Platform) -> None:
    vision.on(PRIMARY, answer("Done."))
    await user.patch(
        ME, json={"preferences": {"programming_language": "Java", "question_type": "PROGRAMMING"}}
    )
    await user.post(IMAGE, json=ask(action="QUESTION"))
    system = sent(vision)[0]["content"]
    assert "write it in Java" in system and "The user expects a programming problem" in system
    await user.post(IMAGE, json=ask(action="EXTRACT_TEXT"))
    assert "Java" not in sent(vision)[0]["content"]


async def kept(platform: Platform) -> int:
    async with platform.sessions() as session:
        return await session.scalar(select(func.count()).select_from(MessageImage)) or 0


@pytest.mark.parametrize("kind", ["PNG", "JPEG", "WEBP"])
async def test_question_about_an_image(user: httpx.AsyncClient, vision: Platform, kind: str) -> None:
    vision.on(PRIMARY, answer("A red box."))
    body = {"message": "What colour?", "images": [{"data": "data:image/png;base64," + picture(kind)}]}
    response = await user.post(IMAGE, json=body)
    assert response.status_code == 200, response.text
    assert response.json()["answer"] == "A red box."
    image, text = sent(vision)[1]["content"]
    # The type comes from the content. WebP is converted, because not every provider accepts it.
    expected = "image/jpeg" if kind == "JPEG" else "image/png"
    prefix, _, data = image["image_url"]["url"].partition(",")
    assert prefix == f"data:{expected};base64" and text == {"type": "text", "text": "What colour?"}
    assert Image.open(io.BytesIO(base64.b64decode(data))).size == (64, 32)
    usage = await vision.last_usage()
    assert (usage.task_type, usage.category, usage.prompt_template) == ("IMAGE", "ASK", "image.ask@1")
    assert usage.estimated_cost and usage.total_tokens == 150


async def test_image_without_a_question(user: httpx.AsyncClient, vision: Platform) -> None:
    vision.on(PRIMARY, answer("A box."))
    reply = (await user.post(IMAGE, json=ask())).json()
    assert (await vision.last_usage()).category == "DESCRIBE"
    detail = (await user.get(f"/api/v1/conversations/{reply['conversation_id']}")).json()
    question = detail["messages"][0]
    assert question["content"] == "Explain what this image shows."
    [info] = question["details"]["images"]
    assert (info["width"], info["height"], info["is_kept"]) == (64, 32, False)


@pytest.mark.parametrize("action", [action for action in ImageAction if action is not ImageAction.ASK])
async def test_every_kind_of_image(user: httpx.AsyncClient, vision: Platform, action: ImageAction) -> None:
    vision.on(PRIMARY, answer("Done."))
    assert (await user.post(IMAGE, json=ask(action=action))).status_code == 200
    assert "Never guess a value" in sent(vision)[0]["content"]
    versions = {ImageAction.QUESTION: 4, ImageAction.MATH: 2, ImageAction.CODE: 2, ImageAction.ERROR: 2}
    version = versions.get(action, 1)
    assert (await vision.last_usage()).prompt_template == f"image.{action.lower()}@{version}"


async def test_streamed_with_several_images(user: httpx.AsyncClient, vision: Platform) -> None:
    vision.on(PRIMARY, Events("Two ", "boxes.").response())
    body = {"message": "How many?", "images": [{"data": picture()}] * 2, "stream": True}
    events = parse_events((await user.post(IMAGE, json=body)).text)
    assert [name for name, _ in events] == ["start", "delta", "delta", "done"]
    assert len(sent(vision)[1]["content"]) == 3


# --- Routing -------------------------------------------------------------------------------------


async def test_text_only_models_never_get_an_image(user: httpx.AsyncClient, platform: Platform) -> None:
    route = platform.on(PRIMARY, answer("I cannot see."))
    backup = platform.on(BACKUP, answer("A red box."))
    await platform.route(TaskType.IMAGE, PRIMARY, BACKUP)
    refused = await user.post(IMAGE, json=ask())
    assert (refused.status_code, refused.json()["error"]["code"]) == (503, "no_model_available")
    await platform.edit_model(BACKUP, supports_image_input=True)
    assert (await user.post(IMAGE, json=ask())).json()["answer"] == "A red box."
    assert route.call_count == 0 and backup.call_count == 1


async def test_fallback_for_images(user: httpx.AsyncClient, vision: Platform) -> None:
    vision.on(PRIMARY, failure(401))
    vision.on(BACKUP, answer("From the second."))
    reply = (await user.post(IMAGE, json=ask())).json()
    assert reply["used_fallback"] is True and reply["answer"] == "From the second."


async def test_large_images_count_against_the_budget(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, vision: Platform
) -> None:
    vision.on(PRIMARY, answer("Done."))
    # About 7,700 tokens of image, or INR 7.7.
    await admin.patch(SETTINGS, json={"max_request_cost": "5"})
    big = {"images": [{"data": picture(size=(2_400, 2_400))}]}
    refused = await user.post(IMAGE, json=big)
    assert refused.status_code == 402 and not vision.mock.calls
    assert (await user.post(IMAGE, json=ask())).status_code == 200


# --- Validation ----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("data", "status", "code"),
    [
        ("not base64!", 422, "invalid_image"),
        (base64.b64encode(b"<svg onload=alert(1)>").decode(), 422, "invalid_image"),
        (picture("GIF"), 422, "invalid_image"),
        (picture("BMP"), 422, "invalid_image"),
        (picture()[:60], 422, "invalid_image"),
        (picture(size=(4, 4)), 422, "invalid_image"),
        (picture(size=(9_000, 9_000), mode="1"), 413, "image_too_large"),
        (picture(size=(20_000, 20_000), mode="1"), 422, "invalid_image"),
    ],
    ids=["text", "svg", "gif", "bmp", "damaged", "tiny", "too many pixels", "decompression bomb"],
)
async def test_bad_images_are_refused(
    user: httpx.AsyncClient, vision: Platform, data: str, status: int, code: str
) -> None:
    response = await user.post(IMAGE, json={"images": [{"data": data}]})
    assert (response.status_code, response.json()["error"]["code"]) == (status, code)
    assert not vision.mock.calls and not await vision.usage()


async def test_size_limits_follow_the_settings(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, vision: Platform
) -> None:
    vision.on(PRIMARY, answer("Done."))
    noise = Image.effect_noise((1_100, 1_100), 90).convert("RGB")
    output = io.BytesIO()
    noise.save(output, "PNG", compress_level=0)
    big = {"images": [{"data": base64.b64encode(output.getvalue()).decode()}]}
    assert (await user.post(IMAGE, json=big)).status_code == 200
    await admin.patch(SETTINGS, json={"max_image_megabytes": 1, "max_images_per_message": 1})
    refused = await user.post(IMAGE, json=big)
    assert refused.status_code == 413 and "1 MB" in refused.json()["error"]["message"]
    assert (await user.post(IMAGE, json={"images": [{"data": picture()}] * 2})).status_code == 422
    config = (await user.get("/api/v1/assistant/config")).json()
    assert (config["max_image_megabytes"], config["max_images_per_message"]) == (1, 1)


async def test_large_bodies_need_a_valid_token(client: httpx.AsyncClient, user: httpx.AsyncClient) -> None:
    body = json.dumps({"images": [{"data": "A" * 400_000}]})
    headers = {"Content-Type": "application/json"}
    refused = await client.post(IMAGE, content=body, headers=headers)
    # Not "too large": a client renews an expired token only when it is told about it.
    assert (refused.status_code, refused.json()["error"]["code"]) == (401, "invalid_token")
    forged = {**headers, "Authorization": "Bearer forged"}
    assert (await client.post(IMAGE, content=body, headers=forged)).status_code == 401
    assert (await user.post(IMAGE, content=body, headers=headers)).status_code == 422
    assert (await user.post(ASK, content=body, headers=headers)).status_code == 413


async def test_a_picture_with_an_expired_token_is_not_called_too_large(
    app: FastAPI, client: httpx.AsyncClient
) -> None:
    past = app.state.settings.model_copy(update={"access_token_minutes": -1})
    token = create_access_token(past, AccessClaims(uuid.uuid4(), uuid.uuid4()))
    body = json.dumps({"images": [{"data": "A" * 400_000}]})
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {token}"}
    refused = await client.post(IMAGE, content=body, headers=headers)
    assert (refused.status_code, refused.json()["error"]["code"]) == (401, "token_expired")


def test_what_is_sent_on_is_a_clean_copy() -> None:
    from app.services.settings import RuntimeSettings

    exif = Image.Exif()
    exif[0x010F] = "Secret camera"
    exif[0x0112] = 6  # turned by 90 degrees
    raw = base64.b64decode(picture("JPEG", exif=exif)) + b"<script>hidden</script>"
    data, width, height = images.normalize(raw, RuntimeSettings())
    assert (width, height) == (32, 64)
    assert b"Secret" not in data.content and b"hidden" not in data.content
    assert "content" not in repr(data)

    clear = base64.b64decode(picture(mode="RGBA"))
    cleaned = Image.open(io.BytesIO(images.normalize(clear, RuntimeSettings())[0].content))
    assert cleaned.getpixel((0, 0)) == (255, 255, 255)

    wide = base64.b64decode(picture(size=(5_000, 1_000)))
    assert images.normalize(wide, RuntimeSettings())[1:] == (2_560, 512)


# --- Privacy -------------------------------------------------------------------------------------


async def test_images_are_not_kept_or_logged(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, vision: Platform, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    vision.on(PRIMARY, answer("Done."), failure(400, "content_policy_violation"))
    data = picture()
    reply = (await user.post(IMAGE, json={"images": [{"data": data}]})).json()
    await user.post(IMAGE, json={"images": [{"data": data}]})
    await user.post(IMAGE, json={"images": [{"data": data[:60]}]})
    assert await kept(vision) == 0
    detail = (await user.get(f"/api/v1/conversations/{reply['conversation_id']}")).text
    usage = (await admin.get("/api/v1/usage")).text
    for text in (detail, usage, caplog.text):
        assert data[20:60] not in text

    again = await user.post(f"/api/v1/conversations/{reply['conversation_id']}/regenerate")
    assert (again.status_code, again.json()["error"]["code"]) == (409, "image_needed")


async def test_regenerate_with_the_image_sent_again(user: httpx.AsyncClient, vision: Platform) -> None:
    vision.on(PRIMARY, answer("One."), Events("Two.").response())
    reply = (await user.post(IMAGE, json=ask(message="What?"))).json()
    path = f"/api/v1/conversations/{reply['conversation_id']}"
    response = await user.post(f"{path}/regenerate", json={"images": [{"data": picture()}]})
    assert response.status_code == 200
    assert sent(vision, 0) == sent(vision, 1)
    assert [m["content"] for m in (await user.get(path)).json()["messages"]] == ["What?", "Two."]


async def test_follow_up_without_the_image(user: httpx.AsyncClient, vision: Platform) -> None:
    vision.on(PRIMARY, answer("A red box."))
    reply = (await user.post(IMAGE, json=ask(message="What?"))).json()
    await user.post(ASK, json={"message": "Why red?", "conversation_id": reply["conversation_id"]})
    _, question, earlier, _ = sent(vision)
    assert question["content"] == "What?\n\n(An image was attached here. It is not included any more.)"
    assert earlier["content"] == "A red box."


async def test_nothing_is_saved_when_only_reading(user: httpx.AsyncClient, vision: Platform) -> None:
    vision.on(PRIMARY, Events("int main").response())
    body = ask(action="EXTRACT_TEXT", save=False, stream=True)
    events = parse_events((await user.post(IMAGE, json=body)).text)
    assert events[0][1]["conversation_id"] is None and events[-1][1]["conversation_id"] is None
    assert (await user.get("/api/v1/conversations")).json()["total"] == 0
    assert (await vision.last_usage()).category == "EXTRACT_TEXT"


async def test_images_kept_by_choice_belong_to_their_owner(
    user: httpx.AsyncClient, admin: httpx.AsyncClient, vision: Platform
) -> None:
    vision.on(PRIMARY, answer("One."), answer("Two."), Events("Three.").response())
    await user.patch(ME, json={"preferences": {"keep_images": True}})
    reply = (await user.post(IMAGE, json=ask(message="What?"))).json()
    path = f"/api/v1/conversations/{reply['conversation_id']}"
    [info] = (await user.get(path)).json()["messages"][0]["details"]["images"]
    assert info["is_kept"] is True and await kept(vision) == 1

    image = f"/api/v1/images/{info['id']}"
    fetched = await user.get(image)
    assert fetched.headers["content-type"] == "image/png" and fetched.headers["cache-control"] == "no-store"
    assert Image.open(io.BytesIO(fetched.content)).size == (64, 32)
    # Not even an administrator can see, use or delete it.
    assert (await admin.get(image)).status_code == (await admin.delete(image)).status_code == 404
    assert (await admin.post(IMAGE, json={"images": [{"id": info["id"]}]})).status_code == 404

    # A follow-up and a new answer can use it without another upload, and it is stored once.
    more = {"message": "And?", "images": [{"id": info["id"]}], "conversation_id": reply["conversation_id"]}
    assert (await user.post(IMAGE, json=more)).status_code == 200
    assert (await user.post(f"{path}/regenerate")).status_code == 200
    assert await kept(vision) == 1

    assert (await user.delete(image)).status_code == 204
    messages = (await user.get(path)).json()["messages"]
    assert len(messages) == 4 and messages[0]["details"]["images"][0]["is_kept"] is False
    assert (await user.get(image)).status_code == 404


async def test_kept_images_end_with_their_time_conversation_or_owners_wish(
    user: httpx.AsyncClient, vision: Platform
) -> None:
    vision.on(PRIMARY, answer("Done."))
    await user.patch(ME, json={"preferences": {"keep_images": True}})
    first, second, _ = [(await user.post(IMAGE, json=ask())).json()["conversation_id"] for _ in range(3)]

    await user.delete(f"/api/v1/conversations/{first}")
    assert await kept(vision) == 2

    detail = (await user.get(f"/api/v1/conversations/{second}")).json()
    image_id = uuid.UUID(detail["messages"][0]["details"]["images"][0]["id"])
    async with vision.sessions.begin() as session:
        past = datetime.now(UTC) - timedelta(minutes=1)
        await session.execute(update(MessageImage).where(MessageImage.id == image_id).values(expires_at=past))
    assert (await user.get(f"/api/v1/images/{image_id}")).status_code == 404
    async with vision.sessions() as session:
        await images.remove_expired(session)
    assert await kept(vision) == 1

    assert (await user.delete("/api/v1/images")).status_code == 204
    assert await kept(vision) == 0
    assert (await user.get("/api/v1/conversations")).json()["total"] == 2

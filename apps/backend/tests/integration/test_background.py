"""A résumé becomes the field and the background that answers know about."""

import base64
import json

import httpx
from sqlalchemy import func, select

from app.models import Conversation, UsageRecord
from tests.integration.ai_support import ASK, PRIMARY, Platform, answer

RESUME = "/api/v1/assistant/resume"
ME = "/api/v1/auth/me"
TEXT = (
    "Asha Rao, asha@example.com, +91 98765 43210. Backend developer with three years of Java, "
    "Spring Boot and PostgreSQL. Built a payments service."
)
FORM = "FIELD: Backend development with Java\nBACKGROUND:\n- Built a payments service"


def upload(text: str | bytes = TEXT) -> dict[str, str]:
    return {"data": base64.b64encode(text.encode() if isinstance(text, str) else text).decode()}


def system(platform: Platform) -> str:
    return str(json.loads(platform.mock.calls[-1].request.content)["messages"][0]["content"])


async def test_a_resume_puts_answers_into_the_field_of_the_user(
    user: httpx.AsyncClient, platform: Platform
) -> None:
    platform.on(PRIMARY, answer(FORM), answer("Atomicity."))
    await user.patch(ME, json={"preferences": {"answer_language": "Tamil"}})
    saved = await user.post(RESUME, json=upload())
    assert saved.status_code == 200, saved.text
    request = platform.mock.calls[-1].request.content.decode()
    assert "payments service" in request
    assert "asha@example.com" not in request and "98765" not in request
    expected = {
        "field": "Backend development with Java",
        "background": "- Built a payments service",
        "answer_language": "Tamil",
    }
    assert saved.json()["preferences"].items() >= expected.items()
    assert (await user.get(ME)).json()["preferences"].items() >= expected.items()
    async with platform.sessions() as db:
        assert await db.scalar(select(func.count()).select_from(Conversation)) == 0
        assert await db.scalar(select(func.count()).select_from(UsageRecord)) == 1

    await user.post(ASK, json={"message": "What are the ACID properties?"})
    assert "Field: Backend development with Java" in system(platform)
    assert "- Built a payments service" in system(platform)
    asked = await user.post("/api/v1/answer/meeting", json={"question": "What are the asset properties?"})
    assert asked.status_code == 200, asked.text
    assert "asset properties" in platform.mock.calls[-1].request.content.decode()
    assert "Field: Backend development with Java" in system(platform)
    # A translation is of the text alone.
    await user.post(ASK, json={"action": "TRANSLATE", "message": "Hello"})
    assert "Backend development" not in system(platform)
    # It is taken back like every other preference.
    await user.patch(ME, json={"preferences": {"field": "", "background": ""}})
    await user.post(ASK, json={"message": "What are the ACID properties?"})
    assert "The user has said who they are" not in system(platform)


async def test_a_new_resume_replaces_the_old_one(user: httpx.AsyncClient, platform: Platform) -> None:
    projects = "\n".join(f"- Project {n}: a pipeline with Spark, Airflow and PostgreSQL" for n in range(120))
    assert len(projects) > 4_000
    platform.on(PRIMARY, answer(FORM), answer(f"FIELD: Data engineering\nBACKGROUND:\n{projects}"))
    assert (await user.post(RESUME, json=upload())).status_code == 200
    text = "Asha Rao, data engineer: Spark, Airflow and PostgreSQL pipelines. " * 3
    saved = await user.post(RESUME, json=upload(text))
    assert saved.status_code == 200, saved.text
    preferences = (await user.get(ME)).json()["preferences"]
    assert preferences["field"] == "Data engineering" and preferences["background"] == projects
    assert "payments service" not in preferences["background"]


async def test_what_is_no_resume_changes_nothing(user: httpx.AsyncClient, platform: Platform) -> None:
    await user.patch(ME, json={"preferences": {"field": "Nursing"}})
    platform.on(PRIMARY, answer("NONE"))
    refused = await user.post(RESUME, json=upload())
    assert refused.status_code == 422 and "No profession" in refused.json()["error"]["message"]
    calls = len(platform.mock.calls)
    for body in ({"data": "not base64!"}, upload("Hello"), upload(b"x" * 5_000_001), {"data": ""}):
        answered = await user.post(RESUME, json=body)
        assert answered.status_code == 422, answered.text
    assert len(platform.mock.calls) == calls, "no model is asked about a file that cannot be read"
    assert (await user.get(ME)).json()["preferences"]["field"] == "Nursing"


async def test_only_somebody_who_is_signed_in_can_send_one(client: httpx.AsyncClient) -> None:
    assert (await client.post(RESUME, json=upload())).status_code == 401
    assert (await client.post(RESUME, json=upload(b"x" * 3_000_000))).status_code == 401

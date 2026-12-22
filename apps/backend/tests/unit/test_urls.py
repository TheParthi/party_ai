import pytest

from app.core.errors import InvalidInputError
from app.core.urls import check_address_is_public, normalize_base_url


def test_normalizes() -> None:
    assert (
        normalize_base_url(" https://llm.example.com/v1/ ", allow_private=False)
        == "https://llm.example.com/v1"
    )
    assert normalize_base_url("http://localhost:8080/v1", allow_private=True) == "http://localhost:8080/v1"


@pytest.mark.parametrize(
    "url",
    [
        "http://llm.example.com",
        "ftp://llm.example.com",
        "llm.example.com/v1",
        "https://user:pass@llm.example.com",
        "https://llm.example.com/?key=1",
        "https://llm.example.com:port",
        "https://",
    ],
)
def test_refuses(url: str) -> None:
    with pytest.raises(InvalidInputError):
        normalize_base_url(url, allow_private=False)


@pytest.mark.parametrize("host", ["127.0.0.1", "10.1.2.3", "169.254.169.254", "[::1]", "localhost"])
async def test_refuses_private_addresses(host: str) -> None:
    with pytest.raises(InvalidInputError, match="private"):
        await check_address_is_public(f"https://{host}/v1", allow_private=False)
    await check_address_is_public(f"https://{host}/v1", allow_private=True)

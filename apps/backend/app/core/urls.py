"""Checks on provider addresses, so a base URL cannot be used to reach internal systems."""

import asyncio
import ipaddress
import socket
from urllib.parse import urlsplit

from app.core.errors import InvalidInputError


def normalize_base_url(value: str, *, allow_private: bool) -> str:
    url = value.strip().rstrip("/")
    try:
        parts = urlsplit(url)
        _ = parts.port
    except ValueError:
        raise InvalidInputError("The base URL is not valid.") from None
    if parts.scheme not in ({"https", "http"} if allow_private else {"https"}) or not parts.hostname:
        raise InvalidInputError("The base URL must be a complete https:// address.")
    if parts.username or parts.password or parts.query or parts.fragment:
        raise InvalidInputError("The base URL must not contain a user name, password, query or fragment.")
    return url


async def check_address_is_public(url: str, *, allow_private: bool) -> None:
    """Resolve the host and refuse private, loopback and link-local addresses.

    Called before every request to a custom address, because DNS answers can change after saving.
    """
    if allow_private:
        return
    parts = urlsplit(url)
    try:
        found = await asyncio.get_running_loop().getaddrinfo(
            parts.hostname, parts.port or 443, type=socket.SOCK_STREAM
        )
    except (socket.gaierror, UnicodeError):
        return  # the request itself will report that the host cannot be reached
    if any(not ipaddress.ip_address(info[4][0]).is_global for info in found):
        raise InvalidInputError("The base URL points to a private network address.", code="private_address")

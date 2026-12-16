"""Validate server-side personal access tokens."""
from __future__ import annotations

import asyncio

import aiohttp

PAT_KEY = "personal_access_token"


async def validate_pat(session: aiohttp.ClientSession, token: str) -> str:
    """Return the authenticated login without exposing credentials in errors."""
    if not token or any(char.isspace() for char in token):
        raise ValueError("invalid_token")
    try:
        async with session.get(
            "https://api.github.com/user",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
            timeout=aiohttp.ClientTimeout(total=15),
            allow_redirects=False,
        ) as response:
            if response.status in (401, 403):
                raise ValueError("invalid_token")
            if response.status != 200:
                raise ValueError("cannot_connect")
            try:
                payload = await response.json()
            except ValueError:
                raise ValueError("cannot_connect") from None
            login = payload.get("login") if isinstance(payload, dict) else None
            if not isinstance(login, str) or not login:
                raise ValueError("cannot_connect")
            return login
    except (aiohttp.ClientError, asyncio.TimeoutError):
        raise ValueError("cannot_connect") from None

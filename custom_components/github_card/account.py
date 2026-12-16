"""The GitHub account the integration reads with: the GitHub integration's access token, and the caches tied to it.

Every cached answer (open items, My repositories, To handle, branches, repositories offered, archived ones, the
login) belongs to the account of the token that fetched it. When the token changes (the GitHub integration
re-authenticated, maybe with another account) or the integration unloads, they are forgotten, so nothing of the
previous account is shown.
"""

from __future__ import annotations

import hashlib

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_ACCESS_TOKEN
from homeassistant.core import HomeAssistant

from .const import DOMAIN

# The hass.data[DOMAIN] keys of what was fetched with the token
ACCOUNT_CACHES = (
    "items",
    "mine",
    "owned",
    "owned_todo",
    "repo_items",
    "branches",
    "offered",
    "archived",
    "viewer_login",
    "private_admin_snapshot",
    "private_extra_metrics",
    "admin_issue_board",
)
TOKEN_SEEN = "token_seen"  # a digest of the token the caches were filled with, never the token itself


def access_token(hass: HomeAssistant, entry: ConfigEntry | None) -> str | None:
    """The GitHub integration's token; the caches of another token are forgotten first."""
    token = entry.data.get(CONF_ACCESS_TOKEN) if entry else None
    if token:
        digest = hashlib.sha256(token.encode()).hexdigest()
        data = hass.data.setdefault(DOMAIN, {})
        if data.get(TOKEN_SEEN) not in (None, digest):
            forget_account(hass)
        data[TOKEN_SEEN] = digest
    elif hass.data.get(DOMAIN, {}).get(TOKEN_SEEN):
        forget_account(hass)
    return token


def forget_account(hass: HomeAssistant) -> None:
    """Drop everything fetched with the token (the integration unloads, or the token changed)."""
    data = hass.data.get(DOMAIN, {})
    for key in (*ACCOUNT_CACHES, TOKEN_SEEN):
        data.pop(key, None)

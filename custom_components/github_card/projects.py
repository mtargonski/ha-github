"""Read-only personal Projects v2 integration with separate credentials."""

from __future__ import annotations

import asyncio
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .items import GRAPHQL_URL
from .settings import config_entry

PROJECT_TOKEN = "projects_access_token"
PROJECT_NUMBER = "projects_number"
PROJECT_OWNER = "projects_owner"
MAX_PAGES = 20
VALIDATE_QUERY = """query($owner: String!, $number: Int!) { user(login: $owner) { projectV2(number: $number) { title } } }"""

QUERY = """
query($owner: String!, $number: Int!, $after: String) {
  user(login: $owner) {
    projectV2(number: $number) {
      title
      items(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          type
          isArchived
          content {
            ... on Issue { number repository { nameWithOwner } }
          }
          status: fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          priority: fieldValueByName(name: "Priority") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
        }
      }
    }
  }
}
"""


def project_credentials(hass: HomeAssistant) -> tuple[str, str, int] | None:
    entry = config_entry(hass)
    data = entry.data if entry else {}
    token, owner, number = (data.get(key) for key in (PROJECT_TOKEN, PROJECT_OWNER, PROJECT_NUMBER))
    if isinstance(token, str) and token and isinstance(owner, str) and owner and isinstance(number, int) and number > 0:
        return token, owner, number
    return None


async def _page(
    session: aiohttp.ClientSession, token: str, owner: str, number: int, after: str | None, *, validate: bool = False
) -> dict:
    variables = {"owner": owner, "number": number}
    if not validate:
        variables["after"] = after
    try:
        async with session.post(
            GRAPHQL_URL,
            json={"query": VALIDATE_QUERY if validate else QUERY, "variables": variables},
            headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
            timeout=aiohttp.ClientTimeout(total=25),
            allow_redirects=False,
        ) as response:
            if response.status != 200:
                raise ValueError("project_access")
            # Require project read access; additional scopes do not alter our read-only queries.
            scopes = {scope.strip() for scope in response.headers.get("X-OAuth-Scopes", "").split(",")}
            if not scopes.intersection({"read:project", "project"}):
                raise ValueError("project_scope")
            body = await response.json()
        if not isinstance(body, dict) or body.get("errors"):
            raise ValueError("project_access")
        project = ((body.get("data") or {}).get("user") or {}).get("projectV2")
        if not isinstance(project, dict) or (not validate and not isinstance(project.get("items"), dict)):
            raise ValueError("project_access")
        return project
    except (aiohttp.ClientError, asyncio.TimeoutError, TypeError, AttributeError):
        raise ValueError("cannot_connect") from None


async def validate_project(session: aiohttp.ClientSession, token: str, owner: str, number: int) -> None:
    """Check actual project access with read-only query."""
    if not token.startswith("ghp_") or any(char.isspace() for char in token):
        raise ValueError("project_token_type")
    try:
        await _page(session, token, owner, number, None, validate=True)
    except ValueError as err:
        if str(err) in {"project_access", "project_scope", "cannot_connect"}:
            raise
        raise ValueError("cannot_connect") from None


def match_items(issues: list[dict], nodes: list[dict]) -> tuple[list[dict], int, int]:
    """Attach metadata only to issues already authorized by the repository credential."""
    fields: dict[tuple[str, int], dict] = {}
    redacted = 0
    for node in nodes:
        if not isinstance(node, dict) or node.get("isArchived"):
            continue
        if node.get("type") == "REDACTED":
            redacted += 1
            continue
        if node.get("type") != "ISSUE":
            continue
        content = node.get("content") or {}
        repo = (content.get("repository") or {}).get("nameWithOwner")
        number = content.get("number")
        if not isinstance(repo, str) or not isinstance(number, int):
            redacted += 1
            continue
        values = {}
        for key in ("status", "priority"):
            value = (node.get(key) or {}).get("name")
            if isinstance(value, str) and value:
                values[key] = value[:200]
        fields[(repo.casefold(), number)] = values
    result = []
    matched = 0
    for issue in issues:
        key = (str(issue.get("repo", "")).casefold(), issue.get("number"))
        if key in fields:
            result.append({**issue, "project": fields[key]})
            matched += 1
        else:
            result.append(dict(issue))
    return result, matched, redacted


async def enrich_issues(hass: HomeAssistant, issues: list[dict]) -> tuple[list[dict], dict[str, Any]]:
    """Read selected project on demand. No cache, title/body or unauthorized content is exposed."""
    credentials = project_credentials(hass)
    if not credentials:
        return issues, {"configured": False}
    token, owner, number = credentials
    nodes = []
    after = None
    try:
        session = async_get_clientsession(hass)
        for _ in range(MAX_PAGES):
            project = await _page(session, token, owner, number, after)
            if project_credentials(hass) != credentials:
                return issues, {"configured": True, "error": "account_changed"}
            items = project["items"]
            nodes.extend(items.get("nodes") or [])
            info = items.get("pageInfo") or {}
            if not info.get("hasNextPage"):
                rows, matched, redacted = match_items(issues, nodes)
                return rows, {"configured": True, "matched": matched, "redacted": redacted}
            cursor = info.get("endCursor")
            if not cursor or cursor == after:
                break
            after = cursor
        return issues, {"configured": True, "error": "project_limit"}
    except (ValueError, KeyError, TypeError, AttributeError) as err:
        code = str(err)
        return issues, {"configured": True, "error": code if code in {"project_access", "project_scope", "cannot_connect"} else "project_access"}

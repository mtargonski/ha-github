"""Read-only personal Projects v2 integration with separate credentials."""

from __future__ import annotations

import asyncio
from typing import Any

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .items import GRAPHQL_URL
from .settings import config_entry
from .private_repositories import pat_token

PROJECT_TOKEN = "projects_access_token"
PROJECT_NUMBER = "projects_number"
PROJECT_OWNER = "projects_owner"
MAX_PAGES = 20
VALIDATE_QUERY = """query($owner: String!, $number: Int!) { user(login: $owner) { projectV2(number: $number) { title } } }"""

CATALOG_QUERY = """
query($owner: String!, $after: String) {
  user(login: $owner) {
    projectsV2(first: 50, after: $after) {
      nodes { number title closed }
      pageInfo { hasNextPage endCursor }
    }
  }
}
"""


QUERY = """
query($owner: String!, $number: Int!, $after: String) {
  user(login: $owner) {
    projectV2(number: $number) {
      title
      fields(first: 50) {
        nodes { ... on ProjectV2SingleSelectField { name options { name } } }
      }
      items(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          type
          isArchived
          content {
            ... on Issue { id number repository { nameWithOwner } }
          }
          status: fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          priority: fieldValueByName(name: "Priority") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          iteration: fieldValueByName(name: "Iteration") {
            ... on ProjectV2ItemFieldIterationValue { title }
          }
          target_date: fieldValueByName(name: "Target date") {
            ... on ProjectV2ItemFieldDateValue { date }
          }
          package: fieldValueByName(name: "Package") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
            ... on ProjectV2ItemFieldTextValue { text }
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


async def _catalog_page(session: aiohttp.ClientSession, token: str, owner: str, after: str | None) -> dict:
    """Read project metadata only; never request item content in the catalog."""
    async with session.post(
        GRAPHQL_URL,
        json={"query": CATALOG_QUERY, "variables": {"owner": owner, "after": after}},
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
        timeout=aiohttp.ClientTimeout(total=25),
        allow_redirects=False,
    ) as response:
        if response.status != 200:
            raise ValueError("project_access")
        scopes = {scope.strip() for scope in response.headers.get("X-OAuth-Scopes", "").split(",")}
        if not scopes.intersection({"read:project", "project"}):
            raise ValueError("project_scope")
        body = await response.json()
    if not isinstance(body, dict) or body.get("errors"):
        raise ValueError("project_access")
    projects = ((body.get("data") or {}).get("user") or {}).get("projectsV2")
    if not isinstance(projects, dict) or not isinstance(projects.get("nodes"), list):
        raise ValueError("project_access")
    return projects


async def async_project_catalog(hass: HomeAssistant) -> dict[str, Any]:
    """List accessible personal projects of the configured owner, with no persistent cache."""
    credentials = project_credentials(hass)
    token = pat_token(hass)
    if not credentials:
        return {"configured": False, "projects": []}
    if not token:
        return {"configured": True, "projects": [], "error": "no_pat"}
    classic, owner, default_number = credentials

    def failure(error: str) -> dict:
        return {"configured": True, "projects": [], "error": error}

    try:
        session = async_get_clientsession(hass)
        after = None
        seen_cursors = set()
        projects = {}
        for _ in range(MAX_PAGES):
            page = await _catalog_page(session, classic, owner, after)
            if project_credentials(hass) != credentials or pat_token(hass) != token:
                return failure("account_changed")
            for node in page["nodes"]:
                if not isinstance(node, dict):
                    continue
                number, title = node.get("number"), node.get("title")
                if type(number) is int and 0 < number <= 2147483647 and isinstance(title, str) and title:
                    projects[number] = {"number": number, "title": title[:200], "closed": node.get("closed") is True}
            info = page.get("pageInfo") or {}
            if not info.get("hasNextPage"):
                return {"configured": True, "owner": owner, "default_number": default_number,
                        "projects": [projects[number] for number in sorted(projects)]}
            cursor = info.get("endCursor")
            if not isinstance(cursor, str) or not cursor or cursor in seen_cursors:
                return failure("project_limit")
            seen_cursors.add(cursor)
            after = cursor
        return failure("project_limit")
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, KeyError, TypeError, AttributeError) as err:
        code = str(err)
        return failure(code if code in {"project_access", "project_scope"} else "cannot_connect")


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
        for key, attributes in (("status", ("name",)), ("priority", ("name",)), ("iteration", ("title",)),
                                ("target_date", ("date",)), ("package", ("name", "text"))):
            field = node.get(key) or {}
            value = next((field.get(attr) for attr in attributes if field.get(attr)), None)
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


def project_order(project: dict) -> dict[str, list[str]]:
    """Preserve the order of options in the actual project's field configuration."""
    result = {}
    for field in (project.get("fields") or {}).get("nodes") or []:
        if not isinstance(field, dict) or field.get("name") not in ("Status", "Priority"):
            continue
        options = [option["name"][:200] for option in field.get("options") or []
                   if isinstance(option, dict) and isinstance(option.get("name"), str) and option["name"]]
        if options:
            result[field["name"].lower() + "_order"] = options
    return result


async def enrich_issues(hass: HomeAssistant, issues: list[dict]) -> tuple[list[dict], dict[str, Any]]:
    """Read selected project on demand. No cache, title/body or unauthorized content is exposed."""
    credentials = project_credentials(hass)
    if not credentials:
        return issues, {"configured": False}
    token, owner, number = credentials
    nodes = []
    after = None
    order = {}
    try:
        session = async_get_clientsession(hass)
        for _ in range(MAX_PAGES):
            project = await _page(session, token, owner, number, after)
            if project_credentials(hass) != credentials:
                return issues, {"configured": True, "error": "account_changed"}
            if after is None:
                order = project_order(project)
            items = project["items"]
            nodes.extend(items.get("nodes") or [])
            info = items.get("pageInfo") or {}
            if not info.get("hasNextPage"):
                rows, matched, redacted = match_items(issues, nodes)
                return rows, {"configured": True, "matched": matched, "redacted": redacted, **order}
            cursor = info.get("endCursor")
            if not cursor or cursor == after:
                break
            after = cursor
        return issues, {"configured": True, "error": "project_limit"}
    except (ValueError, KeyError, TypeError, AttributeError) as err:
        code = str(err)
        return issues, {"configured": True, "error": code if code in {"project_access", "project_scope", "cannot_connect"} else "project_access"}


# Resolve the content with the separate repository credential, not the broader classic token.
BOARD_ISSUES_QUERY = """
query($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Issue {
      id number title state updatedAt
      repository { nameWithOwner }
      labels(first: 20) { nodes { name color } }
    }
  }
}
"""


async def _board_issues(session: aiohttp.ClientSession, token: str, ids: list[str]) -> list[dict]:
    async with session.post(
        GRAPHQL_URL,
        json={"query": BOARD_ISSUES_QUERY, "variables": {"ids": ids}},
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"},
        timeout=aiohttp.ClientTimeout(total=25),
        allow_redirects=False,
    ) as response:
        if response.status != 200:
            raise ValueError("repository_access")
        body = await response.json()
    # GraphQL can return partial results with permission errors; only valid nodes are used.
    data = body.get("data") if isinstance(body, dict) else None
    nodes = data.get("nodes") if isinstance(data, dict) else None
    if not isinstance(nodes, list):
        raise ValueError("repository_access")
    return [node for node in nodes if isinstance(node, dict)]


async def async_project_board(hass: HomeAssistant, project_number: int | None = None) -> dict[str, Any]:
    """Read only the selected project's authorized open issues; enforce repository permissions separately."""
    credentials = project_credentials(hass)
    token = pat_token(hass)
    if not credentials:
        return {"configured": False, "issues": []}
    if not token:
        return {"configured": True, "issues": [], "error": "no_pat"}
    classic, owner, number = credentials
    if project_number is not None:
        if type(project_number) is not int or not 0 < project_number <= 2147483647:
            return {"configured": True, "issues": [], "error": "project_access"}
        number = project_number

    def unchanged() -> bool:
        return project_credentials(hass) == credentials and pat_token(hass) == token

    def failure(error: str) -> dict:
        return {"configured": True, "issues": [], "error": error}

    try:
        session = async_get_clientsession(hass)
        after = None
        order = {}
        title = ""
        project_nodes = []
        for _ in range(MAX_PAGES):
            page = await _page(session, classic, owner, number, after)
            if not unchanged():
                return failure("account_changed")
            if after is None:
                title = str(page.get("title") or "")[:200]
                order = project_order(page)
            items = page["items"]
            project_nodes.extend(items.get("nodes") or [])
            info = items.get("pageInfo") or {}
            if not info.get("hasNextPage"):
                break
            cursor = info.get("endCursor")
            if not cursor or cursor == after:
                return failure("project_limit")
            after = cursor
        else:
            return failure("project_limit")

        eligible = {}
        hidden = 0
        omitted = 0
        for node in project_nodes:
            if not isinstance(node, dict) or node.get("isArchived"):
                continue
            if node.get("type") == "REDACTED":
                hidden += 1
                continue
            if node.get("type") != "ISSUE":
                omitted += 1
                continue
            content = node.get("content") or {}
            ident = content.get("id")
            repo = (content.get("repository") or {}).get("nameWithOwner")
            num = content.get("number")
            if not isinstance(ident, str) or not isinstance(repo, str) or not isinstance(num, int):
                hidden += 1
                continue
            eligible[ident] = (repo.casefold(), num, node)

        rows = []
        ids = list(eligible)
        seen = set()
        closed = 0
        for start in range(0, len(ids), 50):
            batch = ids[start : start + 50]
            visible = await _board_issues(session, token, batch)
            if not unchanged():
                return failure("account_changed")
            for node in visible:
                ident = node.get("id")
                if not isinstance(ident, str) or ident not in batch or ident in seen:
                    continue
                repo = (node.get("repository") or {}).get("nameWithOwner")
                num = node.get("number")
                if not isinstance(repo, str) or (repo.casefold(), num) != eligible[ident][:2]:
                    continue
                if node.get("state") not in ("OPEN", "CLOSED"):
                    continue
                seen.add(ident)
                if node["state"] == "CLOSED":
                    closed += 1
                    continue
                rows.append({
                    "repo": repo, "number": num, "title": str(node.get("title") or ""),
                    "state": node["state"], "updated": node.get("updatedAt"),
                    "labels": [
                        {"name": label.get("name", ""), "color": label.get("color", "")}
                        for label in (node.get("labels") or {}).get("nodes") or []
                        if isinstance(label, dict)
                    ],
                })
        enriched, _, _ = match_items(rows, [eligible[ident][2] for ident in seen])
        if not unchanged():
            return failure("account_changed")
        return {
            "configured": True, "title": title, "owner": owner, "number": number,
            "issues": sorted(enriched, key=lambda row: row.get("updated") or "", reverse=True),
            "hidden": hidden + len(eligible) - len(seen), "omitted": omitted + closed, **order,
        }
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, KeyError, TypeError, AttributeError) as err:
        code = str(err)
        return failure(code if code in {"project_access", "project_scope", "cannot_connect", "repository_access"} else "project_access")

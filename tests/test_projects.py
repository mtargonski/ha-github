"""Read-only Projects credential, matching, pagination and redaction tests."""

from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card.const import DOMAIN
from custom_components.github_card.items import GRAPHQL_URL, Items
from custom_components.github_card.pat_auth import PAT_KEY
from custom_components.github_card.projects import (
    PROJECT_NUMBER, PROJECT_OWNER, PROJECT_TOKEN, async_project_board, async_project_catalog, enrich_issues, match_items, project_order, validate_project,
)

from .test_init import _setup, _ws

TOKEN = "ghp_fake_test_only"
ISSUE = {"repo": "owner/private", "number": 7, "title": "Issue"}
NODE = {
    "type": "ISSUE", "isArchived": False,
    "content": {"number": 7, "repository": {"nameWithOwner": "OWNER/private"}},
    "status": {"name": "In Progress"}, "priority": {"name": "High"},
}


@pytest.fixture
def entry(hass):
    result = MockConfigEntry(domain=DOMAIN, data={
        PAT_KEY: "fine_test_token", PROJECT_TOKEN: TOKEN, PROJECT_OWNER: "owner", PROJECT_NUMBER: 2,
    })
    result.add_to_hass(hass)
    return result


def test_match_only_authorized_issues():
    rows, matched, redacted = match_items([ISSUE], [
        NODE, {"type": "REDACTED"}, {"type": "ISSUE", "content": None},
        {**NODE, "content": {"number": 99, "repository": {"nameWithOwner": "owner/other"}}},
    ])
    assert rows == [{**ISSUE, "project": {"status": "In Progress", "priority": "High"}}]
    assert matched == 1 and redacted == 2
    assert "project" not in ISSUE


async def test_validate_scope_and_board(hass, aioclient_mock):
    aioclient_mock.post(GRAPHQL_URL, headers={"X-OAuth-Scopes": "read:project"}, json={
        "data": {"user": {"projectV2": {"title": "Board"}}},
    })
    await validate_project(async_get_clientsession(hass), TOKEN, "owner", 2)
    assert aioclient_mock.mock_calls[0][3]["Authorization"] == f"Bearer {TOKEN}"


@pytest.mark.parametrize("scopes", ["repo, read:project", "project", "repo, project, workflow"])
async def test_accept_additional_scopes(hass, aioclient_mock, scopes):
    aioclient_mock.post(GRAPHQL_URL, headers={"X-OAuth-Scopes": scopes}, json={
        "data": {"user": {"projectV2": {"title": "Board"}}},
    })
    await validate_project(async_get_clientsession(hass), TOKEN, "owner", 2)


@pytest.mark.parametrize("scopes", ["repo", "", "public_repo, workflow"])
async def test_reject_missing_project_scope(hass, aioclient_mock, scopes):
    aioclient_mock.post(GRAPHQL_URL, headers={"X-OAuth-Scopes": scopes}, json={
        "data": {"user": {"projectV2": {"title": "Board"}}},
    })
    with pytest.raises(ValueError, match="project_scope"):
        await validate_project(async_get_clientsession(hass), TOKEN, "owner", 2)


async def test_runtime_accepts_repo_scope_and_matches_private_issue(hass, entry, aioclient_mock):
    aioclient_mock.post(GRAPHQL_URL, headers={"X-OAuth-Scopes": "repo, read:project"}, json={
        "data": {"user": {"projectV2": {"items": {"nodes": [NODE], "pageInfo": {}}}}},
    })
    rows, diagnostic = await enrich_issues(hass, [ISSUE])
    assert rows[0]["project"] == {"status": "In Progress", "priority": "High"}
    assert diagnostic == {"configured": True, "matched": 1, "redacted": 0}
    assert aioclient_mock.call_count == 1


async def test_project_pagination_and_redacted(hass, entry):
    pages = [
        {"items": {"nodes": [NODE], "pageInfo": {"hasNextPage": True, "endCursor": "next"}}},
        {"items": {"nodes": [{"type": "REDACTED"}], "pageInfo": {"hasNextPage": False}}},
    ]
    with patch("custom_components.github_card.projects._page", AsyncMock(side_effect=pages)) as fetch:
        rows, diagnostic = await enrich_issues(hass, [ISSUE])
        assert rows[0]["project"]["status"] == "In Progress"
        assert diagnostic == {"configured": True, "matched": 1, "redacted": 1}
        assert fetch.call_args_list[1].args[-1] == "next"


async def test_project_failure_does_not_hide_issues(hass, entry):
    with patch("custom_components.github_card.projects._page", AsyncMock(side_effect=ValueError("project_access"))):
        rows, diagnostic = await enrich_issues(hass, [ISSUE])
        assert rows == [ISSUE]
        assert diagnostic["error"] == "project_access"


async def test_removed_token_discards_project_metadata(hass, entry):
    async def rotated(*args):
        hass.config_entries.async_update_entry(entry, data={PAT_KEY: "fine_test_token"})
        return {"items": {"nodes": [NODE], "pageInfo": {}}}

    with patch("custom_components.github_card.projects._page", side_effect=rotated):
        rows, diagnostic = await enrich_issues(hass, [ISSUE])
        assert rows == [ISSUE] and diagnostic["error"] == "account_changed"


async def test_project_dashboard_endpoint(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    with (
        patch("custom_components.github_card.panel.async_private_items", AsyncMock(return_value=Items(issues=[ISSUE]))),
        patch("custom_components.github_card.projects._page", AsyncMock(return_value={"items": {"nodes": [NODE], "pageInfo": {}}})) as fetch,
    ):
        payload = {"type": f"{DOMAIN}/dashboard_issues", "repository": "owner/private"}
        msg = await _ws(hass, hass_ws_client, payload)
        assert msg["result"]["issues"][0]["project"]["status"] == "In Progress"
        assert TOKEN not in str(msg) and "fine_test_token" not in str(msg)
        client = await hass_ws_client(hass, hass_read_only_access_token)
        await client.send_json_auto_id(payload)
        denied = await client.receive_json()
        assert not denied["success"]
        fetch.assert_awaited_once()


def test_project_order_and_optional_fields():
    project = {"fields": {"nodes": [
        {"name": "Status", "options": [{"name": "Backlog"}, {"name": "Analysis"}, {"name": "Ready"}]},
        {"name": "Priority", "options": [{"name": "P0"}, {"name": "P1"}]},
        {"name": "Other", "options": [{"name": "Ignored"}]},
    ]}}
    assert project_order(project) == {"status_order": ["Backlog", "Analysis", "Ready"], "priority_order": ["P0", "P1"]}
    node = {**NODE, "iteration": {"title": "Sprint 1"}, "target_date": {"date": "2027-01-05"}, "package": {"text": "Release A"}}
    rows, matched, redacted = match_items([ISSUE], [node])
    assert matched == 1 and redacted == 0
    assert rows[0]["project"] == {"status": "In Progress", "priority": "High", "iteration": "Sprint 1", "target_date": "2027-01-05", "package": "Release A"}


async def test_project_enrichment_returns_order(hass, entry):
    project = {"fields": {"nodes": [{"name": "Status", "options": [{"name": "Backlog"}, {"name": "In Progress"}]}]},
               "items": {"nodes": [NODE], "pageInfo": {}}}
    with patch("custom_components.github_card.projects._page", AsyncMock(return_value=project)):
        rows, diagnostic = await enrich_issues(hass, [ISSUE])
        assert rows[0]["project"]["status"] == "In Progress"
        assert diagnostic["status_order"] == ["Backlog", "In Progress"]


async def test_board_excludes_closed_and_enforces_separate_repository_auth(hass, entry):
    project_nodes = [
        {**NODE, "content": {**NODE["content"], "id": "issue7"}},
        {**NODE, "content": {"id": "issue8", "number": 8, "repository": {"nameWithOwner": "owner/private"}}, "status": {"name": "Done"}},
        {**NODE, "content": {"id": "hidden", "number": 9, "repository": {"nameWithOwner": "owner/other"}}},
        {"type": "DRAFT_ISSUE"}, {"type": "REDACTED"}, {"type": "ISSUE", "isArchived": True},
    ]
    repo_nodes = [
        {"id": "issue7", "number": 7, "repository": {"nameWithOwner": "owner/private"}, "title": "Open", "state": "OPEN"},
        {"id": "issue8", "number": 8, "repository": {"nameWithOwner": "owner/private"}, "title": "Closed", "state": "CLOSED"},
        {"id": "hidden", "number": 9, "repository": {"nameWithOwner": "owner/wrong"}, "title": "Never expose", "state": "OPEN"},
    ]
    page = {"title": "Board", "fields": {"nodes": [{"name": "Status", "options": [{"name": "In Progress"}, {"name": "Done"}]}]},
            "items": {"nodes": project_nodes, "pageInfo": {}}}
    with (
        patch("custom_components.github_card.projects._page", AsyncMock(return_value=page)) as project,
        patch("custom_components.github_card.projects._board_issues", AsyncMock(return_value=repo_nodes)) as issues,
    ):
        result = await async_project_board(hass)
        assert result["title"] == "Board"
        assert result["status_order"] == ["In Progress", "Done"]
        assert {row["state"] for row in result["issues"]} == {"OPEN"}
        assert result["hidden"] == 2 and result["omitted"] == 2
        assert project.call_args.args[1] == TOKEN
        assert issues.call_args.args[1] == "fine_test_token"
        assert "Never expose" not in str(result) and "Closed" not in str(result) and TOKEN not in str(result)
        assert all("id" not in row for row in result["issues"])


async def test_board_token_rotation_discards_results(hass, entry):
    async def rotated(*args):
        hass.config_entries.async_update_entry(entry, data={PAT_KEY: "changed"})
        return {"items": {"nodes": [], "pageInfo": {}}}
    with patch("custom_components.github_card.projects._page", side_effect=rotated):
        result = await async_project_board(hass)
        assert result["error"] == "account_changed" and result["issues"] == []


async def test_board_endpoint_requires_admin(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    with patch("custom_components.github_card.panel.async_project_board", AsyncMock(return_value={"configured": True, "issues": [ISSUE]})) as fetch:
        payload = {"type": f"{DOMAIN}/project_board"}
        msg = await _ws(hass, hass_ws_client, payload)
        assert msg["success"] and msg["result"]["issues"] == [ISSUE]
        client = await hass_ws_client(hass, hass_read_only_access_token)
        await client.send_json_auto_id(payload)
        denied = await client.receive_json()
        assert not denied["success"]
        fetch.assert_awaited_once()


async def test_catalog_pagination_metadata_only(hass, entry, aioclient_mock):
    for nodes, info in [
        ([{"number": 2, "title": "Default", "closed": False}], {"hasNextPage": True, "endCursor": "next"}),
        ([{"number": 8, "title": "Another", "closed": True, "body": "private body"},
          {"number": -1, "title": "Invalid"}], {"hasNextPage": False}),
    ]:
        aioclient_mock.post(GRAPHQL_URL, headers={"X-OAuth-Scopes": "repo, read:project"}, json={
            "data": {"user": {"projectsV2": {"nodes": nodes, "pageInfo": info}}},
        })
    result = await async_project_catalog(hass)
    assert result == {"configured": True, "owner": "owner", "default_number": 2, "projects": [
        {"number": 2, "title": "Default", "closed": False}, {"number": 8, "title": "Another", "closed": True},
    ]}
    assert aioclient_mock.call_count == 2
    assert "private body" not in str(result) and TOKEN not in str(result)


async def test_catalog_rotation_and_cursor_loop(hass, entry):
    with patch("custom_components.github_card.projects._catalog_page", AsyncMock(return_value={
        "nodes": [{"number": 2, "title": "Private"}],
        "pageInfo": {"hasNextPage": True, "endCursor": "same"},
    })):
        result = await async_project_catalog(hass)
        assert result["error"] == "project_limit" and result["projects"] == []

    async def rotated(*args):
        hass.config_entries.async_update_entry(entry, data={PAT_KEY: "changed"})
        return {"nodes": [{"number": 2, "title": "Private"}], "pageInfo": {}}

    with patch("custom_components.github_card.projects._catalog_page", side_effect=rotated):
        result = await async_project_catalog(hass)
        assert result["error"] == "account_changed" and result["projects"] == []


async def test_board_can_select_number_without_changing_config(hass, entry):
    with patch("custom_components.github_card.projects._page", AsyncMock(return_value={
        "title": "Alternate", "items": {"nodes": [], "pageInfo": {}},
    })) as fetch:
        result = await async_project_board(hass, 8)
        assert result["number"] == 8 and result["owner"] == "owner"
        assert fetch.call_args.args[2:4] == ("owner", 8)
        assert entry.data[PROJECT_NUMBER] == 2
        assert (await async_project_board(hass, -1))["error"] == "project_access"
        fetch.assert_awaited_once()


async def test_catalog_and_selected_board_endpoint_admin_only(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    with (
        patch("custom_components.github_card.panel.async_project_catalog", AsyncMock(return_value={"configured": True, "projects": []})) as catalog,
        patch("custom_components.github_card.panel.async_project_board", AsyncMock(return_value={"configured": True, "issues": []})) as board,
    ):
        for payload in ({"type": f"{DOMAIN}/project_catalog"}, {"type": f"{DOMAIN}/project_board", "project_number": 8}):
            assert (await _ws(hass, hass_ws_client, payload))["success"]
            client = await hass_ws_client(hass, hass_read_only_access_token)
            await client.send_json_auto_id(payload)
            assert not (await client.receive_json())["success"]
        catalog.assert_awaited_once_with(hass)
        board.assert_awaited_once_with(hass, 8)

"""Test the isolated, administrator-only PAT read path."""

from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.config_entries import SOURCE_RECONFIGURE
from homeassistant.data_entry_flow import FlowResultType
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card.const import DOMAIN
from custom_components.github_card.items import GRAPHQL_URL, Items, Mine
from custom_components.github_card.owned import Owned
from custom_components.github_card.pat_auth import PAT_KEY, validate_pat
from custom_components.github_card.private_repositories import (
    PrivateOwned,
    async_private_items,
    async_private_owned,
    async_private_snapshot,
    merge_owned,
    merge_mine,
    merge_todo,
    private_repository,
)

from .test_init import _setup, _ws

SECRET = "test_pat_not_a_real_secret"
PRIVATE = {"full_name": "owner/private", "private": True, "open_issues_count": 8, "fork": False}
ROW = private_repository(PRIVATE)
NODE = {
    "nameWithOwner": "owner/private",
    "isPrivate": True,
    "issues": {"totalCount": 1, "nodes": [{"number": 7, "title": "Private issue"}]},
    "pullRequests": {"totalCount": 0, "nodes": []},
}


@pytest.fixture
def entry(hass):
    config = MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={PAT_KEY: SECRET}, options={})
    config.add_to_hass(hass)
    return config


def test_merge_preserves_public_and_deduplicates():
    public = Owned([{"name": "owner/public"}, {"name": "Owner/Private"}], "owner")
    result = merge_owned(public, PrivateOwned([ROW, {"name": "owner/another", "pat_only": True}], "OWNER"))
    assert [row["name"] for row in result["repositories"]] == ["owner/another", "Owner/Private", "owner/public"]
    assert public.repositories == [{"name": "owner/public"}, {"name": "Owner/Private"}]
    assert not result["repositories"][1].get("pat_only")
    assert result["error"] is None


def test_pat_error_does_not_hide_oauth():
    public = Owned([{"name": "owner/public"}], "owner")
    result = merge_owned(public, PrivateOwned(error="http_401"))
    assert result["repositories"] == public.repositories
    assert result["pat_error"] == "http_401"
    assert result["error"] is None
    assert merge_owned(public, PrivateOwned([ROW], "other"))["pat_error"] == "account_mismatch"
    assert private_repository({**PRIVATE, "private": False}) is None
    assert "issues_count" not in ROW["stats"]


async def test_private_owned_reads_only_private_and_checks_token(hass, entry):
    rows = [PRIVATE, {"full_name": "owner/public", "private": False}]
    with (
        patch("custom_components.github_card.private_repositories.validate_pat", AsyncMock(return_value="owner")),
        patch("custom_components.github_card.private_repositories._private_pages", AsyncMock(return_value=rows)),
    ):
        result = await async_private_owned(hass, SECRET)
        assert result.repositories == [ROW]
        hass.config_entries.async_update_entry(entry, data={})
        assert (await async_private_owned(hass, SECRET)).error == "account_changed"


async def test_private_items_not_cached(hass, entry, aioclient_mock):
    aioclient_mock.post(GRAPHQL_URL, json={"data": {"r0": NODE}})
    result = await async_private_items(hass, "owner/private")
    assert result.error is None
    assert result.issues[0]["title"] == "Private issue"
    assert result.totals["owner/private"]["issues"] == 1
    assert SECRET not in str(result.as_dict())
    assert aioclient_mock.mock_calls[0][3]["Authorization"] == f"Bearer {SECRET}"
    assert (await async_private_items(hass, "owner/private")).error is None
    assert aioclient_mock.call_count == 2
    assert "repo_items" not in hass.data.get(DOMAIN, {})
    hass.config_entries.async_update_entry(entry, data={})
    assert (await async_private_items(hass, "owner/private")).error == "no_pat"


async def test_private_items_reject_public_and_permission_errors(hass, entry, aioclient_mock):
    aioclient_mock.post(GRAPHQL_URL, json={"data": {"r0": {**NODE, "isPrivate": False}}})
    assert (await async_private_items(hass, "owner/public")).error == "not_found"
    assert (await async_private_items(hass, "../invalid/path")).error == "invalid"


async def test_admin_only_pat_commands(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    with (
        patch("custom_components.github_card.panel.async_owned", AsyncMock(return_value=Owned([{"name": "owner/public"}], "owner"))),
        patch("custom_components.github_card.panel.async_private_snapshot", AsyncMock(return_value=PrivateOwned([ROW], "owner"))) as private,
    ):
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/owned"})
        assert msg["success"]
        assert {row["name"] for row in msg["result"]["repositories"]} == {"owner/public", "owner/private"}
        assert SECRET not in str(msg)
        private.assert_awaited_once()
        client = await hass_ws_client(hass, hass_read_only_access_token)
        for payload in (
            {"type": f"{DOMAIN}/owned"},
            {"type": f"{DOMAIN}/repo_items", "repo": "owner/private", "pat": True},
        ):
            await client.send_json_auto_id(payload)
            response = await client.receive_json()
            assert not response["success"]
            assert response["error"]["code"] == "unauthorized"
        private.assert_awaited_once()


async def test_reconfigure_add_replace_remove(hass, entry):
    """The password is never prefilled; explicit removal leaves options unchanged."""
    await _setup(hass, entry)
    with patch("custom_components.github_card.config_flow.validate_pat", AsyncMock(return_value="owner")):
        result = await hass.config_entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id}
        )
        assert result["type"] is FlowResultType.FORM
        assert SECRET not in str(result)
        result = await hass.config_entries.flow.async_configure(result["flow_id"], {PAT_KEY: "replacement"})
        assert result["type"] is FlowResultType.ABORT
        assert entry.data[PAT_KEY] == "replacement"
        result = await hass.config_entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id}
        )
        result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
        assert result["type"] is FlowResultType.ABORT
        assert entry.data[PAT_KEY] == "replacement"
        result = await hass.config_entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id}
        )
        result = await hass.config_entries.flow.async_configure(result["flow_id"], {"remove_pat": True})
        assert result["type"] is FlowResultType.ABORT
        assert PAT_KEY not in entry.data


async def test_invalid_pat_keeps_previous_credential(hass, entry):
    await _setup(hass, entry)
    with patch("custom_components.github_card.config_flow.validate_pat", AsyncMock(side_effect=ValueError("invalid_token"))):
        result = await hass.config_entries.flow.async_init(
            DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id}
        )
        result = await hass.config_entries.flow.async_configure(result["flow_id"], {PAT_KEY: "invalid"})
        assert result["type"] is FlowResultType.FORM
        assert result["errors"]["base"] == "invalid_token"
        assert entry.data[PAT_KEY] == SECRET


async def test_validate_pat_uses_github_and_sanitizes_errors(hass, aioclient_mock):
    from homeassistant.helpers.aiohttp_client import async_get_clientsession

    session = async_get_clientsession(hass)
    url = "https://api.github.com/user"
    aioclient_mock.get(url, json={"login": "owner"})
    assert await validate_pat(session, SECRET) == "owner"
    assert aioclient_mock.mock_calls[0][3]["Authorization"] == f"Bearer {SECRET}"
    with pytest.raises(ValueError, match="invalid_token"):
        await validate_pat(session, "invalid token")


async def test_validate_pat_rejected(hass, aioclient_mock):
    from homeassistant.helpers.aiohttp_client import async_get_clientsession

    aioclient_mock.get("https://api.github.com/user", status=401)
    with pytest.raises(ValueError, match="invalid_token"):
        await validate_pat(async_get_clientsession(hass), SECRET)


async def test_snapshot_loads_counts_without_expansion(hass, entry, aioclient_mock):
    with patch(
        "custom_components.github_card.private_repositories.async_private_owned",
        AsyncMock(return_value=PrivateOwned([private_repository(PRIVATE)], "owner")),
    ):
        aioclient_mock.post(GRAPHQL_URL, json={"data": {"r0": NODE}})
        snapshot = await async_private_snapshot(hass, SECRET)
        assert snapshot.items.error is None
        assert snapshot.repositories[0]["stats"]["issues_count"] == 1
        assert snapshot.repositories[0]["stats"]["pulls_count"] == 0
        assert snapshot.items.issues[0]["title"] == "Private issue"
        assert "repo_items" not in hass.data.get(DOMAIN, {})


def test_merge_todo_deduplicates_and_preserves_public_issues():
    public_issue = {"repo": "owner/public", "number": 2, "updated": "2026-12-01"}
    private_issue = {"repo": "owner/private", "number": 7, "updated": "2026-12-02"}
    own_pull = {"repo": "owner/private", "number": 8, "author": "owner"}
    other_pull = {"repo": "owner/private", "number": 9, "author": "other"}
    public = Items(issues=[public_issue, private_issue], totals={"owner": {"issues": 2, "pulls": 0}})
    private = PrivateOwned(
        [private_repository(PRIVATE)],
        "owner",
        items=Items(
            issues=[private_issue], pulls=[own_pull, other_pull],
            totals={"owner/private": {"issues": 1, "pulls": 2}},
        ),
    )
    result = merge_todo(public, private)
    assert result["issues"] == [private_issue, public_issue]
    assert result["pulls"] == [other_pull]
    assert result["totals"]["owner"] == {"issues": 2, "pulls": 1}
    assert public.issues == [public_issue, private_issue]
    assert result["pat_truncated"] == 0


def test_merge_todo_error_and_truncated_count():
    public = Items(issues=[{"repo": "owner/public", "number": 1}], totals={"owner": {"issues": 12}})
    failed = merge_todo(public, PrivateOwned(error="http_401"))
    assert failed["issues"] == public.issues
    assert failed["pat_error"] == "http_401"
    assert failed["totals"] == public.totals
    partial = PrivateOwned(
        [private_repository(PRIVATE)],
        "owner",
        items=Items(
            issues=[{"repo": "owner/private", "number": 2}],
            totals={"owner/private": {"issues": 52, "pulls": 0}},
        ),
    )
    result = merge_todo(public, partial)
    assert result["pat_truncated"] == 51
    assert result["totals"]["owner"]["issues"] >= 12
    assert merge_todo(public, PrivateOwned(partial.repositories, "other", items=partial.items))["pat_error"] == "account_mismatch"


async def test_my_issues_command_is_admin_only(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    private = PrivateOwned(
        [private_repository(PRIVATE)],
        "owner",
        items=Items(
            issues=[{"repo": "owner/private", "number": 7, "title": "Private issue"}],
            totals={"owner/private": {"issues": 1, "pulls": 0}},
        ),
    )
    with (
        patch("custom_components.github_card.panel.async_owned_todo", AsyncMock(return_value=Items())),
        patch("custom_components.github_card.panel.async_private_snapshot", AsyncMock(return_value=private)) as fetch,
    ):
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/owned_todo"})
        assert msg["success"]
        assert msg["result"]["issues"][0]["title"] == "Private issue"
        assert SECRET not in str(msg)
        client = await hass_ws_client(hass, hass_read_only_access_token)
        await client.send_json_auto_id({"type": f"{DOMAIN}/owned_todo"})
        response = await client.receive_json()
        assert not response["success"]
        assert response["error"]["code"] == "unauthorized"
        fetch.assert_awaited_once()


async def test_snapshot_discards_results_when_token_removed(hass, entry):
    async def change_token(*args):
        hass.config_entries.async_update_entry(entry, data={})
        return Items(issues=[{"repo": "owner/private", "number": 7}])

    with (
        patch(
            "custom_components.github_card.private_repositories.async_private_owned",
            AsyncMock(return_value=PrivateOwned([private_repository(PRIVATE)], "owner")),
        ),
        patch("custom_components.github_card.private_repositories._private_batch", side_effect=change_token),
    ):
        result = await async_private_snapshot(hass, SECRET)
        assert result.error == "account_changed"
        assert result.repositories == []
        assert result.items is None


async def test_dashboard_issues_private_and_admin_only(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    private = Items(
        issues=[{"repo": "owner/private", "number": 7, "title": "Private issue"}],
        pulls=[{"repo": "owner/private", "number": 9, "title": "Private PR"}],
        totals={"owner/private": {"issues": 1, "pulls": 1}},
    )
    payload = {"type": f"{DOMAIN}/dashboard_issues", "repository": "owner/private"}
    with (
        patch("custom_components.github_card.panel.async_private_items", AsyncMock(return_value=private)) as fetch,
        patch("custom_components.github_card.panel.async_repo_items", AsyncMock()) as oauth,
    ):
        msg = await _ws(hass, hass_ws_client, payload)
        assert msg["success"]
        assert msg["result"]["issues"] == private.issues
        assert msg["result"]["total"] == 1
        assert "pulls" not in msg["result"]
        assert SECRET not in str(msg)
        oauth.assert_not_awaited()
        client = await hass_ws_client(hass, hass_read_only_access_token)
        await client.send_json_auto_id(payload)
        denied = await client.receive_json()
        assert not denied["success"]
        assert denied["error"]["code"] == "unauthorized"
        fetch.assert_awaited_once()


async def test_dashboard_issues_public_oauth_fallback(hass, entry, hass_ws_client):
    await _setup(hass, entry)
    public = Items(issues=[{"repo": "owner/public", "number": 2}], totals={"owner/public": {"issues": 3}})
    with (
        patch("custom_components.github_card.panel.async_private_items", AsyncMock(return_value=Items(error="not_found"))),
        patch("custom_components.github_card.panel.async_repo_items", AsyncMock(return_value=public)) as oauth,
    ):
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/dashboard_issues", "repository": "owner/public", "refresh": True})
        assert msg["result"]["issues"] == public.issues
        assert msg["result"]["total"] == 3
        oauth.assert_awaited_once_with(hass, "owner/public", refresh=True)


async def test_dashboard_issues_no_private_data_after_token_change(hass, entry, hass_ws_client):
    await _setup(hass, entry)

    async def rotated(*args):
        hass.config_entries.async_update_entry(entry, data={})
        return Items(issues=[{"repo": "owner/private", "number": 7}])

    with patch("custom_components.github_card.panel.async_private_items", side_effect=rotated):
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/dashboard_issues", "repository": "owner/private"})
        assert msg["result"] == {"issues": [], "error": "account_changed"}


async def test_dashboard_issues_all_repositories(hass, entry, hass_ws_client):
    await _setup(hass, entry)
    public = Items(issues=[{"repo": "owner/public", "number": 1}], totals={"owner": {"issues": 1}})
    private = PrivateOwned(
        [private_repository(PRIVATE)], "owner",
        items=Items(issues=[{"repo": "owner/private", "number": 7}], totals={"owner/private": {"issues": 1, "pulls": 0}}),
    )
    with (
        patch("custom_components.github_card.panel.async_owned_todo", AsyncMock(return_value=public)),
        patch("custom_components.github_card.panel.async_private_snapshot", AsyncMock(return_value=private)),
    ):
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/dashboard_issues"})
        assert {issue["repo"] for issue in msg["result"]["issues"]} == {"owner/public", "owner/private"}
        assert msg["result"]["total"] == 2
        assert "pulls" not in msg["result"]


async def test_removed_legacy_projects_credentials_preserve_pat(hass, entry, hass_ws_client):
    hass.config_entries.async_update_entry(entry, data={
        **entry.data, "projects_access_token": "ghp_obsolete", "projects_owner": "owner", "projects_number": 2,
    })
    await _setup(hass, entry)
    assert entry.data[PAT_KEY] == SECRET
    assert not any(key.startswith("projects_") for key in entry.data)
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": SOURCE_RECONFIGURE, "entry_id": entry.entry_id}
    )
    assert "ghp_obsolete" not in str(result) and SECRET not in str(result)
    assert "projects_access_token" not in str(result)
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/project_board"})
    assert not msg["success"]


async def test_label_catalog_uses_only_existing_tokens_and_authorized_repos(hass, entry, aioclient_mock):
    from custom_components.github_card.issue_labels import _catalog_batch, async_issue_label_catalog
    from homeassistant.helpers.aiohttp_client import async_get_clientsession

    aioclient_mock.post(GRAPHQL_URL, json={"data": {
        "r0": {"nameWithOwner": "owner/private", "isPrivate": True, "labels": {"nodes": [{"name": "status:hidden"}]}},
        "r1": {"nameWithOwner": "owner/public", "isPrivate": False, "labels": {"nodes": [{"name": "status:ready"}]}},
    }})
    result, limited = await _catalog_batch(async_get_clientsession(hass), "oauth", ["owner/private", "owner/public"], False)
    assert result == {"owner/public": [{"name": "status:ready", "color": ""}]}
    assert "status:hidden" not in str(result)
    with patch("custom_components.github_card.issue_labels._catalog_batch", AsyncMock(side_effect=[
        (result, False), ({"owner/private": [{"name": "status:testing", "color": ""}]}, False),
    ])) as fetch:
        catalog, limited = await async_issue_label_catalog(hass, ["owner/private", "owner/public"], "oauth", SECRET)
        assert not limited
        assert catalog["owner/private"][0]["name"] == "status:testing"
        assert fetch.call_args_list[0].args[1:] == ("oauth", ["owner/private", "owner/public"], False)
        assert fetch.call_args_list[1].args[1:] == (SECRET, ["owner/private"], True)


async def test_dashboard_label_catalog_and_saved_prefix(hass, entry, hass_ws_client):
    await _setup(hass, entry)
    private = Items(issues=[{"repo": "owner/private", "number": 7}])
    with (
        patch("custom_components.github_card.panel.async_private_items", AsyncMock(return_value=private)),
        patch("custom_components.github_card.panel.async_issue_label_catalog", AsyncMock(return_value=({"owner/private": [{"name": "status:ready"}]}, False))) as catalog,
    ):
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/dashboard_issues", "repository": "owner/private", "include_catalog": True})
        assert msg["result"]["label_catalog"] == {"owner/private": [{"name": "status:ready"}]}
        assert catalog.call_args.args[3] == SECRET
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "issue_board_prefix": "stage"})
    assert msg["result"]["settings"]["issue_board_prefix"] == "stage"
    assert entry.options["issue_board_prefix"] == "stage"


async def test_private_admin_snapshot_cache_isolated_and_refreshable(hass, entry):
    from custom_components.github_card.private_repositories import PRIVATE_CACHE
    private = PrivateOwned([ROW], "owner", items=Items())
    with patch("custom_components.github_card.private_repositories._fetch_private_snapshot", AsyncMock(return_value=private)) as fetch:
        first = await async_private_snapshot(hass, SECRET)
        first.repositories.clear()
        second = await async_private_snapshot(hass, SECRET)
        assert second.repositories and fetch.await_count == 1
        await async_private_snapshot(hass, SECRET, refresh=True)
        assert fetch.await_count == 2
        hass.config_entries.async_update_entry(entry, data={})
        assert (await async_private_snapshot(hass, SECRET)).error == "account_changed"
        assert PRIVATE_CACHE not in hass.data[DOMAIN]


def test_merge_mine_own_private_pulls_only():
    public = Mine([{"repo": "owner/public", "number": 1, "author": "owner"}], "owner")
    private = PrivateOwned([ROW], "owner", items=Items(pulls=[
        {"repo": "owner/private", "number": 2, "author": "OWNER"},
        {"repo": "owner/private", "number": 3, "author": "someone"},
    ]))
    assert {row["number"] for row in merge_mine(public, private)["pulls"]} == {1, 2}
    private.login = "other"
    assert merge_mine(public, private)["pat_error"] == "account_mismatch"


async def test_private_mine_search_uses_pat_and_filters_public_or_other_authors(hass, entry, aioclient_mock):
    from custom_components.github_card.private_repositories import async_private_mine

    def pr(number, name, private, author):
        return {"number": number, "title": "PR", "author": {"login": author},
                "repository": {"nameWithOwner": name, "isPrivate": private, "isArchived": False}}

    aioclient_mock.post(GRAPHQL_URL, json={"data": {"viewer": {"login": "owner"}, "search": {
        "nodes": [pr(1, "collab/private", True, "owner"), pr(2, "owner/public", False, "owner"),
                  pr(3, "owner/private", True, "other")], "pageInfo": {"hasNextPage": False}}}})
    with patch("custom_components.github_card.private_repositories.validate_pat", AsyncMock(return_value="owner")):
        result = await async_private_mine(hass, SECRET)
    assert result.error is None
    assert [row["number"] for row in result.items.pulls] == [1]
    assert result.repositories == [{"name": "collab/private", "private": True}]
    assert aioclient_mock.mock_calls[0][3]["Authorization"] == f"Bearer {SECRET}"
    assert SECRET not in str(result)


async def test_private_snapshot_adds_stats_and_global_coverage(hass, entry, aioclient_mock):
    from custom_components.github_card.private_repositories import global_counts

    with patch("custom_components.github_card.private_repositories.async_private_owned",
               AsyncMock(return_value=PrivateOwned([private_repository(PRIVATE)], "owner"))):
        aioclient_mock.post(GRAPHQL_URL, json={"data": {"r0": {**NODE, "watchers": {"totalCount": 4},
            "closedIssues": {"totalCount": 9}, "mergedPulls": {"totalCount": 3}}}})
        result = await async_private_snapshot(hass, SECRET)
    stats = result.repositories[0]["stats"]
    assert stats["closed_issues_count"] == 9
    assert stats["merged_pulls_count"] == 3
    assert stats["subscribers_count"] == 4
    counts = global_counts([*result.repositories, {"name": "owner/unknown", "stats": {}}])
    assert counts["closed_issues_count"] == {"value": 9, "known": 1, "repositories": 2, "complete": False}
    assert counts["downloads_total"]["value"] is None

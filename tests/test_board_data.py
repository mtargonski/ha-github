"""Issues Board uses only existing credentials and bounds all reads."""

from unittest.mock import AsyncMock, patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card.const import DOMAIN
from custom_components.github_card.board_data import _board_batch, _board_query, async_board_data
from custom_components.github_card.private_repositories import PrivateOwned
from custom_components.github_card.pat_auth import PAT_KEY

from .test_init import _setup, _ws

SECRET = "test_pat_not_a_real_secret"


@pytest.fixture
def entry(hass):
    entry = MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={PAT_KEY: SECRET})
    entry.add_to_hass(hass)
    return entry


async def test_batch_checks_repo_privacy_and_state(hass):
    from homeassistant.helpers.aiohttp_client import async_get_clientsession

    answer = {
        "r0": {"nameWithOwner": "owner/private", "isPrivate": True, "labels": {
            "nodes": [{"name": "status:done", "color": "aabbcc"}]},
            "issues": {"totalCount": 2, "nodes": [
                {"number": 1, "state": "CLOSED", "title": "Closed"},
                {"number": 2, "state": "OPEN", "title": "Wrong state"},
            ]}},
        "r1": {"nameWithOwner": "owner/public", "isPrivate": False, "labels": {"nodes": []},
            "issues": {"totalCount": 0, "nodes": []}},
    }
    with patch("custom_components.github_card.board_data._query", AsyncMock(return_value=(answer, None))) as query:
        rows, labels, totals, limited, error = await _board_batch(
            async_get_clientsession(hass), SECRET, ["owner/private", "owner/public"], True, "CLOSED",
        )
    assert [row["number"] for row in rows] == [1]
    assert rows[0]["state"] == "CLOSED"
    assert totals == {"owner/private": 2}
    assert labels["owner/private"][0]["name"] == "status:done"
    assert limited and error is None
    assert "states: CLOSED" in query.call_args.args[2]
    assert "states: [OPEN, CLOSED]" in _board_query(["owner/private"], "ALL")


async def test_scope_empty_repo_and_cache(hass, entry):
    private = PrivateOwned([{"name": "owner/private"}], "owner")
    with (
        patch("custom_components.github_card.board_data._public_scope", AsyncMock(return_value=(["owner/empty"], "owner", None))),
        patch("custom_components.github_card.board_data.async_private_owned", AsyncMock(return_value=private)),
        patch("custom_components.github_card.board_data.access_token", return_value="oauth"),
        patch("custom_components.github_card.board_data._board_batch", AsyncMock(side_effect=[
            ([], {"owner/empty": [{"name": "status:ready"}]}, {"owner/empty": 0}, False, None),
            ([{"repo": "owner/private", "number": 2, "state": "CLOSED"}], {"owner/private": []}, {"owner/private": 1}, False, None),
            ([], {"owner/empty": [{"name": "status:ready"}]}, {"owner/empty": 0}, False, None),
        ])) as fetch,
    ):
        result = await async_board_data(hass, "ALL")
        assert result["total"] == 1
        assert result["repositories"] == ["owner/empty", "owner/private"]
        assert result["label_catalog"]["owner/empty"][0]["name"] == "status:ready"
        assert not result["catalog_limited"]
        result["issues"].clear()
        cached = await async_board_data(hass, "ALL")
        assert len(cached["issues"]) == 1 and fetch.await_count == 2
        selected = await async_board_data(hass, "CLOSED", "owner/empty")
        assert selected["total"] == 0 and fetch.await_count == 3
        assert (await async_board_data(hass, "ALL", "other/hidden"))["error"] == "not_found"
    assert SECRET not in str(cached)


async def test_scope_rejects_mismatched_account_and_rotated_pat(hass, entry):
    with (
        patch("custom_components.github_card.board_data._public_scope", AsyncMock(return_value=([], "owner", None))),
        patch("custom_components.github_card.board_data.async_private_owned", AsyncMock(return_value=PrivateOwned([{"name": "other/private"}], "other"))),
        patch("custom_components.github_card.board_data._board_batch", AsyncMock()) as fetch,
    ):
        result = await async_board_data(hass)
        assert result["repositories"] == []
        assert result["error"] == "account_mismatch"
        fetch.assert_not_awaited()

    async def rotated(*args):
        hass.config_entries.async_update_entry(entry, data={})
        return PrivateOwned([{"name": "owner/private"}], "owner")

    with patch("custom_components.github_card.board_data.async_private_owned", side_effect=rotated):
        result = await async_board_data(hass)
        assert result == {"issues": [], "error": "account_changed"}


async def test_board_websocket_admin_only(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    payload = {"type": f"{DOMAIN}/dashboard_issues", "repository": "owner/private", "board_state": "CLOSED"}
    with patch("custom_components.github_card.panel.async_board_data", AsyncMock(return_value={"issues": [], "total": 0})) as fetch:
        assert (await _ws(hass, hass_ws_client, payload))["success"]
        fetch.assert_awaited_once_with(hass, "CLOSED", "owner/private", False)
        client = await hass_ws_client(hass, hass_read_only_access_token)
        await client.send_json_auto_id(payload)
        assert not (await client.receive_json())["success"]
        fetch.assert_awaited_once()

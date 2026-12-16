"""Saved view validation, private persistence, isolation and WebSocket permissions."""
import asyncio

from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card.board_views import (
    MAX_VIEWS, VIEWS_STORAGE_KEY, async_board_views, async_remove_board_views,
)
from custom_components.github_card.const import DOMAIN
from .test_init import _setup, _ws

VIEW = {
    "name": "HomeLab",
    "repository": "owner/private",
    "prefix": "status",
    "columns": "issue,priority,status,labels",
    "filters": {"status": "testing", "area": "area:homelab", "priority": "high"},
    "preferences": {
        "issue_board_mode": "table", "issue_board_state": "OPEN", "issue_board_sort": "priority",
        "issue_board_order": "testing,ready,done", "issue_board_hide_empty": True,
        "issue_board_show_labels": False, "issue_board_density": "compact", "issue_board_refresh": 5,
    },
}


async def test_crud_persistence_and_per_user_isolation(hass):
    result = await async_board_views(hass, "alice", {"action": "create", "revision": 0, "view": VIEW})
    assert result["ok"] and result["revision"] == 1
    ident = result["selected"]
    assert result["views"][0]["view"]["repository"] == "owner/private"
    assert result["views"][0]["view"]["filters"]["label"] == ""
    other = await async_board_views(hass, "bob", {"action": "list"})
    assert other == {"ok": True, "revision": 0, "views": []}
    denied = await async_board_views(hass, "bob", {"action": "delete", "revision": 0, "id": ident})
    assert not denied["ok"] and denied["error"] == "not_found"
    # Reload Store from disk, as a new integration process would.
    hass.data.pop(VIEWS_STORAGE_KEY + "_runtime")
    loaded = await async_board_views(hass, "alice", {"action": "list"})
    assert loaded["views"][0]["id"] == ident
    duplicate = await async_board_views(hass, "alice", {"action": "create", "revision": 1,
                                                        "view": {**VIEW, "name": "homelab"}})
    assert duplicate["error"] == "duplicate_name"
    renamed = await async_board_views(hass, "alice", {"action": "rename", "revision": 1, "id": ident, "name": "Infra"})
    assert renamed["views"][0]["view"]["name"] == "Infra"
    stale = await async_board_views(hass, "alice", {"action": "update", "revision": 1, "id": ident, "view": VIEW})
    assert stale["error"] == "conflict" and stale["revision"] == 2
    updated = await async_board_views(hass, "alice", {"action": "update", "revision": 2, "id": ident,
                                                       "view": {**VIEW, "name": "Infra", "repository": ""}})
    assert updated["views"][0]["view"]["repository"] == ""
    deleted = await async_board_views(hass, "alice", {"action": "delete", "revision": 3, "id": ident})
    assert deleted["ok"] and deleted["views"] == []
    await async_remove_board_views(hass)
    assert (await async_board_views(hass, "alice", {"action": "list"}))["revision"] == 0


async def test_invalid_payloads_and_concurrent_writes(hass):
    for bad in ({**VIEW, "token": "secret"}, {**VIEW, "filters": {"search": "secret"}},
                {**VIEW, "repository": "https://github.com/x/y"}, {**VIEW, "name": "\ninvalid"}):
        result = await async_board_views(hass, "alice", {"action": "create", "revision": 0, "view": bad})
        assert result["error"] == "invalid_view"
    results = await asyncio.gather(*[async_board_views(hass, "alice", {"action": "create", "revision": 0,
                                                                     "view": {**VIEW, "name": name}})
                                     for name in ("One", "Two")])
    assert sum(result["ok"] for result in results) == 1
    assert {result.get("error") for result in results} == {None, "conflict"}
    for i in range(1, MAX_VIEWS):
        assert (await async_board_views(hass, "alice", {"action": "create", "revision": i,
                                                        "view": {**VIEW, "name": f"View {i}"}}))["ok"]
    assert (await async_board_views(hass, "alice", {"action": "create", "revision": MAX_VIEWS,
                                                    "view": VIEW}))["error"] == "limit"


async def test_board_views_ws_admin_only_and_request_id_separate(hass, hass_ws_client, hass_read_only_access_token):
    entry = MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    payload = {"type": f"{DOMAIN}/board_views", "action": "create", "revision": 0, "view": VIEW}
    result = await _ws(hass, hass_ws_client, payload)
    assert result["success"] and result["result"]["ok"]
    ident = result["result"]["selected"]
    response = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/board_views", "action": "rename",
                                                  "revision": 1, "view_id": ident, "name": "Other"})
    assert response["success"] and response["result"]["views"][0]["view"]["name"] == "Other"
    client = await hass_ws_client(hass, hass_read_only_access_token)
    for action in ({"action": "list"}, {"action": "delete", "revision": 2, "view_id": ident}):
        await client.send_json_auto_id({"type": f"{DOMAIN}/board_views", **action})
        denied = await client.receive_json()
        assert not denied["success"]
        assert "owner/private" not in str(denied)
    settings = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/settings"})
    assert "owner/private" not in str(settings["result"])

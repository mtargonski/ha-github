"""Workflow notification tests: bounded reads, opaque baseline, delivery and permissions."""
from unittest.mock import AsyncMock, patch

import pytest

from custom_components.github_card.issue_notifications import (
    EVENT, NOTIFY_DEFAULTS, IssueWorkflowPoller, _read_repo, async_read_workflow,
    calculate_changes, notification_config,
)
from .test_init import _setup, _ws

SALT = "ab" * 32
CONFIG = {**NOTIFY_DEFAULTS, "issue_notify_enabled": True, "issue_notify_repositories": "owner/private",
          "issue_notify_targets": "notify.mobile_app_phone", "issue_notify_events": True}
KEY = ("owner/private", 321)


def test_changes_baseline_and_completion_deduplication():
    marks, counts = calculate_changes(SALT, None, {KEY: ("OPEN", "backlog")}, CONFIG)
    assert counts == {}
    assert "owner/private" not in str(marks)
    assert all(len(key) == 64 and len(value[1]) == 64 for key, value in marks.items())
    marks, counts = calculate_changes(SALT, marks, {KEY: ("OPEN", "testing")}, CONFIG)
    assert counts == {"testing": 1}
    marks, counts = calculate_changes(SALT, marks, {KEY: ("OPEN", "testing")}, CONFIG)
    assert counts == {}
    marks, counts = calculate_changes(SALT, marks, {KEY: ("OPEN", "done")}, CONFIG)
    assert counts == {"completed": 1}
    marks, counts = calculate_changes(SALT, marks, {KEY: ("CLOSED", "done")}, CONFIG)
    assert counts == {}
    _, counts = calculate_changes(SALT, marks, {KEY: ("CLOSED", "done"), ("owner/private", 322): ("OPEN", "ready")}, CONFIG)
    assert counts == {"new": 1}


def test_configuration_rejects_nonmobile_service_and_invalid_scope():
    assert notification_config({**CONFIG, "issue_notify_targets": "notify.notify"})["issue_notify_enabled"] is False
    assert notification_config({**CONFIG, "issue_notify_repositories": "owner/*"})["issue_notify_enabled"] is False
    assert notification_config({**CONFIG, "issue_notify_minutes": 1})["issue_notify_enabled"] is False
    config = notification_config({**CONFIG, "issue_notify_repositories": "Owner/Private,owner/private"})
    assert config["issue_notify_repositories"] == "owner/private"


def _page(nodes, more=False, cursor=None, private=True, total=None):
    return {"viewer": {"login": "owner"}, "rateLimit": {"remaining": 300},
            "repository": {"nameWithOwner": "owner/private", "isPrivate": private, "isArchived": False,
                           "issues": {"totalCount": len(nodes) if total is None else total, "nodes": nodes,
                                      "pageInfo": {"hasNextPage": more, "endCursor": cursor}}}}


def _row(number, *labels):
    return {"number": number, "state": "OPEN", "labels": {
        "nodes": [{"name": label} for label in labels], "pageInfo": {"hasNextPage": False}}}


async def test_repo_pages_private_and_conflicting_labels():
    with patch("custom_components.github_card.issue_notifications._query", AsyncMock(side_effect=[
        (_page([_row(1, "status:ready")], True, "next", total=2), None),
        (_page([_row(2, "status:testing", "status:done")], total=2), None),
    ])) as fetch:
        rows, error = await _read_repo(None, "pat", "owner/private", True, "owner", "status")
        assert error is None and rows == {1: ("OPEN", "ready"), 2: ("OPEN", None)}
        assert fetch.call_args_list[1].args[3]["after"] == "next"
    with patch("custom_components.github_card.issue_notifications._query", AsyncMock(return_value=(_page([_row(1)], private=True), None))):
        assert await _read_repo(None, "oauth", "owner/private", False, "owner", "status") == (None, "repo_unavailable")
    with patch("custom_components.github_card.issue_notifications._query", AsyncMock(return_value=(_page([_row(1)], total=2), None))):
        assert await _read_repo(None, "pat", "owner/private", True, "owner", "status") == (None, "incomplete_issues")


async def test_no_private_read_for_mismatched_accounts(hass):
    with (
        patch("custom_components.github_card.issue_notifications._viewer", AsyncMock(side_effect=[("owner", None), ("other", None)])),
        patch("custom_components.github_card.issue_notifications._read_repo", AsyncMock()) as fetch,
    ):
        assert await async_read_workflow(hass, CONFIG, "oauth", "pat") == (None, "account_mismatch")
        fetch.assert_not_awaited()


async def test_poller_restart_and_delivery_no_private_content(hass):
    events, calls = [], []
    hass.bus.async_listen(EVENT, lambda event: events.append(event.data))

    async def notify(call):
        calls.append(dict(call.data))

    hass.services.async_register("notify", "mobile_app_phone", notify)
    options = dict(CONFIG)
    first = IssueWorkflowPoller(hass, lambda: options)
    first._active = True
    with (
        patch.object(first, "_credentials", return_value=("oauth", "pat")),
        patch("custom_components.github_card.issue_notifications.async_read_workflow", AsyncMock(return_value=({KEY: ("OPEN", "ready")}, None))),
    ):
        await first._fetch()
    assert first.last_result == "baseline"
    assert not calls and not events
    saved = await first._store.async_load()
    assert "owner/private" not in str(saved) and "oauth" not in str(saved) and "'pat'" not in str(saved)
    # A fresh poller loads the same persistent baseline, not a new in-memory snapshot.
    second = IssueWorkflowPoller(hass, lambda: options)
    second._active = True
    with (
        patch.object(second, "_credentials", return_value=("oauth", "pat")),
        patch("custom_components.github_card.issue_notifications.async_read_workflow", AsyncMock(return_value=({KEY: ("OPEN", "testing")}, None))),
    ):
        await second._fetch()
        await second._fetch()
    await hass.async_block_till_done()
    assert len(calls) == 1
    assert events == [{"kind": "testing", "count": 1}]
    assert "owner/private" not in str(calls) and "321" not in str(calls)
    assert calls[0]["data"]["url"] == "/github-config"


async def test_poller_partial_read_preserves_baseline_and_backoff(hass):
    poller = IssueWorkflowPoller(hass, lambda: CONFIG)
    poller._active = True
    with (
        patch.object(poller, "_credentials", return_value=("oauth", "pat")),
        patch("custom_components.github_card.issue_notifications.async_read_workflow", AsyncMock(return_value=(None, "http_429"))) as fetch,
        patch.object(poller._store, "async_save", AsyncMock()) as save,
    ):
        await poller._fetch()
        await poller._fetch()
        assert fetch.await_count == 1 and poller.last_result == "http_429"
        save.assert_not_awaited()


async def test_workflow_settings_admin_only(hass, hass_ws_client, hass_read_only_access_token):
    from pytest_homeassistant_custom_component.common import MockConfigEntry
    from custom_components.github_card.const import DOMAIN

    entry = MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    payload = {"type": f"{DOMAIN}/update_settings", "issue_notify_repositories": "Owner/Private",
               "issue_notify_targets": "notify.mobile_app_phone", "issue_notify_minutes": 10}
    result = await _ws(hass, hass_ws_client, payload)
    assert result["success"] and result["result"]["settings"]["issue_notify_repositories"] == "owner/private"
    assert not entry.options["issue_notify_enabled"]
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({**payload, "issue_notify_enabled": True})
    assert not (await client.receive_json())["success"]
    assert not entry.options["issue_notify_enabled"]


async def test_private_repo_issues_are_read_with_pat_only(hass):
    with (
        patch("custom_components.github_card.issue_notifications._viewer", AsyncMock(side_effect=[("owner", None), ("owner", None)])),
        patch("custom_components.github_card.issue_notifications._public_visibility", AsyncMock(return_value=(False, "repo_unavailable"))) as visibility,
        patch("custom_components.github_card.issue_notifications._read_repo", AsyncMock(return_value=({321: ("OPEN", "testing")}, None))) as read,
    ):
        result, error = await async_read_workflow(hass, CONFIG, "oauth", "pat")
        assert result == {KEY: ("OPEN", "testing")} and error is None
        assert visibility.call_args.args[1] == "oauth"
        read.assert_awaited_once()
        assert read.call_args.args[1:4] == ("pat", "owner/private", True)


async def test_poller_credentials_change_discards_pending_read(hass):
    poller = IssueWorkflowPoller(hass, lambda: CONFIG)
    poller._active = True
    with (
        patch.object(poller, "_credentials", side_effect=[("oauth", "pat"), ("oauth", "new_pat")]),
        patch("custom_components.github_card.issue_notifications.async_read_workflow", AsyncMock(return_value=({KEY: ("OPEN", "testing")}, None))),
        patch.object(poller._store, "async_save", AsyncMock()) as save,
    ):
        await poller._fetch()
        assert poller.last_result == "account_or_settings_changed"
        save.assert_not_awaited()


async def test_manual_actions_diagnostics_and_cooldown(hass):
    calls = []
    async def notify(call):
        calls.append(dict(call.data))
    hass.services.async_register("notify", "mobile_app_phone", notify)
    poller = IssueWorkflowPoller(hass, lambda: CONFIG)
    poller._active = True
    with (
        patch.object(poller, "_credentials", return_value=("oauth", "pat")),
        patch("custom_components.github_card.issue_notifications.async_read_workflow", AsyncMock(return_value=({KEY: ("OPEN", "testing")}, None))) as read,
    ):
        assert await poller.async_action("scan") == "baseline"
        assert poller.diagnostics()["issue_count"] == 1
        assert poller.diagnostics()["last_success_at"] is not None
        assert await poller.async_action("scan") == "cooldown"
        assert await poller.async_action("test") == "accepted"
        assert await poller.async_action("test") == "cooldown"
        assert read.await_count == 1
    assert len(calls) == 1
    diag = poller.diagnostics()
    assert diag["delivery"] is None and diag["test_delivery"]["accepted"] == 1
    assert "owner/private" not in str(diag)
    assert diag["changes"] == {}


async def test_manual_workflow_endpoint_is_admin_only(hass, hass_ws_client, hass_read_only_access_token):
    from pytest_homeassistant_custom_component.common import MockConfigEntry
    from custom_components.github_card.const import DOMAIN
    entry = MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    payload = {"type": f"{DOMAIN}/workflow_action", "action": "test"}
    result = await _ws(hass, hass_ws_client, payload)
    assert result["success"] and result["result"]["result"] == "disabled"
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id(payload)
    assert not (await client.receive_json())["success"]

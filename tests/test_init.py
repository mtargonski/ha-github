"""Setup, config flow, the panel, the card resource and the panel's WebSocket commands."""

from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.components.frontend import DATA_PANELS
from homeassistant.config_entries import SOURCE_USER, ConfigEntryState
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import device_registry as dr
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card.const import CARD_URL, DOMAIN, PANEL_PATH, PANEL_URL, REPO_DEFAULTS, VERSION

OWN = ["juju35/ha-parcel", "juju35/ha-weather-card", "juju35/aaos-parcel"]
STARRED = ["home-assistant/core"]


@pytest.fixture
def entry(hass):
    entry = MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={}, options={})
    entry.add_to_hass(hass)
    return entry


@pytest.fixture
def github(hass):
    """The core GitHub integration's entry, following ha-parcel, with its account device."""
    gh = MockConfigEntry(
        domain="github",
        data={"access_token": "x"},
        subentries_data=[
            {
                "data": {"repository": "juju35/ha-parcel"},
                "subentry_type": "repository",
                "title": "juju35/ha-parcel",
                "unique_id": "juju35/ha-parcel",
            }
        ],
    )
    gh.add_to_hass(hass)
    dr.async_get(hass).async_get_or_create(
        config_entry_id=gh.entry_id, identifiers={("github", "575235")}, name="juju35"
    )
    return gh


async def _setup(hass, entry):
    assert await async_setup_component(hass, "lovelace", {})
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def _ws(hass, hass_ws_client, payload):
    client = await hass_ws_client(hass)
    await client.send_json_auto_id(payload)
    return await client.receive_json()


async def test_config_flow_single_entry(hass):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["options"] == {
        "issue_notify_enabled": False,
        "issue_notify_repositories": "",
        "issue_notify_prefix": "status",
        "issue_notify_statuses": "testing,done",
        "issue_notify_targets": "",
        "issue_notify_minutes": 5,
        "issue_notify_new": True,
        "issue_notify_closed": True,
        "issue_notify_events": False,
        "issue_board_prefix": "status",
        "issue_board_columns": "issue,status,priority,area,state,updated,labels",
        "issue_board_mode": "board",
        "issue_board_state": "ALL",
        "issue_board_sort": "updated",
        "issue_board_order": "",
        "issue_board_hide_empty": False,
        "issue_board_show_labels": True,
        "issue_board_density": "comfortable",
        "issue_board_refresh": 0,
        "filter": "",
        "suggest_starred": True,
        "ignore_archived": False,
        "notify_issues": False,
        "notify_pulls": False,
        "notify_releases": False,
        "refresh_minutes": 15,
        "owned_refresh_minutes": 0,
        "owned_notify_issues": False,
        "owned_notify_pulls": False,
        "owned_notify_releases": False,
        "owned_hide_archived": False,
        "hide_toolbar": "off",
        "branch_age_days": 1,
        **REPO_DEFAULTS,
    }
    again = await hass.config_entries.flow.async_init(DOMAIN, context={"source": SOURCE_USER})
    assert again["type"] is FlowResultType.ABORT
    assert again["reason"] == "single_instance_allowed"


async def test_panel_for_admins_and_files_served(hass, entry, hass_client):
    await _setup(hass, entry)
    assert entry.state is ConfigEntryState.LOADED
    panel = hass.data[DATA_PANELS][PANEL_PATH]
    assert panel.require_admin
    assert panel.sidebar_title == "GitHub"
    assert panel.config["_panel_custom"]["module_url"] == f"{PANEL_URL}?v={VERSION}"
    client = await hass_client()
    for url, marker in ((PANEL_URL, f'GITHUB_PANEL_VERSION = "{VERSION}"'), (CARD_URL, f'const VERSION = "{VERSION}"')):
        resp = await client.get(url)
        assert resp.status == 200
        assert marker in await resp.text()


async def test_unload_removes_panel(hass, entry):
    await _setup(hass, entry)
    await hass.config_entries.async_unload(entry.entry_id)
    assert PANEL_PATH not in hass.data[DATA_PANELS]
    # Loaded again: the panel comes back
    await hass.config_entries.async_setup(entry.entry_id)
    assert PANEL_PATH in hass.data[DATA_PANELS]


async def test_card_resource_replaces_the_former_dashboard_card(hass, entry):
    assert await async_setup_component(hass, "lovelace", {})
    resources = hass.data["lovelace"].resources
    await resources.async_get_info()
    await resources.async_create_item(
        {"res_type": "module", "url": "/hacsfiles/ha-github-card/github-card.js?hacstag=1"}
    )
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    urls = [item["url"] for item in resources.async_items()]
    assert urls == [f"{CARD_URL}?v={VERSION}"]
    # Removed with the entry
    await hass.config_entries.async_remove(entry.entry_id)
    assert not list(resources.async_items())


async def test_repositories_without_github(hass, entry, hass_ws_client):
    await _setup(hass, entry)
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
    assert msg["result"]["configured"] is False


async def test_repositories_suggest_other_accounts_only(hass, entry, github, hass_ws_client):
    """Repositories suggests the starred repositories of other accounts (yours are in My repositories)."""
    await _setup(hass, entry)
    github.mock_state(hass, ConfigEntryState.LOADED)
    starred = [*STARRED, "esphome/esphome", "esphome/archived-thing"]
    offered = [n for n in OWN + starred if n != "juju35/ha-parcel"]
    with patch("custom_components.github_card.repositories.async_offered", return_value=offered):
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
        r = msg["result"]
        assert r["login"] == "juju35"
        # A followed repository of yours stays listed as followed; yours are never suggested
        assert r["followed"] == ["juju35/ha-parcel"]
        assert r["offered"] == ["esphome/archived-thing", "esphome/esphome", "home-assistant/core"]
        assert r["offered_error"] is False

        msg = await _ws(
            hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "filter": " esphome/* ,, home-assistant/* "}
        )
        assert msg["result"]["settings"]["filter"] == "esphome/*, home-assistant/*"
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "filter": "esphome/*"})
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
        assert msg["result"]["offered"] == ["esphome/archived-thing", "esphome/esphome"]

        # Archived repositories ignored: hidden from the suggested ones, the followed ones still listed
        archived = AsyncMock(return_value={"esphome/archived-thing"})
        with patch("custom_components.github_card.repositories.async_archived", archived):
            await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "ignore_archived": True})
            assert entry.options["ignore_archived"] is True
            msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
            assert msg["result"]["offered"] == ["esphome/esphome"]
            assert msg["result"]["followed"] == ["juju35/ha-parcel"]
            # GitHub could not say: nothing hidden
            archived.return_value = None
            msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
            assert msg["result"]["offered"] == ["esphome/archived-thing", "esphome/esphome"]

        # Starred repositories not suggested: only the add field remains
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "suggest_starred": False})
        assert entry.options["suggest_starred"] is False
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
        assert msg["result"]["offered"] == []


async def test_hide_toolbar_setting(hass, entry, hass_ws_client):
    await _setup(hass, entry)
    # Shown by default, and given in the panel's registration (read before the settings arrive)
    assert hass.data[DATA_PANELS][PANEL_PATH].config["hide_toolbar"] == "off"
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "hide_toolbar": "non_admin"})
    assert msg["result"]["settings"]["hide_toolbar"] == "non_admin"
    assert entry.options["hide_toolbar"] == "non_admin"
    # Registered again with the new choice
    assert hass.data[DATA_PANELS][PANEL_PATH].config["hide_toolbar"] == "non_admin"
    # A switch sent by an older panel: on, hidden for everyone
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "hide_toolbar": True})
    assert msg["result"]["settings"]["hide_toolbar"] == "all"


async def test_hide_toolbar_old_switch(hass, entry):
    # Saved as a switch by an older version: on reads as hidden for everyone
    hass.config_entries.async_update_entry(entry, options={**entry.options, "hide_toolbar": True})
    await _setup(hass, entry)
    assert hass.data[DATA_PANELS][PANEL_PATH].config["hide_toolbar"] == "all"


async def test_refresh_minutes_setting(hass, entry, hass_ws_client):
    await _setup(hass, entry)
    # Default in the settings
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/settings"})
    assert msg["result"]["settings"]["refresh_minutes"] == 15
    # A valid value is stored
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "refresh_minutes": 30})
    assert msg["result"]["settings"]["refresh_minutes"] == 30
    assert entry.options["refresh_minutes"] == 30
    # Out of range is rejected by the schema
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/update_settings", "refresh_minutes": 0})
    res = await client.receive_json()
    assert res["success"] is False
    assert entry.options["refresh_minutes"] == 30


async def test_repositories_not_loaded(hass, entry, github, hass_ws_client):
    await _setup(hass, entry)
    with patch("custom_components.github_card.repositories.async_offered") as offered:
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
    offered.assert_not_called()
    assert msg["result"]["state"] == "not_loaded"
    assert msg["result"]["followed"] == ["juju35/ha-parcel"]
    assert msg["result"]["offered_error"] is True


async def test_follow_and_unfollow_in_one_reload(hass, entry, github, hass_ws_client):
    await _setup(hass, entry)
    github.mock_state(hass, ConfigEntryState.LOADED)
    with (
        patch(
            "custom_components.github_card.repositories.async_offered",
            return_value=["juju35/ha-weather-card", "juju35/aaos-parcel"],
        ),
        patch.object(hass.config_entries, "async_unload", return_value=True) as unload,
        patch.object(hass.config_entries, "async_setup", return_value=True) as setup,
    ):
        msg = await _ws(
            hass,
            hass_ws_client,
            {
                "type": f"{DOMAIN}/follow",
                "add": ["JUJU35/ha-weather-card", "juju35/aaos-parcel", "juju35/nope"],
                "remove": ["juju35/ha-parcel"],
            },
        )
    result = msg["result"]
    assert result["ok"]
    assert result["added"] == ["juju35/ha-weather-card", "juju35/aaos-parcel"]
    assert result["removed"] == ["juju35/ha-parcel"]
    assert result["skipped"] == ["juju35/nope"]
    assert unload.call_count == 1
    assert setup.call_count == 1
    names = sorted(s.data["repository"] for s in github.subentries.values())
    assert names == ["juju35/aaos-parcel", "juju35/ha-weather-card"]
    assert all(
        s.unique_id == s.data["repository"] and s.subentry_type == "repository" for s in github.subentries.values()
    )


async def test_follow_nothing_new_does_not_reload(hass, entry, github, hass_ws_client):
    await _setup(hass, entry)
    with patch.object(hass.config_entries, "async_unload") as unload:
        msg = await _ws(
            hass, hass_ws_client, {"type": f"{DOMAIN}/follow", "add": ["juju35/ha-parcel"], "remove": ["juju35/x"]}
        )
    assert msg["result"] == {"ok": True, "added": [], "removed": [], "skipped": ["juju35/x"]}
    unload.assert_not_called()


async def test_follow_errors(hass, entry, github, hass_ws_client):
    await _setup(hass, entry)
    with patch("custom_components.github_card.repositories.async_offered", return_value=None):
        msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/follow", "add": ["juju35/ha-weather-card"]})
    assert msg["result"] == {"ok": False, "error": "offered_unavailable"}
    # A name that is not owner/repo is refused by the schema
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/follow", "add": ["not a repo"]})
    assert not msg["success"]


async def test_follow_without_github(hass, entry, hass_ws_client):
    await _setup(hass, entry)
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/follow", "add": ["juju35/ha-parcel"]})
    assert msg["result"] == {"ok": False, "error": "github_not_configured"}


async def test_commands_need_an_admin(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({"type": f"{DOMAIN}/repositories"})
    msg = await client.receive_json()
    assert not msg["success"]
    assert msg["error"]["code"] == "unauthorized"


async def test_repositories_give_the_row_sensors(hass, entry, github, hass_ws_client):
    from homeassistant.helpers import entity_registry as er

    await _setup(hass, entry)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=github.entry_id, identifiers={("github", "juju35/ha-parcel")}, name="juju35/ha-parcel"
    )
    reg = er.async_get(hass)
    for key in ("stargazers_count", "issues_count", "latest_release", "latest_commit"):
        reg.async_get_or_create(
            "sensor", "github", f"1_{key}", config_entry=github, device_id=device.id, translation_key=key
        )
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
    rows = msg["result"]["sensors"]
    assert set(rows) == {"juju35/ha-parcel"}
    assert set(rows["juju35/ha-parcel"]) == {"stargazers_count", "issues_count", "latest_release", "latest_commit"}
    assert msg["result"]["account"] == {}


async def test_repositories_give_the_account_sensors(hass, entry, github, hass_ws_client):
    """The enabled counters of the account's device (not owner/repo); disabled ones and other keys are left out."""
    from homeassistant.helpers import entity_registry as er

    await _setup(hass, entry)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=github.entry_id, identifiers={("github", "juju35")}, name="juju35"
    )
    reg = er.async_get(hass)
    ids = {}
    for key in ("followers", "following", "public_gists", "stargazers_count"):
        ids[key] = reg.async_get_or_create(
            "sensor", "github", f"u_{key}", config_entry=github, device_id=device.id, translation_key=key
        ).entity_id
    reg.async_update_entity(ids["public_gists"], disabled_by=er.RegistryEntryDisabler.INTEGRATION)
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/repositories"})
    assert msg["result"]["account"] == {"followers": ids["followers"], "following": ids["following"]}


async def test_card_resource_updated_and_deduplicated(hass, entry):
    """An older version's resource is moved to the current one, duplicates of it are removed."""
    assert await async_setup_component(hass, "lovelace", {})
    resources = hass.data["lovelace"].resources
    await resources.async_get_info()
    for version in ("1.0.0", "1.0.1"):
        await resources.async_create_item({"res_type": "module", "url": f"{CARD_URL}?v={version}"})
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert [item["url"] for item in resources.async_items()] == [f"{CARD_URL}?v={VERSION}"]


async def test_card_loaded_on_every_page_when_resources_fail_or_in_yaml(hass, entry):
    """A resource that cannot be written, or dashboards in YAML mode: the card is loaded as an extra module."""
    assert await async_setup_component(hass, "lovelace", {})
    resources = hass.data["lovelace"].resources
    with (
        patch.object(resources, "async_create_item", AsyncMock(side_effect=RuntimeError("storage"))),
        patch("custom_components.github_card.add_extra_js_url") as extra,
    ):
        await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    assert f"{CARD_URL}?v={VERSION}" in [call.args[1] for call in extra.call_args_list]


async def test_yaml_dashboards(hass, entry):
    assert await async_setup_component(hass, "lovelace", {"lovelace": {"mode": "yaml"}})
    with patch("custom_components.github_card.add_extra_js_url") as extra:
        await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    assert f"{CARD_URL}?v={VERSION}" in [call.args[1] for call in extra.call_args_list]
    # Removing the entry has no resource to drop
    await hass.config_entries.async_remove(entry.entry_id)


async def test_card_registered_once_home_assistant_has_started(hass, entry):
    from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
    from homeassistant.core import CoreState

    assert await async_setup_component(hass, "lovelace", {})
    resources = hass.data["lovelace"].resources
    hass.set_state(CoreState.starting)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    await resources.async_get_info()
    assert not list(resources.async_items())
    hass.set_state(CoreState.running)
    hass.bus.async_fire(EVENT_HOMEASSISTANT_STARTED)
    await hass.async_block_till_done()
    assert [item["url"] for item in resources.async_items()] == [f"{CARD_URL}?v={VERSION}"]


async def test_update_settings_drops_keys_of_older_versions(hass, hass_ws_client):
    entry = MockConfigEntry(domain=DOMAIN, data={}, options={"include_starred": True, "filter": "a/*"})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    msg = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/settings"})
    assert "include_starred" not in msg["result"]["settings"]
    await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings"})
    assert "include_starred" not in entry.options and entry.options["filter"] == "a/*"


async def test_board_preferences_saved_and_validated_admin_only(hass, entry, hass_ws_client, hass_read_only_access_token):
    await _setup(hass, entry)
    payload = {"type": f"{DOMAIN}/update_settings", "issue_board_mode": "table",
               "issue_board_state": "CLOSED", "issue_board_sort": "priority",
               "issue_board_order": "testing,backlog", "issue_board_hide_empty": True,
               "issue_board_show_labels": False, "issue_board_density": "compact", "issue_board_refresh": 5}
    msg = await _ws(hass, hass_ws_client, payload)
    assert msg["success"]
    assert entry.options["issue_board_mode"] == "table"
    assert entry.options["issue_board_state"] == "CLOSED"
    assert entry.options["issue_board_order"] == "testing,backlog"
    assert entry.options["issue_board_show_labels"] is False
    assert entry.options["issue_board_density"] == "compact"
    assert entry.options["issue_board_refresh"] == 5
    invalid = await _ws(hass, hass_ws_client, {**payload, "issue_board_mode": "unknown"})
    assert not invalid["success"]
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json_auto_id({**payload, "issue_board_mode": "list"})
    assert not (await client.receive_json())["success"]
    assert entry.options["issue_board_mode"] == "table"

"""Sidebar panel (administrators only) and its WebSocket commands.

The panel (``frontend/github-panel.js``) has four tabs: Repositories (follow / stop following the
repositories of your GitHub account in the GitHub integration, their counters and the GitHub Card's details),
Issues and Pull requests (open ones of the followed repositories) and Settings. Commands:

- ``github_card/repositories``: the GitHub integration's state, the followed repositories and the ones
  it offers that pass the settings;
- ``github_card/follow``: follows and unfollows repositories, with a single reload of the GitHub entry;
- ``github_card/add_repository``: follows a repository of another account given by its name or address, once
  GitHub confirms it exists and the token can read it;
- ``github_card/items``: the open issues and pull requests of the followed repositories (GitHub GraphQL API,
  with the GitHub integration's token, cached for 5 minutes; ``refresh`` asks GitHub again);
- ``github_card/subscribe_totals``: the open issue and pull request counts only (the sidebar badge, on every page);
- ``github_card/mine``: the open pull requests authored by the token's user, in any repository (GitHub search,
  cached for 5 minutes; ``refresh`` asks GitHub again);
- ``github_card/gh_status``: whether the GitHub CLI (``gh``) is installed on the Home Assistant host and signed in
  (the panel's Create tab shows only then; ``refresh`` asks gh again);
- ``github_card/create_repo``: creates a repository with gh (name, optional owner, description, homepage,
  topics, visibility, protections — the defaults of Settings unless given);
- ``github_card/owned``: every repository the token's user owns, followed or not, with its counters and latest
  activity (GitHub GraphQL API, cached for 5 minutes; ``refresh`` asks GitHub again);
- ``github_card/owned_todo``: the latest open issues and pull requests of all your repositories, followed or not
  (one GitHub search, your own pull requests left out; cached 5 minutes, ``refresh`` asks GitHub again);
- ``github_card/subscribe_owned``: My repositories pushed after each background fetch (Settings: an interval);
- ``github_card/repo_items``: the open issues and pull requests of one repository, followed or not (a repository
  unfolded in My repositories; cached for 5 minutes per repository, ``refresh`` asks GitHub again);
- ``github_card/branches``: the branches of the token user's own repositories (default ones left out), cached 5
  minutes, ``refresh`` asks GitHub again; ``github_card/delete_branches`` deletes the chosen ones;
- ``github_card/settings`` / ``github_card/update_settings``: the settings (options of the entry), among them
  ``hide_toolbar`` (the panel's top bar hidden for nobody, everyone or non-administrators, the tabs kept), also given
  in the panel's registration.
"""

from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send

from .account import access_token
from .board_data import async_board_data
from .board_views import VIEW_ID, VIEW_NAME, VIEW_SCHEMA, async_board_views
from .branches import MAX_DELETE, async_branches, async_delete
from .const import (
    CONF_BRANCH_AGE_DAYS,
    CONF_FILTER,
    CONF_ISSUE_BOARD_PREFIX,
    CONF_ISSUE_BOARD_COLUMNS,
    CONF_HIDE_TOOLBAR,
    CONF_IGNORE_ARCHIVED,
    CONF_NOTIFY_ISSUES,
    CONF_NOTIFY_PULLS,
    CONF_NOTIFY_RELEASES,
    CONF_OWNED_HIDE_ARCHIVED,
    CONF_OWNED_NOTIFY_ISSUES,
    CONF_OWNED_NOTIFY_PULLS,
    CONF_OWNED_NOTIFY_RELEASES,
    CONF_OWNED_REFRESH_MINUTES,
    CONF_REFRESH_MINUTES,
    CONF_REPO_HOMEPAGE,
    CONF_REPO_RULESETS_FROM,
    CONF_REPO_TOPICS,
    CONF_REPO_VISIBILITY,
    CONF_SUGGEST_STARRED,
    DEFAULTS,
    DOMAIN,
    HIDE_TOOLBAR_CHOICES,
    MAX_BRANCH_AGE_DAYS,
    MAX_FILTER_LENGTH,
    MAX_REFRESH_MINUTES,
    MIN_REFRESH_MINUTES,
    PANEL_PATH,
    PANEL_URL,
    REPO_PROTECTIONS,
    SIGNAL_ITEMS_UPDATED,
    SIGNAL_OWNED_UPDATED,
    VERSION,
)
from .gh_cli import MAX_DESCRIPTION, MAX_HOMEPAGE, MAX_TOPICS, VISIBILITIES, async_create, async_status
from .issue_notifications import NOTIFY_SCHEMA
from .issue_labels import async_issue_label_catalog
from .items import async_items, async_mine, async_owned_todo, async_repo_items, current_items, current_todo
from .owned import async_owned, current_owned
from .private_metrics import async_enrich_private_metrics
from .private_repositories import async_private_items, async_private_snapshot, async_private_mine, merge_owned, merge_todo, merge_mine, global_counts, pat_token
from .repositories import async_add_repository, async_apply, async_overview, github_entry
from .settings import PROTECT, RULESETS_FROM, config_entry, hide_toolbar, settings

MAX_REPOSITORIES = 500


async def _async_register_sidebar(hass: HomeAssistant) -> None:
    # hide_toolbar here too: the panel knows it as soon as it is created, before its settings arrive (no title bar
    # shown then hidden while the page loads)
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_PATH,
        webcomponent_name="github-panel",
        sidebar_title="GitHub",
        sidebar_icon="mdi:github",
        module_url=f"{PANEL_URL}?v={VERSION}",
        require_admin=True,
        config={"version": VERSION, CONF_HIDE_TOOLBAR: settings(config_entry(hass))[CONF_HIDE_TOOLBAR]},
    )


async def async_register_panel(hass: HomeAssistant) -> None:
    """Add GitHub to the sidebar (administrators only) and the panel's commands."""
    await _async_register_sidebar(hass)
    for command in (
        _ws_repositories,
        _ws_follow,
        _ws_add_repository,
        _ws_items,
        _ws_subscribe_items,
        _ws_subscribe_totals,
        _ws_mine,
        _ws_owned,
        _ws_subscribe_owned,
        _ws_owned_todo,
        _ws_dashboard_issues,
        _ws_repo_items,
        _ws_branches,
        _ws_delete_branches,
        _ws_gh_status,
        _ws_create_repo,
        _ws_settings,
        _ws_update_settings,
        _ws_workflow_action,
        _ws_board_views,
    ):
        websocket_api.async_register_command(hass, command)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/repositories"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_repositories(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    overview = await async_overview(hass, settings(config_entry(hass)))
    connection.send_result(msg["id"], overview.as_dict())


# owner/repo, or empty: the template repository whose rulesets a new repository gets
_NAMES = vol.All(
    [vol.All(str, vol.Length(min=3, max=200), vol.Match(r"^[^/\s]+/[^/\s]+$"))], vol.Length(max=MAX_REPOSITORIES)
)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/follow",
        vol.Optional("add", default=list): _NAMES,
        vol.Optional("remove", default=list): _NAMES,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_follow(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    try:
        result = await async_apply(hass, add=msg["add"], remove=msg["remove"])
    except ValueError as err:
        connection.send_result(msg["id"], {"ok": False, "error": str(err)})
        return
    _refresh_items_soon(hass)
    connection.send_result(msg["id"], {"ok": True, **result})


def _refresh_items_soon(hass: HomeAssistant) -> None:
    """The followed repositories changed: fetch their issues and pull requests now, out of the poller's cycle."""
    if poller := hass.data.get(DOMAIN, {}).get("poller"):
        poller.async_refresh_soon()


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/add_repository", vol.Required("repo"): vol.All(str, vol.Length(min=3, max=300))}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_add_repository(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Follow a repository of another account, given by its name or address (checked on GitHub first)."""
    try:
        result = await async_add_repository(hass, msg["repo"])
    except ValueError as err:
        result = {"ok": False, "error": str(err)}
    if result.get("added"):
        _refresh_items_soon(hass)
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/items", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_items(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The open issues and pull requests. ``refresh`` queries GitHub now (the panel's Refresh button); otherwise
    the cache the background poller fills is returned, without any GitHub query."""
    if msg["refresh"]:
        items = await async_items(hass, refresh=True)
        async_dispatcher_send(hass, SIGNAL_ITEMS_UPDATED)
    else:
        items = current_items(hass)
    connection.send_result(msg["id"], items.as_dict())


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe_items"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_subscribe_items(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Push the cached issues and pull requests to the panel: the current snapshot now, then after each poll."""

    @callback
    def _forward() -> None:
        connection.send_message(websocket_api.event_message(msg["id"], current_items(hass).as_dict()))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_ITEMS_UPDATED, _forward)
    connection.send_result(msg["id"])
    _forward()


def totals(items: Any, todo: Any = None) -> dict[str, Any]:
    """The open issue and pull request counts of the sidebar badge, from the caches: the followed repositories of
    other accounts, plus all of your own repositories (To handle of My repositories, followed or not)."""
    owner, own = next(iter((todo.totals or {}).items()), (None, None)) if todo and not todo.error else (None, None)
    counts = [
        t for repo, t in (items.totals or {}).items() if not owner or repo.split("/")[0].casefold() != owner.casefold()
    ]
    if own:
        counts.append(own)
    return {
        "issues": sum(t.get("issues", 0) for t in counts),
        "pulls": sum(t.get("pulls", 0) for t in counts),
        "pending": items.fetched_at is None and items.error is None and not own,
        "error": items.error,
    }


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe_totals"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_subscribe_totals(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Push the two counts of the sidebar badge (loaded on every page): now, then after each poll — not the lists,
    which weigh hundreds of kilobytes with many followed repositories."""

    @callback
    def _forward() -> None:
        connection.send_message(websocket_api.event_message(msg["id"], totals(current_items(hass), current_todo(hass))))

    off_items = async_dispatcher_connect(hass, SIGNAL_ITEMS_UPDATED, _forward)
    off_owned = async_dispatcher_connect(hass, SIGNAL_OWNED_UPDATED, _forward)

    @callback
    def _unsubscribe() -> None:
        off_items()
        off_owned()

    connection.subscriptions[msg["id"]] = _unsubscribe
    connection.send_result(msg["id"])
    _forward()


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/mine", vol.Optional("refresh", default=False): bool})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_mine(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The open pull requests of the token's user, across every repository. Cached 5 minutes by the integration;
    ``refresh`` (the panel's Refresh button) asks GitHub again."""
    mine = await async_mine(hass, refresh=msg["refresh"])
    token = pat_token(hass)
    if token:
        private = await async_private_mine(hass, token)
        connection.send_result(msg["id"], merge_mine(mine, private))
    else:
        connection.send_result(msg["id"], mine.as_dict())


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/owned", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_owned(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Every repository of the token's user with its counters and latest activity (the My repositories tab)."""
    public = await async_owned(hass, refresh=msg["refresh"])
    token = pat_token(hass)
    if token:
        private = await async_private_snapshot(hass, token, refresh=True) if msg["refresh"] else await async_private_snapshot(hass, token)
        if not (public.login and private.login and public.login.casefold() != private.login.casefold()):
            private = await async_enrich_private_metrics(hass, token, private, msg["refresh"])
        connection.send_result(msg["id"], merge_owned(public, private))
    else:
        connection.send_result(msg["id"], {**public.as_dict(), "global_counts": global_counts(public.repositories, bool(public.error))})


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/owned_todo", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_owned_todo(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """To handle in My repositories: the latest open issues and pull requests of all your repositories."""
    public = await async_owned_todo(hass, refresh=msg["refresh"])
    token = pat_token(hass)
    if token:
        private = await async_private_snapshot(hass, token, refresh=True) if msg["refresh"] else await async_private_snapshot(hass, token)
        connection.send_result(msg["id"], merge_todo(public, private))
    else:
        connection.send_result(msg["id"], public.as_dict())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/dashboard_issues",
        vol.Optional("repository", default=""): vol.All(str, vol.Length(max=200)),
        vol.Optional("refresh", default=False): bool,
        vol.Optional("include_catalog", default=False): bool,
        vol.Optional("board_state"): vol.In(("OPEN", "CLOSED", "ALL")),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_dashboard_issues(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Return only open issues for an administrator's dashboard, never a credential."""
    repo = msg["repository"].strip()
    if "board_state" in msg:
        connection.send_result(msg["id"], await async_board_data(hass, msg["board_state"], repo, msg["refresh"]))
        return
    token = pat_token(hass)
    oauth = access_token(hass, github_entry(hass))
    if repo:
        # PAT results never enter the existing OAuth cache. Public repositories still work through OAuth.
        private = await async_private_items(hass, repo) if token else None
        if private is not None and not private.error:
            answer = private
        else:
            answer = await async_repo_items(hass, repo, refresh=msg["refresh"])
            if answer.error and private is not None and private.error != "not_found":
                answer = private
        if token != pat_token(hass):
            connection.send_result(msg["id"], {"issues": [], "error": "account_changed"})
            return
        issues = answer.issues
        total = sum(count.get("issues", 0) for count in answer.totals.values())
        result = {
            "issues": issues,
            "total": max(total, len(issues)),
            "error": answer.error,
            "fetched_at": answer.fetched_at,
        }
    else:
        public = await async_owned_todo(hass, refresh=msg["refresh"])
        if token:
            private = await async_private_snapshot(hass, token, refresh=True) if msg["refresh"] else await async_private_snapshot(hass, token)
            merged = merge_todo(public, private)
        else:
            merged = public.as_dict()
        if token != pat_token(hass):
            connection.send_result(msg["id"], {"issues": [], "error": "account_changed"})
            return
        issues = merged.get("issues", [])
        result = {
            "issues": issues,
            "total": max(len(issues), sum(count.get("issues", 0) for count in merged.get("totals", {}).values())),
            "error": merged.get("error"),
            "warning": merged.get("pat_error") or merged.get("oauth_error"),
            "truncated": merged.get("pat_truncated", 0),
            "fetched_at": merged.get("fetched_at"),
        }
    if msg["include_catalog"] and not result.get("error"):
        repositories = [row.get("repo") for row in result["issues"] if isinstance(row, dict)]
        if repo:
            repositories.append(repo)
        catalog, limited = await async_issue_label_catalog(hass, repositories, oauth, token)
        result["label_catalog"] = catalog
        result["catalog_limited"] = limited
    if token != pat_token(hass) or oauth != access_token(hass, github_entry(hass)):
        connection.send_result(msg["id"], {"issues": [], "error": "account_changed"})
        return
    # The card only needs these fields. In particular no PR data or configuration entry is sent.
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe_owned"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_subscribe_owned(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Push My repositories to the panel after each background fetch (nothing is fetched here)."""

    @callback
    def _forward() -> None:
        if (owned := current_owned(hass)) is not None:
            connection.send_message(
                websocket_api.event_message(
                    msg["id"], {**owned.as_dict(), **({"pat_enabled": True} if pat_token(hass) else {})}
                )
            )

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_OWNED_UPDATED, _forward)
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/repo_items",
        vol.Required("repo"): vol.All(str, vol.Length(min=3, max=200)),
        vol.Optional("refresh", default=False): bool,
        vol.Optional("pat", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_repo_items(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The open issues and pull requests of one repository (unfolded in My repositories)."""
    if msg["pat"]:
        items = await async_private_items(hass, msg["repo"])
    else:
        items = await async_repo_items(hass, msg["repo"], refresh=msg["refresh"])
    connection.send_result(msg["id"], items.as_dict())


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/branches", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_branches(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """The branches of the token user's repositories (the panel keeps those older than the age of Settings)."""
    connection.send_result(msg["id"], (await async_branches(hass, refresh=msg["refresh"])).as_dict())


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/delete_branches",
        vol.Required("branches"): vol.All(
            [
                vol.Schema(
                    {
                        vol.Required("repo"): vol.All(str, vol.Length(min=3, max=200)),
                        vol.Required("branch"): vol.All(str, vol.Length(min=1, max=250)),
                    }
                )
            ],
            vol.Length(min=1, max=MAX_DELETE),
        ),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_delete_branches(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Delete the chosen branches: ``{"ok": True, "results": [{"repo", "branch", "ok", "error"?}]}``."""
    connection.send_result(msg["id"], await async_delete(hass, msg["branches"]))


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/gh_status", vol.Optional("refresh", default=False): bool}
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_gh_status(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Whether gh is installed and signed in: the panel shows its Create tab only then."""
    connection.send_result(msg["id"], await async_status(hass, refresh=msg["refresh"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/create_repo",
        vol.Required("name"): vol.All(str, vol.Length(min=1, max=100)),
        vol.Optional("owner", default=""): vol.All(str, vol.Length(max=39)),
        vol.Optional("description", default=""): vol.All(str, vol.Length(max=MAX_DESCRIPTION)),
        vol.Optional("homepage", default=""): vol.All(str, vol.Length(max=MAX_HOMEPAGE)),
        vol.Optional("topics", default=list): vol.All([vol.All(str, vol.Length(max=50))], vol.Length(max=MAX_TOPICS)),
        vol.Optional("visibility", default="public"): vol.In(VISIBILITIES),
        # The protections of this repository; missing ones: the defaults of Settings
        vol.Optional("protect", default=dict): PROTECT,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_create_repo(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    """Create a repository with gh, then protect it: ``{"ok": True, "full_name", "url", "steps"}`` or
    ``{"ok": False, "error"}``."""
    current = settings(config_entry(hass))
    protect = {key: current[key] for key in (*REPO_PROTECTIONS, CONF_REPO_RULESETS_FROM)} | msg["protect"]
    result = await async_create(
        hass,
        name=msg["name"],
        owner=msg["owner"],
        description=msg["description"],
        homepage=msg["homepage"],
        topics=msg["topics"],
        visibility=msg["visibility"],
        protect=protect,
    )
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/settings"})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_settings(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    poller = hass.data.get(DOMAIN, {}).get("workflow_poller")
    connection.send_result(msg["id"], {"settings": settings(config_entry(hass)), "workflow_status": poller.last_result if poller else "disabled", "workflow_diagnostics": poller.diagnostics() if poller else {}})


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/update_settings",
        **NOTIFY_SCHEMA,
        vol.Optional("issue_board_mode"): vol.In(("board", "table", "list")),
        vol.Optional("issue_board_state"): vol.In(("ALL", "OPEN", "CLOSED")),
        vol.Optional("issue_board_sort"): vol.In(("updated", "created", "priority", "title")),
        vol.Optional("issue_board_order"): vol.All(str, vol.Length(max=500), vol.Match(r"^[^\x00-\x1f\x7f]*$")),
        vol.Optional("issue_board_hide_empty"): bool,
        vol.Optional("issue_board_show_labels"): bool,
        vol.Optional("issue_board_density"): vol.In(("compact", "comfortable", "wide")),
        vol.Optional("issue_board_refresh"): vol.In((0, 5, 10, 15)),
        vol.Optional(CONF_ISSUE_BOARD_PREFIX): vol.All(str, vol.Match(r"^[a-z0-9][a-z0-9_.-]{0,39}$")),
        vol.Optional(CONF_ISSUE_BOARD_COLUMNS): vol.All(str, vol.Length(max=500), vol.Match(r"^[a-z0-9_,:.-]+$")),
        vol.Optional(CONF_FILTER): vol.All(str, vol.Length(max=MAX_FILTER_LENGTH)),
        vol.Optional(CONF_SUGGEST_STARRED): bool,
        vol.Optional(CONF_IGNORE_ARCHIVED): bool,
        vol.Optional(CONF_NOTIFY_ISSUES): bool,
        vol.Optional(CONF_NOTIFY_PULLS): bool,
        vol.Optional(CONF_NOTIFY_RELEASES): bool,
        vol.Optional(CONF_HIDE_TOOLBAR): vol.All(vol.Any(bool, vol.In(HIDE_TOOLBAR_CHOICES)), hide_toolbar),
        vol.Optional(CONF_REFRESH_MINUTES): vol.All(
            vol.Coerce(int), vol.Range(min=MIN_REFRESH_MINUTES, max=MAX_REFRESH_MINUTES)
        ),
        vol.Optional(CONF_OWNED_REFRESH_MINUTES): vol.All(vol.Coerce(int), vol.Range(min=0, max=MAX_REFRESH_MINUTES)),
        vol.Optional(CONF_OWNED_HIDE_ARCHIVED): bool,
        vol.Optional(CONF_OWNED_NOTIFY_ISSUES): bool,
        vol.Optional(CONF_OWNED_NOTIFY_PULLS): bool,
        vol.Optional(CONF_OWNED_NOTIFY_RELEASES): bool,
        vol.Optional(CONF_BRANCH_AGE_DAYS): vol.All(vol.Coerce(int), vol.Range(min=0, max=MAX_BRANCH_AGE_DAYS)),
        # Defaults of the New repository tab
        vol.Optional(CONF_REPO_VISIBILITY): vol.In(VISIBILITIES),
        vol.Optional(CONF_REPO_HOMEPAGE): vol.All(str, vol.Length(max=MAX_HOMEPAGE)),
        vol.Optional(CONF_REPO_TOPICS): vol.All(str, vol.Length(max=MAX_FILTER_LENGTH)),
        vol.Optional(CONF_REPO_RULESETS_FROM): RULESETS_FROM,
        **{vol.Optional(key): bool for key in REPO_PROTECTIONS},
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_update_settings(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    if (entry := config_entry(hass)) is None:
        connection.send_result(msg["id"], {"ok": False, "error": "not_found"})
        return
    current = settings(entry)
    updated = {key: msg.get(key, current[key]) for key in DEFAULTS}
    updated[CONF_FILTER] = ", ".join(p.strip() for p in updated[CONF_FILTER].split(",") if p.strip())
    # A key an older version saved (include_starred…) is dropped too
    if updated != current or set(entry.options) - set(DEFAULTS):
        hass.config_entries.async_update_entry(entry, options=updated)
        if updated[CONF_HIDE_TOOLBAR] != current[CONF_HIDE_TOOLBAR]:
            # The title bar choice is in the panel's registration: registered again with it
            frontend.async_remove_panel(hass, PANEL_PATH)
            await _async_register_sidebar(hass)
    poller = hass.data.get(DOMAIN, {}).get("workflow_poller")
    connection.send_result(msg["id"], {"ok": True, "settings": updated, "workflow_status": poller.last_result if poller else "disabled", "workflow_diagnostics": poller.diagnostics() if poller else {}})


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/workflow_action",
    vol.Required("action"): vol.In(("scan", "test")),
})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_workflow_action(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    poller = hass.data.get(DOMAIN, {}).get("workflow_poller")
    if not poller:
        connection.send_result(msg["id"], {"result": "disabled", "workflow_diagnostics": {}})
        return
    result = await poller.async_action(msg["action"])
    connection.send_result(msg["id"], {"result": result, "workflow_status": poller.last_result,
                                      "workflow_diagnostics": poller.diagnostics()})


@websocket_api.websocket_command({
    vol.Required("type"): f"{DOMAIN}/board_views",
    vol.Required("action"): vol.In(("list", "create", "update", "rename", "delete")),
    vol.Optional("revision"): vol.All(int, vol.Range(min=0)),
    vol.Optional("view_id"): VIEW_ID,
    vol.Optional("name"): VIEW_NAME,
    vol.Optional("view"): VIEW_SCHEMA,
})
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_board_views(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict) -> None:
    if config_entry(hass) is None:
        connection.send_result(msg["id"], {"ok": False, "error": "not_found"})
        return
    try:
        # msg["id"] is reserved for the WebSocket request, not the saved view.
        payload = {**msg, "id": msg.get("view_id")}
        result = await async_board_views(hass, connection.user.id, payload)
    except Exception:
        result = {"ok": False, "error": "storage_failed"}
    connection.send_result(msg["id"], result)

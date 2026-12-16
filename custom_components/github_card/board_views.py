"""Per-administrator saved Issues Board views, never issue payloads or credentials."""
from __future__ import annotations

import asyncio
import copy
import re
import uuid

import voluptuous as vol
from homeassistant.helpers.storage import Store

from .const import DOMAIN

VIEWS_STORAGE_KEY = f"{DOMAIN}.board_views"
_RUNTIME_KEY = f"{VIEWS_STORAGE_KEY}_runtime"
MAX_VIEWS = 12
MAX_USERS = 50


def _text(maximum, minimum=0):
    def validate(value):
        if not isinstance(value, str) or re.search(r"[\x00-\x1f\x7f]", value):
            raise vol.Invalid("invalid text")
        value = value.strip()
        if not minimum <= len(value) <= maximum:
            raise vol.Invalid("invalid length")
        return value
    return validate


VIEW_NAME = _text(60, 1)
VIEW_ID = vol.All(str, vol.Match(r"^[0-9a-f]{32}$"))
REPOSITORY = vol.All(_text(200), vol.Match(r"^(?:[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?$"))
PREFIX = vol.All(str, vol.Match(r"^[a-z0-9][a-z0-9_.-]{0,39}$"))
COLUMNS = vol.All(str, vol.Length(min=1, max=500), vol.Match(r"^[a-z0-9_,:.-]+$"))

VIEW_SCHEMA = vol.Schema({
    vol.Required("name"): VIEW_NAME,
    vol.Required("repository"): REPOSITORY,
    vol.Required("prefix"): PREFIX,
    vol.Required("columns"): COLUMNS,
    vol.Required("filters"): {
        vol.Optional("status", default=""): _text(100),
        vol.Optional("priority", default=""): _text(100),
        vol.Optional("area", default=""): _text(100),
        vol.Optional("label", default=""): _text(100),
    },
    vol.Required("preferences"): {
        vol.Required("issue_board_mode"): vol.In(("board", "table", "list")),
        vol.Required("issue_board_state"): vol.In(("ALL", "OPEN", "CLOSED")),
        vol.Required("issue_board_sort"): vol.In(("updated", "created", "priority", "title")),
        vol.Required("issue_board_order"): _text(500),
        vol.Required("issue_board_hide_empty"): bool,
        vol.Required("issue_board_show_labels"): bool,
        vol.Required("issue_board_density"): vol.In(("compact", "comfortable", "wide")),
        vol.Required("issue_board_refresh"): vol.In((0, 5, 10, 15)),
    },
})
_RECORD_SCHEMA = vol.Schema({
    vol.Required("id"): VIEW_ID,
    vol.Required("view"): VIEW_SCHEMA,
})
_USER_SCHEMA = vol.Schema({
    vol.Required("revision"): vol.All(int, vol.Range(min=0)),
    vol.Required("views"): vol.All([_RECORD_SCHEMA], vol.Length(max=MAX_VIEWS)),
})


def _runtime(hass):
    if _RUNTIME_KEY not in hass.data:
        hass.data[_RUNTIME_KEY] = (asyncio.Lock(), Store(hass, 1, VIEWS_STORAGE_KEY, private=True))
    return hass.data[_RUNTIME_KEY]


def _answer(record, **extra):
    return {"ok": True, **copy.deepcopy(record), **extra}


async def async_board_views(hass, user_id, message):
    """The caller supplies the authenticated HA user ID, never a client-selected owner.

    Serialized writes and per-user revisions prevent stale browser tabs overwriting
    one another. Only explicit, validated view settings are stored.
    """
    lock, store = _runtime(hass)
    async with lock:
        raw = await store.async_load()
        users = {} if raw is None else raw.get("users") if isinstance(raw, dict) else None
        if not isinstance(users, dict) or len(users) > MAX_USERS:
            return {"ok": False, "error": "storage_invalid"}
        try:
            record = _USER_SCHEMA(users.get(user_id, {"revision": 0, "views": []}))
        except vol.Invalid:
            return {"ok": False, "error": "storage_invalid"}
        if message["action"] == "list":
            return _answer(record)
        if message.get("revision") != record["revision"]:
            return _answer(record, ok=False, error="conflict")
        views = record["views"]
        action = message["action"]
        index = next((i for i, item in enumerate(views) if item["id"] == message.get("id")), None)
        if action != "create" and index is None:
            return _answer(record, ok=False, error="not_found")
        selected = message.get("id")
        if action in ("create", "update", "rename"):
            try:
                view = (VIEW_SCHEMA(message["view"]) if action != "rename"
                        else VIEW_SCHEMA({**views[index]["view"], "name": VIEW_NAME(message["name"])}))
            except (KeyError, vol.Invalid):
                return {"ok": False, "error": "invalid_view"}
            if any(item["view"]["name"].casefold() == view["name"].casefold()
                   for i, item in enumerate(views) if action == "create" or i != index):
                return _answer(record, ok=False, error="duplicate_name")
            if action == "create":
                if len(views) >= MAX_VIEWS or (user_id not in users and len(users) >= MAX_USERS):
                    return _answer(record, ok=False, error="limit")
                selected = uuid.uuid4().hex
                views.append({"id": selected, "view": view})
            else:
                views[index] = {"id": selected, "view": view}
        elif action == "delete":
            views.pop(index)
            selected = None
        else:
            return {"ok": False, "error": "invalid_action"}
        record["revision"] += 1
        await store.async_save({"users": {**users, user_id: record}})
        return _answer(record, selected=selected)


async def async_remove_board_views(hass):
    """Remove saved profiles when the integration is removed, not on reload."""
    lock, store = _runtime(hass)
    async with lock:
        await store.async_remove()
    hass.data.pop(_RUNTIME_KEY, None)

"""Private metrics use the existing PAT, bounded reads, and no persistent store."""
from unittest.mock import AsyncMock, patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.github_card.const import DOMAIN
from custom_components.github_card.items import Items
from custom_components.github_card.pat_auth import PAT_KEY
from custom_components.github_card.private_metrics import CACHE, _repo_metrics, async_enrich_private_metrics
from custom_components.github_card.private_repositories import PrivateOwned

SECRET = "not-a-real-test-token"
NAME = "owner/private"


def response(**values):
    return {"viewer": {"login": "owner"}, "repository": {
        "nameWithOwner": NAME, "isPrivate": True, **values}}


def page(nodes, total, more=False, cursor=None):
    return {"nodes": nodes, "totalCount": total, "pageInfo": {"hasNextPage": more, "endCursor": cursor}}


def release(ident, *assets):
    return {"id": ident, "releaseAssets": page([{"name": name, "downloadCount": count}
        for name, count in assets], len(assets))}


async def test_discussion_and_release_counts_with_pagination():
    read = AsyncMock(side_effect=[
        (response(discussions={"totalCount": 0}), None),
        (response(hacs={"text": '{"filename":"main.zip"}'}, releases=page(
            [release("1", ("translations.zip", 100), ("main.zip", 7))], 2, True, "next")), None),
        (response(releases=page([release("2", ("main.zip", 5))], 2)), None),
    ])
    assert await _repo_metrics(read, NAME, "owner") == {"discussions_count": 0, "downloads_total": 12}
    assert read.call_args.args[1]["after"] == "next"


async def test_denied_discussions_do_not_prevent_release_count():
    read = AsyncMock(side_effect=[
        (response(discussions=None), "partial_access"),
        (response(releases=page([], 0)), None),
    ])
    assert await _repo_metrics(read, NAME, "owner") == {"downloads_total": 0}


async def test_incomplete_assets_and_wrong_repository_are_unknown():
    item = release("1", ("main.zip", 8))
    item["releaseAssets"]["pageInfo"]["hasNextPage"] = True
    read = AsyncMock(side_effect=[
        (response(discussions={"totalCount": 2}), None),
        (response(releases=page([item], 1)), None),
    ])
    assert await _repo_metrics(read, NAME, "owner") == {"discussions_count": 2}
    wrong = response(discussions={"totalCount": 50}, releases=page([], 0))
    wrong["repository"]["isPrivate"] = False
    read = AsyncMock(return_value=(wrong, None))
    assert await _repo_metrics(read, NAME, "owner") == {}


async def test_private_metrics_cache_and_token_rotation(hass):
    entry = MockConfigEntry(domain=DOMAIN, title="GitHub Card", data={PAT_KEY: SECRET})
    entry.add_to_hass(hass)
    snapshot = PrivateOwned([{"name": NAME, "private": True, "stats": {}}], "owner", items=Items())
    with patch("custom_components.github_card.private_metrics._repo_metrics", AsyncMock(return_value={"discussions_count": 4})) as fetch:
        first = await async_enrich_private_metrics(hass, SECRET, snapshot)
        assert first.repositories[0]["stats"]["discussions_count"] == 4
        assert snapshot.repositories[0]["stats"] == {}
        first.repositories[0]["stats"].clear()
        second = await async_enrich_private_metrics(hass, SECRET, snapshot)
        assert second.repositories[0]["stats"]["discussions_count"] == 4 and fetch.await_count == 1
        await async_enrich_private_metrics(hass, SECRET, snapshot, refresh=True)
        assert fetch.await_count == 2
        hass.config_entries.async_update_entry(entry, data={})
        assert (await async_enrich_private_metrics(hass, SECRET, snapshot)).error == "account_changed"
        assert CACHE not in hass.data[DOMAIN]

"""All the token user's repositories: the GraphQL pages parsed into the counters of the GitHub sensors, the cache."""

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker, AiohttpClientMockResponse

from custom_components.github_card import owned
from custom_components.github_card.branches import GRAPHQL_URL


def _node(name, **extra):
    node = {
        "nameWithOwner": f"juju35/{name}",
        "url": f"https://github.com/juju35/{name}",
        "description": None,
        "isPrivate": False,
        "isFork": False,
        "isArchived": False,
        "pushedAt": "2026-12-01T00:00:00Z",
        "stargazerCount": 12,
        "forkCount": 3,
        "watchers": {"totalCount": 4},
        "issues": {"totalCount": 2},
        "pullRequests": {"totalCount": 1},
        "merged": {"totalCount": 40},
        "discussions": {"totalCount": 0},
        "latestRelease": None,
        "refs": {"nodes": []},
        "defaultBranchRef": None,
        "lastPull": {"nodes": []},
        "lastIssue": {"nodes": []},
        "lastDiscussion": {"nodes": []},
    }
    node.update(extra)
    return node


def _page(nodes, has_next=False, cursor=None):
    return {
        "data": {
            "viewer": {
                "login": "juju35",
                "repositories": {"pageInfo": {"hasNextPage": has_next, "endCursor": cursor}, "nodes": nodes},
            }
        }
    }


@pytest.fixture
def github(hass):
    gh = MockConfigEntry(domain="github", data={"access_token": "x"})
    gh.add_to_hass(hass)
    return gh


def test_repository_counters_and_latest_activity():
    repo = owned.repository(
        _node(
            "ha-a",
            isPrivate=True,
            latestRelease={
                "name": "",
                "tagName": "v1.2.0",
                "url": "https://github.com/juju35/ha-a/releases/tag/v1.2.0",
                "releaseAssets": {"nodes": [{"downloadCount": 5}, {"downloadCount": 7}, None]},
            },
            refs={"nodes": [{"name": "v1.2.0"}]},
            defaultBranchRef={"target": {"oid": "abc123", "messageHeadline": "fix: x", "url": "https://u"}},
            lastIssue={"nodes": [{"title": "Bug", "number": 9, "url": "https://i"}]},
        )
    )
    assert repo["private"] is True and repo["archived"] is False
    assert repo["stats"] == {
        "closed_issues_count": None,
        "stargazers_count": 12,
        "forks_count": 3,
        "subscribers_count": 4,
        "issues_count": 2,
        "pulls_count": 1,
        "merged_pulls_count": 40,
        "discussions_count": 0,
        "latest_release_downloads": 12,
        "downloads_total": None,
    }
    assert repo["latest"]["latest_release"] == {
        "state": "v1.2.0",
        "tag": "v1.2.0",
        "url": "https://github.com/juju35/ha-a/releases/tag/v1.2.0",
    }
    assert repo["latest"]["latest_tag"]["state"] == "v1.2.0"
    assert repo["latest"]["latest_commit"] == {"state": "fix: x", "sha": "abc123", "url": "https://u"}
    assert repo["latest"]["latest_issue"] == {"state": "Bug", "number": 9, "url": "https://i"}
    # Nothing known: no entry, and no downloads without a release
    assert "latest_pull_request" not in repo["latest"]
    assert owned.repository(_node("ha-b"))["stats"]["latest_release_downloads"] is None


def _releases(*assets, cursor=None):
    """A page of releases, each given by its assets: {name: downloads}."""
    return {
        "pageInfo": {"hasNextPage": cursor is not None, "endCursor": cursor},
        "nodes": [
            {"releaseAssets": {"nodes": [{"name": n, "downloadCount": c} for n, c in files.items()]}}
            for files in assets
        ],
    }


def test_downloads_total_counted_after_the_list():
    latest = {"name": "v2", "tagName": "v2", "url": "u", "releaseAssets": {"nodes": [{"downloadCount": 3}]}}
    repo = owned.repository(_node("ha-a", latestRelease=latest))
    assert repo["stats"]["latest_release_downloads"] == 3
    assert repo["stats"]["downloads_total"] is None and repo["_count_releases"] is True
    assert owned._marketplace_file({"hacs": {"text": '{"name": "A", "filename": "a-card.js"}'}}) == "a-card.js"
    assert owned._marketplace_file({"hacs": {"text": "{"}}) == ""
    assert owned._marketplace_file({"hacs": None}) == ""
    # No release: nothing to count
    assert "_count_releases" not in owned.repository(_node("ha-b"))


async def test_downloads_total_every_release_of_every_repository(hass, github, aioclient_mock: AiohttpClientMocker):
    latest = {"name": "v9", "tagName": "v9", "url": "u", "releaseAssets": {"nodes": [{"downloadCount": 1}]}}
    answers = iter(
        [
            _page(
                [
                    _node("ha-a", latestRelease=latest),
                    _node("ha-b"),
                ]
            ),
            # ha-a: two pages of releases; only the file the Marketplace installs counts (not the language files),
            # the first asset of an older release without it
            {
                "data": {
                    "repository": {
                        "hacs": {"text": '{"filename": "a-card.js"}'},
                        "releases": _releases(
                            {"a-card.i18n.fr.js": 20, "a-card.js": 21, "a-card.i18n.de.js": 20},
                            {"old-card.js": 9, "old-card.i18n.fr.js": 9},
                            cursor="c1",
                        ),
                    }
                }
            },
            {"data": {"repository": {"releases": _releases({"a-card.js": 70})}}},
        ]
    )

    async def answer(method, url, data):
        return AiohttpClientMockResponse(method, url, json=next(answers))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    result = await owned.async_owned(hass)
    a, b = result.repositories
    assert a["stats"]["downloads_total"] == 100 and "_count_releases" not in a
    assert b["stats"]["downloads_total"] is None
    assert aioclient_mock.call_count == 3
    # From the cache: nothing counted again
    assert (await owned.async_owned(hass)).repositories[0]["stats"]["downloads_total"] == 100
    assert aioclient_mock.call_count == 3


async def test_downloads_total_never_goes_down(hass, github, aioclient_mock: AiohttpClientMocker, monkeypatch):
    monkeypatch.setattr(owned, "COUNT_RETRY_SECONDS", 0)
    latest = {"name": "v1", "tagName": "v1", "url": "u", "releaseAssets": {"nodes": []}}
    answers = iter(
        [
            _page([_node("ha-a", latestRelease=latest)]),
            {"data": {"repository": {"releases": _releases({"a.js": 50})}}},
            # Next fetch: a release deleted (lower), then a count that fails
            _page([_node("ha-a", latestRelease=latest)]),
            {"data": {"repository": {"releases": _releases({"a.js": 20})}}},
            _page([_node("ha-a", latestRelease=latest)]),
            *[{"errors": [{"message": "timeout"}]}] * 3,
            _page([_node("ha-a", latestRelease=latest)]),
            {"data": {"repository": {"releases": _releases({"a.js": 60})}}},
        ]
    )

    async def answer(method, url, data):
        return AiohttpClientMockResponse(method, url, json=next(answers))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    totals = [
        (await owned.async_owned(hass, refresh=True)).repositories[0]["stats"]["downloads_total"] for _ in range(4)
    ]
    assert totals == [50, 50, 50, 60]
    # The highest, saved for the next restarts
    await hass.async_block_till_done()
    _store, seen = await owned._downloads_store(hass)
    assert seen == {"juju35/ha-a": 60}


async def test_downloads_count_asked_again(hass, github, aioclient_mock: AiohttpClientMocker, monkeypatch):
    monkeypatch.setattr(owned, "COUNT_RETRY_SECONDS", 0)
    latest = {"name": "v1", "tagName": "v1", "url": "u", "releaseAssets": {"nodes": []}}
    answers = iter(
        [
            _page([_node("ha-a", latestRelease=latest)]),
            AiohttpClientMockResponse("post", GRAPHQL_URL, status=403),  # a rate limit for a moment
            {"data": {"repository": {"releases": _releases({"a.js": 7})}}},
        ]
    )

    async def answer(method, url, data):
        a = next(answers)
        return a if isinstance(a, AiohttpClientMockResponse) else AiohttpClientMockResponse(method, url, json=a)

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    assert (await owned.async_owned(hass)).repositories[0]["stats"]["downloads_total"] == 7


async def test_downloads_total_unknown_on_error(hass, github, aioclient_mock: AiohttpClientMocker, monkeypatch, caplog):
    monkeypatch.setattr(owned, "COUNT_RETRY_SECONDS", 0)
    latest = {"name": "v1", "tagName": "v1", "url": "u", "releaseAssets": {"nodes": []}}
    answers = iter([_page([_node("ha-a", latestRelease=latest)]), *[{"errors": [{"type": "RATE_LIMITED"}]}] * 3])

    async def answer(method, url, data):
        return AiohttpClientMockResponse(method, url, json=next(answers))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    assert (await owned.async_owned(hass)).repositories[0]["stats"]["downloads_total"] is None
    assert "1 of 1 repositories not counted" in caplog.text and "RATE_LIMITED ×1" in caplog.text


def test_parse_by_name_any_case():
    repos, login = owned.parse([_page([_node("Zeta"), None, _node("alpha")])["data"], _page([_node("beta")])["data"]])
    assert login == "juju35"
    assert [r["name"] for r in repos] == ["juju35/alpha", "juju35/beta", "juju35/Zeta"]


async def test_owned_paginated_then_cached(hass, github, aioclient_mock: AiohttpClientMocker):
    aioclient_mock.post(GRAPHQL_URL, json=_page([_node("ha-a")]))
    result = await owned.async_owned(hass)
    assert result.error is None and [r["name"] for r in result.repositories] == ["juju35/ha-a"]
    assert result.as_dict()["login"] == "juju35"
    await owned.async_owned(hass)
    assert aioclient_mock.call_count == 1
    await owned.async_owned(hass, refresh=True)
    assert aioclient_mock.call_count == 2


async def test_owned_errors(hass, aioclient_mock: AiohttpClientMocker):
    assert (await owned.async_owned(hass)).error == "github_not_configured"
    MockConfigEntry(domain="github", data={"access_token": "x"}).add_to_hass(hass)
    aioclient_mock.post(GRAPHQL_URL, status=403)
    assert (await owned.async_owned(hass, refresh=True)).error == "http_403"
    aioclient_mock.clear_requests()
    aioclient_mock.post(GRAPHQL_URL, status=502)
    assert (await owned.async_owned(hass, refresh=True)).error == "http_502"
    assert aioclient_mock.call_count == 2  # asked again once


async def test_owned_server_error_asked_again(hass, github, aioclient_mock: AiohttpClientMocker):
    answers = iter([AiohttpClientMockResponse("post", GRAPHQL_URL, status=502), None])

    async def answer(method, url, data):
        return next(answers) or AiohttpClientMockResponse(method, url, json=_page([_node("ha-a")]))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    result = await owned.async_owned(hass)
    assert result.error is None and [r["name"] for r in result.repositories] == ["juju35/ha-a"]


async def test_repo_items_one_repository_cached(hass, github, aioclient_mock: AiohttpClientMocker):
    from custom_components.github_card import items

    node = {
        "number": 3,
        "title": "T",
        "url": "u",
        "createdAt": None,
        "updatedAt": "2026-12-01T00:00:00Z",
        "author": {"login": "juju35"},
        "comments": {"totalCount": 0},
        "labels": {"nodes": []},
    }
    body = {
        "data": {
            "viewer": {"login": "juju35"},
            "r0": {
                "nameWithOwner": "juju35/ha-a",
                "issues": {"totalCount": 1, "nodes": [node]},
                "pullRequests": {
                    "totalCount": 1,
                    "nodes": [{**node, "number": 4, "isDraft": False, "reviewDecision": None}],
                },
            },
        }
    }
    aioclient_mock.post(GRAPHQL_URL, json=body)
    result = await items.async_repo_items(hass, "juju35/ha-a")
    # Its own pull requests are kept (the repository's full list)
    assert result.error is None and [p["number"] for p in result.pulls] == [4]
    assert result.totals == {"juju35/ha-a": {"issues": 1, "pulls": 1}}
    await items.async_repo_items(hass, "JUJU35/ha-a")
    assert aioclient_mock.call_count == 1
    await items.async_repo_items(hass, "juju35/ha-a", refresh=True)
    assert aioclient_mock.call_count == 2
    assert (await items.async_repo_items(hass, "not a repo")).error == "invalid"


async def test_repo_items_missing_repository(hass, github, aioclient_mock: AiohttpClientMocker):
    from custom_components.github_card import items

    aioclient_mock.post(
        GRAPHQL_URL,
        json={"data": {"viewer": {"login": "juju35"}, "r0": None}, "errors": [{"message": "Could not resolve"}]},
    )
    assert (await items.async_repo_items(hass, "juju35/gone")).error == "graphql: Could not resolve"


def _repo_with(name, issue=None, pull=None, tag=None):
    latest = {}
    if issue:
        latest["latest_issue"] = {
            "state": f"Issue {issue}",
            "number": issue,
            "url": f"https://github.com/juju35/{name}/issues/{issue}",
        }
    if pull:
        latest["latest_pull_request"] = {"state": f"PR {pull}", "number": pull, "url": "https://x"}
    if tag:
        latest["latest_release"] = {"state": "", "tag": tag, "url": "https://r"}
    return {"name": f"juju35/{name}", "latest": latest}


def test_news_higher_numbers_and_new_tags_only():
    before = owned.marks([_repo_with("a", issue=5, pull=3, tag="v1"), _repo_with("b", issue=2)])
    after = [
        _repo_with("a", issue=6, pull=3, tag="v2"),
        # A lower number (an issue moved away) is not new; a kind seen for the first time is not new
        _repo_with("b", issue=1, pull=9),
        # A repository not seen before says nothing
        _repo_with("c", issue=40),
    ]
    assert [(k, r) for k, r, _ in owned.news(before, after)] == [
        ("latest_issue", "juju35/a"),
        ("latest_release", "juju35/a"),
    ]


async def test_owned_poller_notifies_what_is_new(hass, github, aioclient_mock: AiohttpClientMocker):
    from unittest.mock import patch

    from custom_components.github_card import pollers as mod

    answers = [
        owned.Owned([_repo_with("a", issue=5, tag="v1")], "juju35", 1.0),
        owned.Owned([_repo_with("a", issue=6, tag="v2")], "juju35", 2.0),
        owned.Owned(error="http_403"),
        owned.Owned([_repo_with("a", issue=7, tag="v2")], "juju35", 3.0),
    ]
    options = {"owned_refresh_minutes": 30, "owned_notify_issues": True, "owned_notify_releases": False}
    poller = mod.OwnedPoller(hass, lambda: options)
    assert poller._interval() == 30
    with (
        patch.object(mod, "async_owned", side_effect=answers),
        patch.object(mod, "async_notify") as notify,
        patch.object(mod, "async_owned_todo"),
    ):
        await poller._fetch()  # the first fetch only takes note
        assert notify.call_count == 0
        await poller._fetch()
        # The issue only: the release notification is off
        assert notify.call_count == 1
        assert notify.call_args.args[1:] == (
            "latest_issue",
            "juju35/a",
            "#6 Issue 6",
            "https://github.com/juju35/a/issues/6",
        )
        await poller._fetch()  # a failed fetch keeps the previous marks
        await poller._fetch()
        assert notify.call_count == 2 and notify.call_args.args[3] == "#7 Issue 7"


def test_owned_interval_bounds():
    assert owned.owned_interval({}) == 0
    assert owned.owned_interval({"owned_refresh_minutes": "x"}) == 0
    assert owned.owned_interval({"owned_refresh_minutes": 99999}) == 1440


async def test_settings_and_subscription(hass, github, hass_ws_client):
    from homeassistant.helpers.dispatcher import async_dispatcher_send

    from custom_components.github_card.const import DOMAIN, SIGNAL_OWNED_UPDATED

    from .test_init import _setup, _ws

    entry = MockConfigEntry(domain=DOMAIN, data={}, options={})
    entry.add_to_hass(hass)
    await _setup(hass, entry)
    msg = await _ws(
        hass,
        hass_ws_client,
        {"type": f"{DOMAIN}/update_settings", "owned_refresh_minutes": 60, "owned_notify_pulls": True},
    )
    assert msg["result"]["ok"] and msg["result"]["settings"]["owned_refresh_minutes"] == 60
    await hass.async_block_till_done()
    assert hass.data[DOMAIN]["owned_poller"].minutes == 60
    bad = await _ws(hass, hass_ws_client, {"type": f"{DOMAIN}/update_settings", "owned_refresh_minutes": -1})
    assert bad["success"] is False
    # Subscribed: each background fetch pushes the cached list
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": f"{DOMAIN}/subscribe_owned"})
    assert (await client.receive_json())["success"] is True
    hass.data[DOMAIN][owned.CACHE] = owned.Owned([], "juju35", 1.0)
    async_dispatcher_send(hass, SIGNAL_OWNED_UPDATED)
    event = await client.receive_json()
    assert event["event"]["login"] == "juju35"
    await hass.config_entries.async_unload(entry.entry_id)


async def test_turned_off_before_the_first_fetch_runs(hass):
    from custom_components.github_card.pollers import OwnedPoller

    options = {"owned_refresh_minutes": 0}
    poller = OwnedPoller(hass, lambda: options)
    stop = poller.async_start()
    assert poller._soon is None and poller._unsub is None
    options["owned_refresh_minutes"] = 15
    poller.async_reschedule()
    assert poller._soon is not None and poller.minutes == 15
    options["owned_refresh_minutes"] = 0
    poller.async_reschedule()
    assert poller._soon is None and poller._unsub is None
    stop()


def test_todo_query_and_parse_leave_out_my_pull_requests():
    from custom_components.github_card import items

    query = items.build_todo_query("juju35")
    assert '"user:juju35 is:open archived:false is:issue sort:updated-desc"' in query
    node = {
        "title": "T",
        "url": "u",
        "updatedAt": "2026-12-01T00:00:00Z",
        "comments": {"totalCount": 0},
        "labels": {"nodes": []},
    }
    data = {
        "viewer": {"login": "juju35"},
        "issues": {
            "nodes": [{**node, "number": 1, "author": {"login": "octo"}, "repository": {"nameWithOwner": "juju35/a"}}]
        },
        "pulls": {
            "nodes": [
                {
                    **node,
                    "number": 2,
                    "author": {"login": "octo"},
                    "isDraft": False,
                    "reviewDecision": None,
                    "repository": {"nameWithOwner": "juju35/a"},
                },
                {
                    **node,
                    "number": 3,
                    "author": {"login": "JUJU35"},
                    "isDraft": False,
                    "reviewDecision": None,
                    "repository": {"nameWithOwner": "juju35/b"},
                },
                {},
                None,
            ]
        },
    }
    issues, pulls = items.parse_todo(data)
    assert [i["number"] for i in issues] == [1] and issues[0]["repo"] == "juju35/a"
    assert [p["number"] for p in pulls] == [2]


async def test_owned_todo_cached_and_login_from_github(hass, github, aioclient_mock: AiohttpClientMocker):
    from custom_components.github_card import items

    # No account device: the login is asked from GitHub first, then the search
    aioclient_mock.post(
        GRAPHQL_URL, json={"data": {"viewer": {"login": "juju35"}, "issues": {"nodes": []}, "pulls": {"nodes": []}}}
    )
    result = await items.async_owned_todo(hass)
    assert result.error is None and result.issues == [] and aioclient_mock.call_count == 2
    await items.async_owned_todo(hass)
    assert aioclient_mock.call_count == 2
    aioclient_mock.clear_requests()
    aioclient_mock.post(GRAPHQL_URL, status=401)
    assert (await items.async_owned_todo(hass, refresh=True)).error == "http_401"


def test_sidebar_totals_followed_others_plus_my_repositories():
    from custom_components.github_card.items import Items
    from custom_components.github_card.panel import totals

    items = Items(
        [], [], {"esphome/esphome": {"issues": 2, "pulls": 1}, "juju35/ha-parcel": {"issues": 5, "pulls": 5}}, 1.0
    )
    # Without To handle: every followed repository
    assert totals(items) == {"issues": 7, "pulls": 6, "pending": False, "error": None}
    # With To handle: your followed repositories are counted once, from it (all your repositories)
    todo = Items([], [], {"JUJU35": {"issues": 4, "pulls": 3}}, 1.0)
    assert totals(items, todo) == {"issues": 6, "pulls": 4, "pending": False, "error": None}
    # Nothing followed yet: only your repositories, not pending
    assert totals(Items(), todo)["pending"] is False and totals(Items(), todo)["issues"] == 4


async def test_todo_counts_all_open_items_under_the_login(hass, github, aioclient_mock: AiohttpClientMocker):
    from custom_components.github_card import items

    aioclient_mock.post(
        GRAPHQL_URL,
        json={
            "data": {
                "viewer": {"login": "juju35"},
                "issues": {"issueCount": 42, "nodes": []},
                "pulls": {"issueCount": 7, "nodes": []},
            }
        },
    )
    result = await items.async_owned_todo(hass)
    assert result.totals == {"juju35": {"issues": 42, "pulls": 7}}
    assert items.current_todo(hass) is result
    query = items.build_todo_query("juju35")
    assert '"user:juju35 is:open archived:false is:pr -author:juju35 sort:updated-desc"' in query


async def test_caches_forgotten_when_the_token_changes(hass):
    from custom_components.github_card.account import access_token, forget_account
    from custom_components.github_card.const import DOMAIN

    gh = MockConfigEntry(domain="github", data={"access_token": "one"})
    gh.add_to_hass(hass)
    assert access_token(hass, gh) == "one"
    hass.data[DOMAIN]["owned"] = "of account one"
    access_token(hass, gh)
    assert hass.data[DOMAIN]["owned"] == "of account one"
    # Re-authenticated with another token: what the first one fetched is gone
    hass.config_entries.async_update_entry(gh, data={"access_token": "two"})
    assert access_token(hass, gh) == "two"
    assert "owned" not in hass.data[DOMAIN]
    assert "two" not in str(hass.data[DOMAIN]) and "one" not in str(hass.data[DOMAIN].get("token_seen"))
    hass.data[DOMAIN]["items"] = "x"
    forget_account(hass)
    assert "items" not in hass.data[DOMAIN]


async def test_todo_reads_every_page_of_issues(hass, github, aioclient_mock: AiohttpClientMocker):
    from custom_components.github_card import items

    node = {"title": "T", "url": "u", "comments": {"totalCount": 0}, "labels": {"nodes": []}}

    def issue(n):
        return {**node, "number": n, "updatedAt": f"2026-12-01T00:00:{n:02d}Z", "author": {"login": "octo"},
                "repository": {"nameWithOwner": "juju35/a"}}  # fmt: skip

    first = {
        "data": {
            "viewer": {"login": "juju35"},
            "issues": {
                "issueCount": 3,
                "pageInfo": {"hasNextPage": True, "endCursor": "c1"},
                "nodes": [issue(1), issue(2)],
            },
            "pulls": {"issueCount": 0, "nodes": []},
        }
    }
    second = {"data": {"issues": {"pageInfo": {"hasNextPage": False, "endCursor": None}, "nodes": [issue(3)]}}}
    answers = iter([{"data": {"viewer": {"login": "juju35"}}}, first, second])
    queries = []

    async def answer(method, url, data):
        queries.append(data["query"])
        return AiohttpClientMockResponse(method, url, json=next(answers))

    aioclient_mock.post(GRAPHQL_URL, side_effect=answer)
    result = await items.async_owned_todo(hass)
    assert [i["number"] for i in result.issues] == [3, 2, 1]
    assert result.totals == {"juju35": {"issues": 3, "pulls": 0}}
    assert 'after: "c1"' in queries[-1] and "pulls:" not in queries[-1]


@pytest.mark.parametrize(("assets", "expected"), [({}, None), ({"card.js": 0}, 0), ({"card.js": 42}, 42)])
async def test_downloads_without_assets(monkeypatch, assets, expected):
    async def page(*args):
        return {"releases": _releases({}, assets)}, None

    monkeypatch.setattr(owned, "_releases_page", page)
    repo = {"name": "owner/card", "stats": {}}
    assert await owned._count_releases(None, "", repo) is None
    assert repo["stats"]["downloads_total"] == expected


async def test_owned_cache_stays_complete_during_refresh(hass, github, aioclient_mock, monkeypatch):
    previous = owned.Owned([{"name": "owner/a", "stats": {"downloads_total": 150}}])
    hass.data.setdefault(owned.DOMAIN, {})[owned.CACHE] = previous
    aioclient_mock.post(GRAPHQL_URL, json=_page([_node("a"), _node("b")]))

    async def count(hass, repos):
        repos[0]["stats"]["downloads_total"] = 151
        assert owned.current_owned(hass) is previous
        repos[1]["stats"]["downloads_total"] = 42

    monkeypatch.setattr(owned, "_count_all_releases", count)
    result = await owned.async_owned(hass, refresh=True)
    assert owned.current_owned(hass) is result
    assert sum(r["stats"]["downloads_total"] for r in result.repositories) == 193


def test_public_owned_parser_does_not_expose_private_repositories():
    from custom_components.github_card.owned import parse
    rows, login = parse([{"viewer": {"login": "owner", "repositories": {"nodes": [
        {"nameWithOwner": "owner/public", "isPrivate": False},
        {"nameWithOwner": "owner/private", "isPrivate": True},
        {"nameWithOwner": "owner/unknown"},
    ]}}}])
    assert login == "owner"
    assert [row["name"] for row in rows] == ["owner/public"]

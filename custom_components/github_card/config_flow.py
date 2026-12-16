"""Configure GitHub Card and optional server-side credentials."""
from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import TextSelector, TextSelectorConfig, TextSelectorType

from .const import DEFAULTS, DOMAIN
from .pat_auth import PAT_KEY, validate_pat
from .projects import PROJECT_NUMBER, PROJECT_OWNER, PROJECT_TOKEN, validate_project


class GitHubCardConfigFlow(ConfigFlow, domain=DOMAIN):
    """Add the panel and configure credentials."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title="GitHub Card", data={}, options=dict(DEFAULTS))

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Replace or explicitly remove either credential independently."""
        entry = self._get_reconfigure_entry()
        data = dict(entry.data)
        errors: dict[str, str] = {}
        if user_input is not None:
            token = user_input.get(PAT_KEY, "").strip()
            project_token = user_input.get(PROJECT_TOKEN, "").strip()
            number = user_input.get(PROJECT_NUMBER, data.get(PROJECT_NUMBER, 0))
            session = async_get_clientsession(self.hass)
            if user_input.get("remove_pat"):
                data.pop(PAT_KEY, None)
            elif token:
                try:
                    await validate_pat(session, token)
                    data[PAT_KEY] = token
                except ValueError as err:
                    errors["base"] = str(err)
            if user_input.get("remove_projects"):
                for key in (PROJECT_TOKEN, PROJECT_OWNER, PROJECT_NUMBER):
                    data.pop(key, None)
            elif project_token or number != data.get(PROJECT_NUMBER, 0):
                candidate = project_token or data.get(PROJECT_TOKEN)
                if not candidate or not number:
                    errors["base"] = "project_required"
                elif not data.get(PAT_KEY):
                    errors["base"] = "project_requires_pat"
                else:
                    try:
                        owner = await validate_pat(session, candidate)
                        pat_owner = await validate_pat(session, data[PAT_KEY])
                        if owner.casefold() != pat_owner.casefold():
                            raise ValueError("project_account_mismatch")
                        await validate_project(session, candidate, owner, number)
                        data.update({PROJECT_TOKEN: candidate, PROJECT_OWNER: owner, PROJECT_NUMBER: number})
                    except ValueError as err:
                        errors["base"] = str(err)
            if not errors:
                return self.async_update_and_abort(entry, data=data)
        return self.async_show_form(
            step_id="reconfigure",
            data_schema=vol.Schema(
                {
                    vol.Optional(PAT_KEY): TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD)),
                    vol.Optional("remove_pat", default=False): bool,
                    vol.Optional(PROJECT_TOKEN): TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD)),
                    vol.Optional(PROJECT_NUMBER, default=entry.data.get(PROJECT_NUMBER, 0)): vol.All(
                        vol.Coerce(int), vol.Range(min=0, max=2147483647)
                    ),
                    vol.Optional("remove_projects", default=False): bool,
                }
            ),
            errors=errors,
        )

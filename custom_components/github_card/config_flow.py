"""Configure GitHub Card and optional server-side credentials."""
from __future__ import annotations

from typing import Any

import voluptuous as vol
from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import TextSelector, TextSelectorConfig, TextSelectorType

from .account import forget_account
from .const import DEFAULTS, DOMAIN
from .pat_auth import PAT_KEY, validate_pat


class GitHubCardConfigFlow(ConfigFlow, domain=DOMAIN):
    """Add the panel and configure credentials."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if user_input is None:
            return self.async_show_form(step_id="user")
        return self.async_create_entry(title="GitHub Card", data={}, options=dict(DEFAULTS))

    async def async_step_reconfigure(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Replace or explicitly remove the repository credential."""
        entry = self._get_reconfigure_entry()
        data = dict(entry.data)
        errors: dict[str, str] = {}
        if user_input is not None:
            token = user_input.get(PAT_KEY, "").strip()
            session = async_get_clientsession(self.hass)
            if user_input.get("remove_pat"):
                data.pop(PAT_KEY, None)
            elif token:
                try:
                    await validate_pat(session, token)
                    data[PAT_KEY] = token
                except ValueError as err:
                    errors["base"] = str(err)
            if not errors:
                if data.get(PAT_KEY) != entry.data.get(PAT_KEY):
                    forget_account(self.hass)
                return self.async_update_and_abort(entry, data=data)
        return self.async_show_form(
            step_id="reconfigure",
            data_schema=vol.Schema(
                {
                    vol.Optional(PAT_KEY): TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD)),
                    vol.Optional("remove_pat", default=False): bool,
                }
            ),
            errors=errors,
        )

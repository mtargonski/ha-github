# Optional PAT development

This branch is not installable as a PAT-enabled release yet. The validation primitive is deliberately not connected to the runtime.

## Design gates
- Keep OAuth as default; store PAT only in backend config entry data, never panel options.
- Validate identity and selected repository access separately; a successful /user response alone is insufficient.
- Audit every API caller, follow/unfollow, notification and entity path before enabling PAT.
- Private data must remain admin-only, including subscriptions, notifications and caches. Do not expose private repository names in ordinary HA entity states.
- Cancel or discard in-flight requests on credential changes; clear caches and subscriptions.
- Fine-grained read-only token: selected repository, metadata and issues; pull requests only if needed. No CLI write permissions required.

## Installation and rollback (after tests)
Back up HA and record the working fork commit. Build frontend and verify CI before installing a test revision. Enter token directly in HA, never in chat. Test OAuth, invalid token, private issue read, non-admin denial, token removal and restart. Restore previous source revision and config backup if necessary; revoke test token on GitHub. Do not restart or install without owner approval.

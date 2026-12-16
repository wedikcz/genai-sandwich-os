# Security Model

## Controls implemented
- Parameterized SQLite statements
- JSON request parsing
- 2 MB knowledge document limit
- Local origin allowlist
- Explicit origin allowlist configurable with `ALLOWED_ORIGINS` (defaults cover local development and loopback deployment)
- Security headers
- Append-only audit events
- SQLite foreign-key enforcement

## Controls planned
RBAC/ABAC, CSRF tokens, workspace isolation, secrets encryption, rate limiting, tamper detection, policy engine, and MCP permission enforcement.

The app has no authentication and is not safe for public internet exposure. The included Docker Compose setup binds the port to loopback.

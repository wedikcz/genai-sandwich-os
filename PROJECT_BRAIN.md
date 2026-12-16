# Project Brain

## Mission
Build an open, local-first AI operating system that remains useful without cloud APIs.

## Current implementation
The baseline includes a React 19 dashboard, H3 API, SQLite persistence, FTS5 knowledge recall, model registry, workflow definitions/runs, and immutable audit events.

## Operating rules
- Real state only; no mock metrics.
- SQLite is the source of truth for the local baseline.
- Cloud integrations are optional and must be isolated behind providers.
- Destructive operations require explicit confirmation at the UI level.

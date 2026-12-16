# Product Requirements

## In scope for baseline
Mission Control, Model Manager, Knowledge Center, Workflow Center, audit log API, local SQLite storage.

## Acceptance requirements
- Mission Control shows measured or explicit-state status values.
- Models include registry metadata and unknown-state defaults.
- Knowledge documents are hashed, chunked, searchable, and deletable.
- Workflow runs expose state and audit history.
- API rejects cross-origin mutating requests outside the local allowlist.

## Not implemented
Provider runtimes, memory governance, tool execution, MCP discovery, automation scheduling, telemetry, cloud deployment, desktop/mobile clients.

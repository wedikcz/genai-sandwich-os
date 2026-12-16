# System Architecture

## Context
The user interacts through a local web UI. The API owns SQLite and domain operations. Optional external model providers are future adapters.

## Containers
- `apps/web`: React 19/TanStack UI.
- `apps/api`: H3 API and SQLite repository.
- `packages/contracts`: shared API types.
- Docker runtime serves the compiled web application and API from one same-origin Node process.

## Components
- Status service: exposes explicit runtime readiness.
- Model Registry: metadata and lifecycle state.
- Knowledge Engine: content hashing, chunking, FTS5 recall.
- Orchestrator: workflow definition and run state.
- Audit service: append-only domain events.

## Trust boundaries
- Browser-to-API boundary: JSON validation and origin allowlist.
- API-to-SQLite boundary: parameterized statements and local file permissions.
- External providers: future; no credentials or provider data in the baseline.

The local deployment binds the published container port to loopback by default. It is not safe for public internet exposure because authentication and workspace-level authorization are not implemented.

## Sequence
`UI -> H3 route -> domain repository -> SQLite -> audit record -> API response`.

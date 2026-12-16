# GENAI SANDWICH OS

Local-first AI operating system with an explicit state model and no fake runtime data.

## Implemented baseline

- Mission Control dashboard backed by `/api/status`
- SQLite-backed Model Registry
- Knowledge ingestion, chunking, SHA-256 hashing, FTS5 recall
- Workflow definitions and explicit run preparation/cancellation audit trail
- H3 API with origin validation and security response headers
- Single-container Docker Compose deployment and GitHub Actions CI

## Run locally

```bash
npm install
npm run dev
```

- Development web: http://localhost:5173
- Development API: http://127.0.0.1:3001
- Single-container deployment: http://127.0.0.1:3001

See [free deployment guide](docs/runbooks/FREE_DEPLOYMENT.md) before exposing any network service.

## What is not complete

This repository is an early, runnable foundation, not a complete AI operating system. Provider execution, real workflow execution, PDF/DOCX parsing, embeddings, authentication/RBAC, and public cloud deployments are not implemented. Workflow runs remain `PREPARING`; the app does not claim that AI work was performed. Public internet exposure is unsafe until authentication and access controls exist.

## State semantics

- `READY`: a real local component is available
- `UNKNOWN`: registered but not probed
- `DISCONNECTED`: no provider/runtime is configured
- `PREPARING`: a workflow run is recorded but not executed, or a component is initializing
- `NOT_IMPLEMENTED`: a documented capability is not available

Not implemented capabilities must never appear with fabricated success or metrics.

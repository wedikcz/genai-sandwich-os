# GENAI SANDWICH OS

Local-first AI operating system with an explicit state model and no fake runtime data.

## Implemented baseline

- Mission Control dashboard backed by `/api/status`
- SQLite-backed Model Registry
- Knowledge ingestion, chunking, SHA-256 hashing, FTS5 recall
- Workflow definitions and deterministic local execution/audit trail
- H3 API with origin validation and security response headers

## Run locally

```bash
npm install
npm run dev
```

- Web: http://127.0.0.1:5173
- API: http://127.0.0.1:3001

## State semantics

- `READY`: a real local component is available
- `UNKNOWN`: registered but not probed
- `DISCONNECTED`: no provider/runtime is configured
- `PREPARING`: a dashboard is waiting for real status
- `NOT_IMPLEMENTED`: a documented capability is not available

Not implemented capabilities must never appear with fabricated success or metrics.

# Threat Model

## Assets
Local documents, model metadata, workflow definitions, audit history, and future credentials.

## Primary threats
- Malicious browser origin: mitigated by origin allowlist.
- SQL injection: mitigated by parameterized statements.
- Oversized payload: knowledge ingestion has a 2 MB limit.
- Data tampering: SQLite permissions and future tamper detection.
- Supply chain compromise: lockfile and dependency scanning required.

## Residual risks
The baseline has no authentication, encryption-at-rest, RBAC, or remote provider isolation and is intended for a trusted local workstation.

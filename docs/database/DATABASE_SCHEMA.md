# Database Schema

SQLite WAL mode and foreign keys are enabled.

## Core tables
- `models`: model metadata and registry status.
- `knowledge_documents`: title, source, MIME type, metadata, hash, version.
- `knowledge_chunks`: ordered document chunks.
- `knowledge_fts`: standalone FTS5 title/content index.
- `workflows`: workflow name and JSON definition.
- `workflow_runs`: workflow execution state and optional budget.
- `workflow_steps`: phase and step state.
- `audit_logs`: application append-only action history. Actors are recorded as `local-unauthenticated` because user authentication is not implemented.
- `agents`: baseline agent identity records.

## Migration policy
The app records its schema level in SQLite `PRAGMA user_version`; the current schema is version 2. Version 2 adds an explicit step order and migrates an existing version-1 `workflow_steps` table in place.

Future schema changes require versioned migrations, backup tests, and rollback documentation.

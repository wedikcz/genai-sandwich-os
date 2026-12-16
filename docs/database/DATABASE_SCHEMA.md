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
- `audit_logs`: append-only action history.
- `agents`: baseline agent identity records.

## Migration policy
Future schema changes require versioned migrations, backup tests, and rollback documentation.

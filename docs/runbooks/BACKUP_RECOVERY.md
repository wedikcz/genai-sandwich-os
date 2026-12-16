# Backup and Recovery

## Baseline
Stop the API, copy `data/genai-sandwich.db` and `data/genai-sandwich.db-wal` only while the database is stable. A safer backup uses SQLite's backup API, not currently exposed.

## Recovery
Restore the database files to the configured `DB_PATH`, start the API, and verify `/health`.

## NOT_IMPLEMENTED
Automated snapshots, restore verification, encryption, and disaster recovery automation.

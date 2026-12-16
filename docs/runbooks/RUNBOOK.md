# Runbook

## Start
```bash
npm install
npm run dev
```

## Stop
Send `SIGINT` to the API process. It closes SQLite and the HTTP listener.

## Diagnose
- Check `/health`.
- Check API logs.
- Inspect `data/genai-sandwich.db` with a local SQLite tool.
- Review `/api/audit`.

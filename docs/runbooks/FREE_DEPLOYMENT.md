# Free deployment and operating guide

## What "free" means here

The supported no-subscription deployment is self-hosting on a computer you already own using Docker Compose. It has no model API bill, cloud account, Kubernetes cluster, or paid service requirement. Hardware, electricity, internet, and domain costs are not included.

There is **no safe, guaranteed, persistent public free-tier deployment** for this SQLite-backed application. Many free app hosts sleep, delete local files, or provide no durable disk. The app has no user authentication yet; do not expose it directly to the public internet. Public hosting requires a deliberate storage and authentication design first.

## Requirements

- Docker Engine and Docker Compose plugin, both available at no software charge.
- A machine that can remain on while the app is needed.
- Ports `3001` available on the host. The compose file binds the app to `127.0.0.1` only.
- Install instructions: [Docker Engine](https://docs.docker.com/engine/install/) and [Docker Compose plugin](https://docs.docker.com/compose/install/linux/).
- The repository is private today; publishing it or choosing a source-code license is a separate release decision.

## Deploy locally

From the repository root:

```bash
docker compose up --build -d
docker compose ps
curl http://127.0.0.1:3001/health
```

Open <http://127.0.0.1:3001>. The same Node service serves the built UI and API. SQLite data persists in the `genai-sandwich-os-data` Docker volume across container restarts and rebuilds.

To follow logs or stop the service:

```bash
docker compose logs -f app
docker compose down
```

`docker compose down` preserves the `genai-sandwich-os-data` named volume. **Do not** run `docker compose down -v` unless you intend to permanently delete the database.

## Update

Fetch the desired revision, rebuild, and recreate the container:

```bash
git pull --ff-only
docker compose up --build -d
docker compose ps
```

Before an upgrade, stop the service and make a protected copy of the SQLite database. The example below needs the free Alpine image available to Docker and stores a local backup under `backups/`:

```bash
mkdir -p backups
docker compose stop app
docker run --rm \
  -v genai-sandwich-os-data:/data \
  -v "$PWD/backups:/backup" \
  alpine:3.21 \
  cp /data/genai-sandwich.db /backup/genai-sandwich.db
docker compose start app
```

Keep backups outside version control and protect them like the original data. To restore, preserve the current volume state first, stop the service, then run:

```bash
docker compose stop app
docker run --rm \
  -v genai-sandwich-os-data:/data \
  -v "$PWD/backups:/backup" \
  alpine:3.21 \
  cp /backup/genai-sandwich.db /data/genai-sandwich.db
docker compose start app
curl http://127.0.0.1:3001/health
```

Restore verification is manual and not automated yet.

## Development

```bash
npm ci
npm run dev
```

The development UI is at <http://localhost:5173>, and the API is at <http://127.0.0.1:3001>. `npm run build`, `npm test`, and `npm run typecheck` are the local CI commands.

## Network and security

- Compose intentionally publishes only on loopback. Keep this default for a single-machine setup.
- Do not forward port `3001` on your router or bind it to a public interface. Authentication, workspace isolation, encrypted secrets, and a production access policy are not implemented.
- `ALLOWED_ORIGINS` accepts a comma-separated exact-origin allowlist for a private deployment. This is a browser boundary, not authentication; do not treat it as permission to expose the service publicly.
- For remote access, use a VPN/private network until the missing security controls are implemented and reviewed. A reverse proxy alone does not add application authentication.
- The database volume is not encrypted by this app. Apply appropriate host disk encryption and access control.

## Free CI

GitHub Actions runs the CI workflow on pushes to `main` and pull requests. GitHub-hosted runner quotas and terms depend on repository visibility and GitHub's current plan. The workflow verifies typechecking, tests, production build, and dependency advisories; it does not deploy publicly.

## Honest implementation status

Implemented: local Mission Control, model metadata registry, text knowledge ingestion/search, local workflow definitions and preparation state, audit API, SQLite persistence, Docker packaging, and CI.

Not implemented: actual AI provider execution, document parsing for PDF/DOCX, embeddings/vector search, production workflow step execution/retry/recovery, authentication/RBAC, automated backup restore, observability export, and public cloud deployment. The UI/API must continue to represent these features as unknown or not implemented rather than claiming readiness.

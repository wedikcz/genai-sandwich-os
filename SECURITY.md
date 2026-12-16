# Security policy

This repository is an early local-first baseline, not a hardened public service.

## Supported deployment boundary

Use the included Docker Compose configuration on a trusted machine. It publishes only to loopback. Do not expose the API to the public internet: authentication, RBAC, workspace isolation, encrypted secrets, and production rate limiting are not implemented.

## Reporting a vulnerability

Please report security issues through GitHub's private vulnerability reporting or a private repository security advisory. Do not include exploit details in public issues.

## Current controls and gaps

See [Security Model](docs/security/SECURITY_MODEL.md) and [Threat Model](docs/security/THREAT_MODEL.md). Dependency audit runs in CI; dedicated CodeQL and penetration-test coverage are not yet configured.

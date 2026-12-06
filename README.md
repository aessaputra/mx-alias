# MX Alias

Self-hosted web app for managing email forwarding aliases on [MXroute](https://mxroute.com/). Create aliases manually or generate them, choose a destination, and delete aliases from one dashboard. Sign in with a password or optional OIDC.

![MX Alias dashboard showing alias creation and forwarders](public/v-i1Pvg89J-700.webp)

![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=next.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black)

MXroute stores aliases; this app has no database. Read caching and refresh cooldown state are local to each app instance.

## Requirements

- Node.js 24 or newer
- MXroute account with API access: server value, username, and API key
- HTTPS through a reverse proxy in production; session cookies are marked `Secure` in production

## Configure

```bash
cp .env.example .env
openssl rand -hex 32
```

Set the generated value as `SESSION_SECRET`, then configure the required variables:

| Variable | Description |
|---|---|
| `MXROUTE_SERVER` | MXroute server value sent in the `X-Server` API header; not a URL |
| `MXROUTE_USERNAME` | MXroute account username |
| `MXROUTE_API_KEY` | MXroute API key |
| `ADMIN_PASSWORD` | Password for app login |
| `SESSION_SECRET` | Random secret, at least 32 characters |

The MXroute API base URL defaults to `https://api.mxroute.com`. `MXROUTE_BASE_URL` can override it for tests. `DISALLOWED_DOMAINS` optionally takes a comma-separated list of domains to hide and reject as forwarding destinations.

### Optional OIDC login

Register an OIDC client with your provider and set its callback URL to `https://<your-domain>/api/auth/callback`. Configure PKCE and copy its client ID and secret.

Set all four variables together:

| Variable | Description |
|---|---|
| `OIDC_ISSUER_URL` | OIDC issuer URL, such as `https://id.example.com` |
| `OIDC_CLIENT_ID` | OIDC client ID |
| `OIDC_CLIENT_SECRET` | OIDC client secret |
| `OIDC_ALLOWED_EMAIL` | Only email address allowed to sign in through OIDC |

Leave all four empty to disable OIDC. Password login remains available. OIDC uses authorization code flow with PKCE; the configured allowed email must be verified by the provider.

## Run locally

Use Node.js 24 or newer:

```bash
npm ci
npm run dev
```

Open <http://localhost:3000>.

## Run with Docker Compose

Fill the required values in `.env`, then run:

```bash
docker compose up -d
```

Compose passes the five required variables only. To configure `DISALLOWED_DOMAINS` or OIDC in Compose, add them to the service's `environment` section in `docker-compose.yml`.

The production image is multi-stage, runs as non-root user `nextjs` (UID 1001), and checks `/health` every 30 seconds.

## Checks

```bash
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
```

The Playwright E2E suite starts a mock MXroute API and app; it does not require a real MXroute account.

## Architecture

![MX Alias architecture: browser, Next.js app, optional OIDC login, and MXroute API](public/architecture.svg)

- `app/` — App Router pages, server actions, and API routes
- `components/` — Alias form, forwarder list, and refresh control
- `lib/` — MXroute API client, validation, OIDC, session, and security logic
- `tests/` — Unit and end-to-end tests

Password and OIDC login create HMAC-signed session tokens in `httpOnly` cookies. Mutating actions validate the session, request origin, and input before calling MXroute.

Domain data is cached for five minutes; forwarders are cached for 60 seconds. Successful writes invalidate the affected forwarder cache. Manual refresh invalidates the domain list and selected domain's forwarders, with a 15-second per-session cooldown. These caches and cooldowns are per instance, so multiple app instances do not share them.

Production deployments must use HTTPS for secure session cookies.

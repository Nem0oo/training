# Coach Running

A self-hosted running training tracker: plan and log training sessions, track VMA and heart-rate zones, exposed through a PWA, a REST API, and an MCP server so an AI coach can read and write sessions directly.

## Why

After giving an AI agent access to my Garmin health data (now served by [garmin-gateway](https://github.com/Nem0oo/garmin-gateway)), I was missing a place where that same agent could write my training plan instead of just reading it off screenshots. Coach Running is that place: a PWA to log and view my sessions, and an MCP server so the AI coach can create, update, and comment on my sessions directly.

## What it does

- Plan and track training sessions (type, state, content, date, coach comment)
- Track VMA (dated tests) and heart-rate zones
- Training stats over N weeks (by type, by state, total)
- Mobile-first installable PWA to view and log sessions
- Password + JWT authentication for the API and the PWA
- MCP server so an AI agent (coach) can read and write sessions directly

## Stack

| Component       | Technology |
|-----------------|------------|
| PWA             | React / Vite / Tailwind, served by Nginx (port 8888) |
| REST API        | Express / TypeScript, SQLite via better-sqlite3 (port 3001) |
| MCP server      | `@modelcontextprotocol/sdk` / Express (port 3002) |
| Database        | SQLite (`training.db`) |
| CI/CD           | GitHub Actions → Docker Hub |

## API endpoints

All endpoints (except `/api/health` and `/api/auth/login`) require an `Authorization: Bearer <token>` header obtained via login.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET`    | `/api/health` | Health check (no auth) |
| `POST`   | `/api/auth/login` | Password login, returns a JWT (30d) |
| `GET`    | `/api/seances` | List sessions (filters: `from`, `to`, `type`, `etat`, `limit`; `order` = `asc` (default) or `desc`) |
| `POST`   | `/api/seances` | Create a session |
| `GET`    | `/api/seances/:id` | Session detail |
| `PUT`    | `/api/seances/:id` | Update a session |
| `DELETE` | `/api/seances/:id` | Delete a session |
| `GET`    | `/api/stats` | Stats over N weeks (`?weeks=4`) |
| `GET`    | `/api/vma` | List VMA tests |
| `POST`   | `/api/vma` | Add a VMA test |
| `DELETE` | `/api/vma/:id` | Delete a VMA test |
| `GET`    | `/api/fc-zones` | List heart-rate zones |
| `POST`   | `/api/fc-zones` | Create a heart-rate zone |
| `PUT`    | `/api/fc-zones/:id` | Update a heart-rate zone |
| `DELETE` | `/api/fc-zones/:id` | Delete a heart-rate zone |

## MCP tools

The MCP server (`coach-running`) exposes the following tools to an AI agent, authenticated via the `X-Api-Key` or `Authorization: Bearer` header (a key passed in the URL query string is rejected with 401):

| Tool | Description |
|------|--------------|
| `list_seances` | List sessions with optional filters |
| `get_seance` | Get a session's detail by id |
| `create_seance` | Create a new training session |
| `update_seance` | Update an existing session (partial fields) |
| `delete_seance` | Delete a session |
| `get_stats` | Training stats over N weeks |
| `list_fc_zones` | List heart-rate zones (read-only) |

## Run locally

```bash
git clone <repo>
cd training
cp .env.example .env   # fill in API_PASSWORD, JWT_SECRET, MCP_API_KEY, INTERNAL_API_KEY
docker compose build
docker compose up
```

- PWA: http://localhost:8888
- API: http://localhost:3001
- MCP: http://localhost:3002

## Required environment variables

| Variable | Description |
|----------|-------------|
| `API_PASSWORD` | Password to log into the API/PWA |
| `JWT_SECRET` | Secret used to sign JWT tokens |
| `MCP_API_KEY` | API key to authenticate calls to the MCP server |
| `INTERNAL_API_KEY` | Shared secret for server-to-server calls: the MCP server proxies `create_seance`/`update_seance`/... to the API instead of writing to SQLite directly, so both channels run the exact same server code |
| `GARMIN_API_KEY` | The `REST_API_KEY` of your [garmin-gateway](https://github.com/Nem0oo/garmin-gateway) instance (separate service, read-only REST API), sent as `Authorization: Bearer` to fetch activity data. Not the gateway's MCP key |
| `GARMIN_BASE_URL` | Base URL of your garmin-gateway instance, without a trailing slash or `/api/v1` (required, no default) |
| `PROD_URL` | Production domain, used in `mcp.json` to configure the MCP client |

## Required CI secrets

| Secret | Description |
|--------|-------------|
| `DOCKERHUB_USERNAME` | Docker Hub username |
| `DOCKERHUB_TOKEN` | Docker Hub access token |

## Notes

- Data is persisted in a single SQLite file (`training.db`), owned exclusively by the API service (`./data` volume). The MCP server has no filesystem access to it — every MCP tool that reads or writes a session calls the API internally (`X-Internal-Key` header, see `INTERNAL_API_KEY` above) so both channels run identical server code.
- The MCP server supports both the legacy SSE transport (`GET /sse`) and the Streamable HTTP transport (`POST /sse`, used by Claude.ai among others).
- `import_seances.py` bulk-imports a text training plan (`seances.txt`) into the database.

## Garmin activity link

Setting `garmin_activity_id` to a new non-empty value on `create_seance`/`update_seance` — via the UI or MCP, both run the exact same code (`api/src/routes/seances.ts`) — fetches that activity from [garmin-gateway](https://github.com/Nem0oo/garmin-gateway) (`GET {GARMIN_BASE_URL}/api/v1/activities/{id}/series`, Bearer `GARMIN_API_KEY`; client in `api/src/garmin/client.ts`: every series plus the laps) and stores its distance in `distance_realisee_km`, which feeds the cumulative volume (`GET /api/stats/volume`). There is no status field and no automatic retry: if the fetch fails (e.g. activity not synced yet on the Garmin side), the response carries a `scoring_error` message and the session write still succeeds — clear `garmin_activity_id` and set it again to retry. Clearing it also clears `distance_realisee_km`.

`condition_signalee` is the "unfavourable environment" box (fatigue, wind, heat…): it only flags the session as possibly not representative.

The former power-zone scoring engine (compliance, 7-axis effect, radars, power zones, planned volume) has been removed. On first start, the API copies the whole database next to it (`training.db.avant-moteur-tests-<date>.bak`) and then drops its tables and columns (`radar_cumule`, `power_zones`, `effet_reel_brut`, `conformite`, `distance_prevue_km`; `api/src/lib/migrations.ts`). No session is deleted.

### Tests

`api/src/garmin/client.test.ts` checks the gateway URL, Bearer header and error handling with a mocked `fetch`; `api/src/garmin/contract.test.ts` checks garmin-gateway's REST contract on `api/src/garmin/fixtures/gateway-series-real.json`, a copy of the gateway's `tests/fixtures/series_expected.json` (real FIT decoder output). `api/src/lib/migrations.test.ts` covers the removal of the former engine (backup first, no session lost). `api/src/routes/*.test.ts` — HTTP tests of the routes against a temporary SQLite database and a local fake gateway.

Run with `npm test` in a `node:20-alpine` container (no local Node install needed; the anonymous `/app/node_modules` volume keeps the container's native `better-sqlite3` build off the host):

```bash
docker run --rm -v "$PWD/api:/app" -v /app/node_modules -w /app node:20-alpine \
  sh -c "npm ci && npx tsc --noEmit && npm test"
```

`mcp/src/tools.test.ts` — checks the API paths the MCP tools actually call (ids are validated as UUIDs, so a `../` id can't reach another API route). Run the same way with `-v "$PWD/mcp:/app"` and `npm install --no-package-lock && npm test`.

CI (`.github/workflows/build.yml`) runs both suites plus `tsc --noEmit` in the `Tests API` and `Tests MCP` jobs on every PR and push to `main`; image builds and the deploy only run once both pass.

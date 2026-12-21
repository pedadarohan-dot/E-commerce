# Twiggy Genie · Day 1 checkpoint

[Approved plan](PLAN.md) · [First passing Linux CI run](https://github.com/pedadarohan-dot/Twiggy-genie/actions/runs/50793352742) · December 21, 2026

This milestone provides the API foundation. Use synthetic data only. There is no ordering, payment, browser UI or MCP transport yet.

## Local setup

Use Node 24, npm and Docker. From the repository root in PowerShell, create the disposable local database once. If already created, use `docker start twiggy-day1-db` instead.

```powershell
docker run -d --name twiggy-day1-db -p 127.0.0.1:55439:5432 -e POSTGRES_DB=twiggy_test -e POSTGRES_PASSWORD=local_test_only postgres:16-alpine
docker exec twiggy-day1-db pg_isready -U postgres -d twiggy_test
```

Wait for “accepting connections”. Use the test-only connection below in each new shell. The scripts read environment variables directly. See [.env.example](.env.example) for host, port and optional local ZIP overrides.

```powershell
$env:DATABASE_URL='postgresql://postgres:local_test_only@127.0.0.1:55439/twiggy_test'
npm ci
npm run migrate
npm run seed
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

Open [local health](http://127.0.0.1:3100/health). Stop with Ctrl+C, then `docker stop twiggy-day1-db`. For development use `npm run dev`. Seed downloads the pinned organizer archive unless TWIGGY_ZIP points to a local copy. The importer verifies its SHA-256, JSON/CSV parity, original IDs and restaurant references before two transactional upserts.

## Try the API

Run in a second terminal. Keep tokens private.

```bash
curl -sS http://127.0.0.1:3100/api/eval/token -H 'Content-Type: application/json' -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

POST /api/eval/token returns only `{"token":"..."}` for a fresh demo account. Use `Authorization: Bearer <token>` on GET or PATCH /api/profile. Accepts veg, jain, eggetarian and nonveg. Budget is in rupees. Demo accounts and tokens expire after 24 hours with cleanup at startup and hourly. The eval endpoint allows 180 requests per minute per IP.

POST /api/auth/signup accepts email, password (12–128 characters) and a nested profile containing the same four fields plus a nonempty address string. POST /api/auth/login accepts email and password. Both set a seven-day HttpOnly session cookie. POST /api/auth/logout revokes the active credential. Profiles use the verified identity, reject extra write fields and increment revision on edits. Passwords use Argon2id. Only credential digests are persisted. Configure NODE_ENV=production, HTTPS and APP_ORIGIN for staging. Review trusted proxy configuration before enabling public traffic.

## Evidence and handoff

- Local Windows Node 24.15.0 and PostgreSQL 16 passed clean install, lint, typecheck, build and five Vitest integration tests. npm 12 blocked optional installation scripts for argon2 and esbuild. The actual hashing, TS execution and tests passed without changing approvals.
- Applied both migrations, reran them, then seeded twice. SQL returned 120 unique restaurants in six cities, nine closed, 3,000 unique dishes and minimum spice 0. Preserve level zero despite the organizer field summary.
- Compiled service returned HTTP 200 on GET /health and 401 on unauthenticated profile access. Two identical eval requests produced different owners. Changing A’s budget to ₹300 left B at ₹500. Tests cover all four diets, invalid login, logout, spoofed IDs, expiry and cleanup. No tokens or personal data recorded.
- Staging and Gemini streaming remain unverified. No project-linked authorized free hosting target, deployed database or Gemini credentials were found. Do not reuse local test credentials publicly.
- Day 2 starts with owner-scoped commerce services, filters and ETA, cart constraints, preview and placement transactions, and the simulator. Reuse authenticate, profile revision and integer paise. Add address coordinates and city defaults before ETA work. Keep untrusted descriptions outside agent instructions.
- AI usage log, Dec 21. Codex integrated identity, contracts, migrations and verification. Three gpt-6-luna workers assisted with CI, catalogue import and integration tests. The lead reviewed the changes and ran the gates.

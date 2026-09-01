# Solo Synthetic Staging

This lane runs the production Next.js bundle against local Supabase with the complete migration/RLS/Auth shape and deterministic synthetic records. It is for one owner, not a team. It never connects to production and never contains real client data.

## Prepare once

The container runtime must not share published ports to the LAN. On this Mac,
OrbStack is configured once with:

```bash
orbctl config set docker.expose_ports_to_lan false
orbctl stop
orbctl start
```

Restarting OrbStack stops active containers. The staging launcher independently
probes the machine's non-loopback IPv4 addresses after Supabase starts. If API
port 54321 or database port 54322 is LAN-reachable, it stops the local stack and
fails closed instead of seeding it.

```bash
npm run staging:solo:prepare
```

The command starts local Supabase, resets only the local database, applies all migrations, seeds the deterministic empty/30-client/150-client profiles, creates real local invitation/AAL2/legal-acceptance state, and builds the production bundle.

Only the application-required local services start: database, Auth, REST gateway, and storage. Supabase Studio, Logflare analytics, edge runtime, image proxy, Mailpit, Postgres Meta, realtime, Supavisor, and vector are excluded from this lane; none are used by the login, assessment, report, or feedback acceptance path.

The 30-client profile is the solo-owner account. Its disposable email, password, and authenticator setup key are written to `.posture-ai/solo-owner-access.txt` with file mode `0600`. Credential values are not printed to the terminal and the directory is gitignored.

## Start and log in

```bash
npm run staging:solo:start
```

Open `http://127.0.0.1:3000/auth/sign-in`. The page shows a synthetic-environment banner. Copy the owner email and password from `.posture-ai/solo-owner-access.txt`, submit the form, then use the same file's TOTP setup key in an authenticator and enter the current six-digit code. Routine login remains password plus one MFA challenge; no security or legal gate is bypassed.

## Reset, status, and stop

```bash
npm run staging:solo:prepare
npm run staging:solo:status
npm run staging:solo:stop
```

`prepare` is the safe reset: the seeder refuses non-loopback services and deletes only disposable local QA data before rebuilding the same deterministic state.

## Boundary

- `POSTURE_DEPLOYMENT_TIER=local_synthetic`
- `POSTURE_TEST_MODE_ENABLED=1`
- all application, Supabase, database, and Auth endpoints are loopback
- LAN-reachable Supabase API/database ports are a hard startup failure
- legal documents are labeled fixtures and cannot resolve in Vercel production
- clinical recommendations remain disabled unless separately reviewed and activated
- production Supabase, Auth users, records, storage, DNS, and legal governance are untouched

The hosted promotion design uses a protected Vercel Preview branch plus a persistent data-less Supabase staging branch. Do not use an ordinary preview until its branch-specific credentials pass the production-project denylist.

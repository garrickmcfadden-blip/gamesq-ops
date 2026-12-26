# GAMESQ Mission Control

Mission Control is the firm's Next.js workspace for client follow-up, tasks, calendar events, matters and payments. It reads and writes the connected Supabase project. Start with [Garrick’s daily brief](DAILY-BRIEF.md).

## Local development

Install the locked dependencies with `npm ci`. Run `npm test` for the offline tests. For development set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in an ignored `.env.local` for a test project. Run `npm run dev` and open <http://localhost:3000>. Use fictional data for testing.

Run `npm run verify` with the test environment to run the tests, linter, type check and production build. The production deployment tracks the GitHub main branch.

## Fictional browser checks

Use a separate build with the dummy settings below. Never point this rehearsal at a connected database. The browser tests intercept backend calls and create a new temporary profile for each scenario.

```sh
export NEXT_TELEMETRY_DISABLED=1
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:49491
export NEXT_PUBLIC_SUPABASE_ANON_KEY=fictional-test-key
npm run verify
npm run start -- --hostname 127.0.0.1 --port 49490
```

In a second shell, make the Playwright package available to Node, either through NODE_PATH or an isolated development install. Use its Chromium browser or set PLAYWRIGHT_CHROMIUM_EXECUTABLE to a local Chromium executable. Run `npm run test:browser`. This covers mock sign-in, staff views, follow-ups, case routing, date handling, private downloads and write recovery. Rebuild with the right configuration before switching environments. Production checks can use the public sign-in page without signing in.

See [the comparison and release notes](BENCHMARKS.md) for the scenarios and known gaps.

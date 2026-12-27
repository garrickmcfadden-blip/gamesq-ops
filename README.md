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

### Two-person workflow rehearsal

Use the isolated fictional build described above. Run `npm run benchmark` for the supported jobs or `npm run benchmark -- resume handoff` for a subset. Set `MC_EVIDENCE` to a new directory outside the project to retain fictional screenshots and observations. Keep a different directory per run to preserve the first attempt. The benchmark runs the two seed sets in [the test protocol](BENCHMARK-PROTOCOL.md), each on desktop and phone with independent signed-in browser contexts sharing one synthetic database. All timing includes test instrumentation. Counts include verifier interactions and omit typing replaced with a fill action. These runs test software behavior and do not measure staff speed.

Matter note drafts stay in the signed-in tab's memory, separately for each file. Use the unfinished note button to return. Save before reloading, closing or signing out. A failed confirmation preserves the draft and retries the same ID. The settlement worksheet is temporary. Print it only to an appropriate destination if a copy is needed. Its changes never update the payment ledger.

# GAMESQ Mission Control

Mission Control is the firm's Next.js workspace for client follow-up, tasks, calendar events, matters and payments. It reads and writes the connected Supabase project. Start with [Garrick’s daily brief](DAILY-BRIEF.md).

Use [the file comparison guide](DAILY-BRIEF.md#check-which-file-you-mean), [the one-file review guide](DAILY-BRIEF.md#work-one-file-at-a-time) and [the provider request guide](DAILY-BRIEF.md#check-a-provider-request). See [the latest release checks and limitations](REVIEW-RESULTS.md) and the [previous open-file and fee comparison](FILE-CHECK-RESULTS.md).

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

For a narrower run, use `node tests/browser/compare-files.cjs` to compare files and open the verified new task. Run `node tests/browser/task-identity.cjs` to check repeated tasks, receipt dates, calendar privacy and undo in the two roles. `node tests/browser/identity-volume.cjs` checks long names and 27 matching files. `node tests/browser/navigation-focus.cjs` deliberately delays the navigation frame until a file row has keyboard focus. Use `node tests/browser/receipt-choice.cjs` to check an exact match, an incorrect receipt and the accessibility of the related controls. Each script runs against the same fictional build.

Run `npm run test:timing` for delayed and same-day entries, changed team events and denied reads. Use `npm run test:access` for axe scans on desktop and phone. Set `MC_AXE_DETAILS=1` to print unresolved nodes. Use `node tests/browser/contrast.cjs` for additional contrast and keyboard checks. These samples cannot establish conformance across every page and state.

Review [the measured results](BENCHMARK-RESULTS.md), [the original protocol](BENCHMARK-PROTOCOL.md) and [earlier design comparisons](BENCHMARKS.md).

### Two-person workflow rehearsal

Use the isolated fictional build described above. Run `npm run benchmark` for the supported jobs or `npm run benchmark -- resume handoff` for a subset. Set `MC_EVIDENCE` to a new directory outside the project to retain fictional screenshots and observations. Keep a different directory per run to preserve the first attempt. The benchmark runs the two seed sets in [the test protocol](BENCHMARK-PROTOCOL.md), each on desktop and phone with independent signed-in browser contexts sharing one synthetic database. All timing includes test instrumentation. Counts include verifier interactions and omit typing replaced with a fill action. These runs test software behavior and do not measure staff speed.

## Working safely

Intake and note drafts stay in the signed-in tab’s memory. Each file has its own note draft. Use the unfinished note button to return. Save before reloading, closing or signing out. A failed confirmation preserves the draft and retries the same ID. The settlement worksheet is temporary. Print it only to an appropriate destination if a copy is needed. Its changes never update the payment ledger.

An intake can save a matter, a separate optional client contact and a separately assigned task. Failed confirmations need review. Retry the original pending write before starting a new one. Name and claim matches use the loaded workspace. They do not enforce uniqueness across devices. A paired response and review move has two separately verified writes. Keep an independent official calendar. For the exact recovery controls and role boundaries see [the firm guide](DAILY-BRIEF.md).

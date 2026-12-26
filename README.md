# GAMESQ Mission Control

Mission Control is the firm's Next.js workspace for client follow-up, tasks, calendar events, matters and payments. It reads and writes the connected Supabase project. Start with [Garrick’s daily brief](DAILY-BRIEF.md).

## Local development

Install the locked dependencies with `npm ci`. Run `npm test` for the offline tests. For development set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in an ignored `.env.local` for a test project. Run `npm run dev` and open <http://localhost:3000>. Use fictional data for testing.

Run `npm run verify` with the test environment to run the tests, linter, type check and production build. The production deployment tracks the GitHub main branch.

# e2e

Browser tests for `central` and `public`, with Playwright. They cover most of
`docs/staff-spa-staging-check.md`, plus the server rendering of every public page.

```bash
pnpm dev:setup   # once, and after pulling migrations: the database and the accounts
pnpm e2e         # builds both apps, starts everything, runs the suite (about a minute)
pnpm e2e access  # only the specs whose path matches
```

It needs Google Chrome installed, and Caddy. A failure leaves a screenshot and a trace in
`test-results/`.

- **It tests production builds**, on ports of its own (browse 364x, upstream 374x). The builds
  replace each app's build output, pointed at those ports, so run `pnpm build` again before using
  it for anything else.
- **It uses the dev database.** Every record it writes has a name starting `[e2e]` and is deleted
  afterwards; leftovers of an interrupted run go at the start of the next. Don't run two at once.
- **Any uncaught error, logged error or 5xx fails a test**, whatever the test was about. See
  `noPageErrors` in `support/test.ts`.
- `E2E_REUSE=1` uses servers already listening on the e2e ports and skips the builds.

`pnpm verify` and CI do not run it.

## Against staging

`E2E_TARGET=staging E2E_PASSWORD=… pnpm e2e` signs in as the staging Users, who must share that
password. It writes to the staging database, and deletes what it wrote.

## Not covered

- Submitting a public form: Turnstile is there to stop a browser like this one.
- The Holiday Schedule's **Next** badge and muted past Holidays, which depend on the real ones.
  `central`'s Vitest suite covers both.

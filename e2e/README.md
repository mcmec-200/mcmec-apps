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

Staging limits how fast one address may sign in, so the setup step pauses for about ten seconds.

In a windevvm VM, keep the password on the host. Run these there, in the project folder:

```powershell
windevvm secret set E2E_PASSWORD --hosts api-staging.middlesexmosquito.org --in body
windevvm secret use E2E_PASSWORD
windevvm up
```

The proxy then answers for that host with a certificate of its own, which Chrome has to be told to
trust once per VM. Without this every sign-in fails, and the page says it couldn't be completed:

```bash
sudo apt-get install -y libnss3-tools
mkdir -p ~/.pki/nssdb
[ -f ~/.pki/nssdb/cert9.db ] || certutil -d sql:$HOME/.pki/nssdb -N --empty-password
certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n "windevvm local CA" \
  -i /usr/local/share/ca-certificates/windevvm.crt
```

Open a new shell to pick up `E2E_PASSWORD`. If a certificate is "not yet valid", the VM's clock is
behind.

## Not covered

- Mailing a reset link, and choosing a password with a real one.
- Submitting a public form: Turnstile is there to stop a browser like this one.
- The Holiday Schedule's **Next** badge and muted past Holidays, which depend on the real ones.
  `central`'s Vitest suite covers both.

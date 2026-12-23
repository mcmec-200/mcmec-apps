# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MCMEC (Middlesex County Mosquito Extermination Commission) monorepo with two web apps, the `api` service and six shared packages, managed with **pnpm workspaces**.

### Apps
- **central** (`apps/central`) — the only staff SPA (Vite, port 3544). It holds four Apps behind
  the app switcher: the Self Service Portal at `/`, and Website Management, HR and Admin at
  `/website-management`, `/hr` and `/admin`, each gated by one App Role
- **public** (`apps/public`) — Public-facing website with SSR (TanStack Start + Nitro, port 3548)
- **api** (`apps/api`) — Hono API: Better Auth sessions, the Electric shape proxy, `central`'s
  writes (as named commands) and `public`'s request intake (port 3543)

### Dev ports

Local dev runs behind Caddy. **Browse the https ports** — the Vite/API ports are upstreams
and shouldn't be opened directly.

| Browse (https) | Upstream (http) | App |
| -------------- | --------------- | --- |
| 3443 | 3543 | api (Hono) |
| 3444 | 3544 | central |
| 3448 | 3548 | public |

**Upstream = browse port + 100.** The two columns carry the same last two digits, so a URL in the
address bar names the port behind it without a lookup.

Start Caddy with `caddy run` from the repo root. The browser runs on the Windows host, not in the
dev VM, so the host has to trust Caddy's local CA once per VM (a recreated VM makes a new CA).
The VM's files aren't reachable from Windows, so paste the certificate across:

1. After the first `caddy run`, print it in the VM:
   `cat ~/.local/share/caddy/pki/authorities/local/root.crt`
2. In PowerShell on the host (no admin needed), paste it between the quotes, confirm the prompt,
   then fully restart the browser:

```powershell
@'
<the certificate, including its BEGIN and END lines>
'@ | Set-Content -Encoding ascii "$env:TEMP\mcmec-caddy.crt"
certutil -user -addstore Root "$env:TEMP\mcmec-caddy.crt"
```

The closing `'@` must be at the start of its line.

`caddy trust` only covers clients inside the VM.

Caddy is a **separate process from `pnpm dev`** — `pnpm dev` only starts the Vite/API upstreams
in the right-hand column. Without `caddy run` in its own terminal, the https browse ports do not
exist at all.

Everything is https for two reasons, and doing half of it is worse than neither:

- **HTTP/2.** Each ElectricSQL shape holds a long-poll against the API origin, and HTTP/1.1
  caps one origin at ~6 concurrent connections — a page with several live shapes starves.
- **Cookies.** An `http://` page calling an `https://` API is *cross-site* under Chrome's
  schemeful same-site rules, so the `SameSite=Lax` session cookie is withheld and the app
  bounces to `/login` forever. Page and API must share a scheme.

Each app's `server.hmr.clientPort` points at its https port so the HMR socket isn't blocked
as mixed content. `apps/public`'s server-side `API_URL` stays on plain http — that's Node
calling localhost, not the browser.

Development happens in a Linux VM that forwards its ports to the host's `localhost`. A port the
host already uses is not forwarded: if a browse port doesn't load, run `windevvm ports` on the
host. Every Vite config here sets `strictPort: true`, so a collision inside the VM fails loudly
instead of silently landing on a neighbouring port.

The local backend listens on **3530** (Electric) and **3532** (Postgres).

### Packages
- **ui** (`packages/ui`) — Shared component library (Radix UI + Tailwind CSS v4 + shadcn pattern)
- **lib** (`packages/lib`) — Business logic, constants, validation schemas (Zod)
- **schemas** (`packages/schemas`) — Zod row/insert/update schemas (`db/*`); a pure Zod leaf with no React or TanStack dependency
- **domain** (`packages/domain`) — the command vocabulary: what a write is called, what payload it takes and which permission it needs. Defines only; `apps/api` implements the handlers. Also home to `COMMAND_PATH` (`@mcmec/domain/routes`)
- **auth** (`packages/auth`) — Better Auth client, `signIn`/`signOut`, `verifyClaims`
- **typescript-config** (`packages/typescript-config`) — Shared TS configs (base, react-library, tanstack-start)

## Common Commands

```bash
# Install dependencies
pnpm install

# Set up the local backend: starts Postgres and Electric (compose.yaml), writes missing .env
# files, applies migrations and seeds an account per role. Needs Docker; safe to re-run
pnpm dev:setup

# Run all dev servers (Vite/API upstreams only — run `caddy run` separately
# in another terminal for the https browse ports; see "Dev ports" above)
pnpm dev

# Run a single app dev server
pnpm --filter central dev
pnpm --filter public dev

# Build all apps
pnpm build

# Build a single app
pnpm --filter central build

# Type checking
pnpm check-types

# Lint (Biome)
pnpm lint

# Check central's entry bundle (needs a central build first)
pnpm check-bundle

# Run tests — @mcmec/auth, @mcmec/lib, @mcmec/schemas, api and central each have a suite
pnpm --filter @mcmec/schemas test        # watch mode
pnpm --filter @mcmec/schemas test:run     # single run
pnpm --filter api test:run                # any of the five, same scripts —
                                          # api needs a Postgres, see apps/api/README.md

# Everything CI checks, in parallel. The pre-push hook runs this
pnpm verify

# Browser tests against production builds (Playwright; not part of verify or CI). See e2e/README.md
pnpm e2e

# Changesets (versioning)
pnpm changeset
pnpm version-pkgs
```

## Tech Stack

- **React 19** with strict TypeScript
- **TanStack Router** (file-based routing) for all apps; **TanStack Start** for SSR in public app
- **TanStack Query** for server state, **TanStack Form** for form management, **TanStack Table** for data tables
- **Railway** backend — Postgres + ElectricSQL behind the `api` service (Hono); **Better Auth** for sessions, **Drizzle** for schema and migrations
- **Tailwind CSS v4** with `@tailwindcss/vite` plugin
- **Radix UI** primitives for accessible components
- **Biome** for linting and formatting (no ESLint/Prettier)
- **Vite 8** for bundling; **Nitro** for SSR server in public app
- **Vitest** for unit tests
- **Zod v4** for schema validation

## Architecture Notes

- Apps import shared packages via workspace protocol (`@mcmec/ui`, `@mcmec/lib`, `@mcmec/schemas`, `@mcmec/domain`, `@mcmec/auth`)
- `central` is a client-side SPA; `public` is SSR with TanStack Start outputting to `.output/public/`
- `central` loads each App's code and data only when the App is entered. Routes ask the session
  collection registry for tables in `beforeLoad`, and **a loader preloads only what its route's
  components subscribe to** — the rule and its traps are in the header of
  `apps/central/src/lib/collections/registry.ts`
- `pnpm check-bundle` fails CI if `central`'s entry closure holds a module under `src/apps/<app>/`
  or a table other than `employees`, or outgrows the gzip ceiling in
  `apps/central/bundle/budget.json`. Raise the ceiling only in a PR that says why in one line
- Shared brand images live in `apps/api/assets/` and are served by the `api` service at `/assets/*`; apps reference them through `@mcmec/lib/constants/assets`
- Route trees are auto-generated by TanStack Router plugin (`routeTree.gen.ts` — do not edit)
- The database schema is owned by Drizzle in `apps/api/src/db/schema.ts`, with migrations generated into `apps/api/drizzle/` — do not hand-edit generated migrations
- The `packages/ui/src/components/` directory contains generated shadcn-style components excluded from Biome linting

## Code Style & Formatting

- **Biome** is the sole linter/formatter — configured at repo root `biome.json`
- Lint from the repo root with `pnpm lint` — the same command CI runs. Biome walks the whole
  workspace in one pass, so there is deliberately no per-package `lint`
  script; a second path would only be a way for the two to disagree
- `pnpm lint:fix` (`biome check --write .`) is the root fix-up pass — it also applies formatting
  and the assist actions (import organization, attribute sorting) that `biome lint` only reads
  past. The pre-commit hook runs the same command over staged files
- Tab indentation, double quotes for JS/TS
- Tailwind CSS class sorting enforced (error severity)
- Import organization enforced automatically
- VSCode is configured for format-on-save with Biome

## Accessibility

The public app (`apps/public`) must be **WCAG 2.1 AA** compliant. When working on this app or on shared UI components used by it:
- Use semantic HTML elements (`nav`, `main`, `article`, `section`, etc.)
- Ensure all interactive elements are keyboard accessible
- Provide meaningful `alt` text for images and `aria-label`/`aria-labelledby` for non-text controls
- Maintain minimum color contrast ratios (4.5:1 for normal text, 3:1 for large text)
- Ensure form inputs have associated `<label>` elements
- Support screen readers — test with proper heading hierarchy and landmark regions

## Important: Production Monorepo

This monorepo is live in production. Exercise caution when editing code — prefer small, targeted changes and verify builds/types before committing.

## Development Workflow

All changes go through branches and pull requests — never commit directly to `main` or `develop`.

### Branching model
- **`main`** — production. Railway deploys and Drizzle migrations apply on merge.
- **`develop`** — staging. All feature branches merge here first.
- **Feature branches** — created from `develop` (e.g., `feat/contact-form`, `fix/auth-redirect`, `chore/update-deps`)

### Feature → develop → main flow
1. **Create a feature branch** from `develop`
2. **Make changes and commit** — pre-commit hooks auto-run Biome lint/format on staged files
3. **Add a changeset** if the PR affects app behavior: `pnpm changeset` — skip for CI/config-only changes
4. **Push and open a PR to `develop`** — the pre-push hook runs `pnpm verify` first (about a minute; docs-only pushes skip it); the PR template pre-fills a checklist; auto-labeler tags the PR by affected area
5. **Review, resolve conversations, and squash merge** into `develop` — no need to wait for CI
6. **CI runs on `develop` after the merge** — if it fails, fix it before merging anything else
7. **When ready to release**, run `pnpm release` on `develop` — see below
8. **Railway deploys production** on merge to `main` — see Deployment below

### Releasing (`develop` → `main`)

Run `pnpm release` on a clean, up-to-date `develop`. It consumes the pending changesets
(bumping versions and writing CHANGELOGs), commits `chore: version packages`, pushes, and opens
the promotion PR. `pnpm release --dry-run` prints the plan and changes nothing.

**Merge the promotion PR with "Create a merge commit", never squash.** A squash leaves `main`
with a commit `develop` never had, and the next release PR conflicts on every version and
CHANGELOG it touched (#280 did, over #230's squash; #281 merged `main` back to fix it).

Do not open the `develop` → `main` PR by hand. CI enforces this: a PR into `main` fails if any
unconsumed changeset is still in `.changeset/`, because merging one would promote the code while
silently discarding its changelog. (The check is the mirror image on the other side — a PR into
`develop` fails if changed packages *lack* a changeset.)

The version commit has to land on `develop` rather than being added to the PR by a bot: the
`main` ruleset has no bypass actors, so nothing can push to it directly, and the PR's head branch
*is* `develop`. Pushing straight to `develop` works because that ruleset grants the Admin role a
bypass; without it, PR the version commit into `develop` first, then re-run.

### Staging deploys (Railway)

Railway's **staging** environment does *not* rebuild on every merge to `develop`. Each
`railway.json` has an `environments.staging` block watching one file, `deploy/staging-release.txt`,
so pushes to `develop` build nothing. When you are ready to browser-test, run `pnpm run stage` on a
clean, up-to-date `develop` — it stamps that file, commits and pushes, and all three staging
services rebuild from the latest `develop`. `pnpm run stage --dry-run` prints the plan.

The `run` is needed: pnpm 12 has a built-in `pnpm stage` of its own.

Production is unaffected: `main` still deploys on every merge. See `docs/railway-deployment.md`.

`docs/staff-spa-staging-check.md` is the browser check for `central`'s Apps on staging: App Role
gates, which shapes load, and sign-out.

### Database changes
- The schema lives in `apps/api/src/db/schema.ts`; migrations are generated into `apps/api/drizzle/`
- After changing the schema, generate a migration: `pnpm --filter api db:generate`
- `api`'s Railway start command is `pnpm --filter api db:migrate && pnpm --filter api start`, so **migrations auto-apply on deploy** — to `develop`'s staging database, and to production when merged to `main`
- Always apply and test a migration against staging before promoting to `main`

### CI checks

`pnpm verify` runs these locally before a push. GitHub runs them on every PR into `main`, where they
block the merge, and on `develop` after each merge, where they report. Keep `scripts/verify.mjs` and
`.github/workflows/ci.yml` in step.

- **Lint, Types & Build** — `pnpm lint`, `pnpm check-pkgs`, `pnpm check-types`, `pnpm build`, then
  `pnpm check-bundle` — the same root scripts you run locally, so a deleted or broken root script
  fails CI instead of drifting silently
- **Tests** — `test:run` in `@mcmec/auth`, `@mcmec/lib`, `@mcmec/schemas`, `api` (against a
  Postgres service container) and `central`
- **Changeset check** — blocking in both directions; see Releasing

### Branch protection
**`main`** (strict):
- PRs required — no direct pushes
- CI status checks must pass before merge
- Branches must be up to date before merge
- Force pushes blocked

**`develop`** (relaxed):
- PRs required — no direct pushes
- CI is not required before a merge; it runs after one
- Force pushes allowed
- Branches do not need to be up to date

## Deployment

Every app deploys to **Railway**, one service per app plus `Postgres` and `electric`, in a
`production` environment (← `main`) and a `staging` environment (← `develop`, rebuilt only by
`pnpm run stage`). Each app's build and start commands live in `apps/<app>/railway.json`; the
repo-root `railway.json` belongs to `api`.

- `central`: static SPA in `dist/`, served by `apps/central/server/serve.mjs` (`sirv` with the SPA
  fallback and cache headers), on Serverless (sleeps when idle)
- `public`: SSR (Nitro), started from `.output/server/index.mjs`, always-on in
  production and on Serverless in staging. Its CSP and `X-Robots-Tag` headers are set in
  `apps/public/server/plugins/`
- `public`'s canonical host is `www.middlesexmosquito.org` (`SITE_URL` in
  `apps/public/src/lib/site.ts`); the bare apex is a registrar forward, not a Railway domain
- Staging and production each run `api`, `central` and `public`. The old `hr`, `admin` and
  `website-management` services were deleted from both when the staff SPA shipped (#254)

The apps moved here from Vercel on 2026-08-13 (#122) and nothing deploys to Vercel any more.
See `docs/railway-deployment.md`.

## Environment Variables

Required (set via `.env` files per app — see each app's `.env.example`):
- `VITE_API_URL` — central; the `api` origin it reads shapes and writes data through
- `VITE_APP_NAME`, `VITE_DOMAIN_NAME` — central app
- `VITE_CLOUDFLARE_TURNSTILE_SITEKEY` — public app
- `VITE_ASSETS_ORIGIN` — both web apps; optional origin for the brand images at `/assets`. Unset, they come from production; set it to your own api to see images a branch adds before that branch reaches `main`
- `API_URL` — public app; it reaches the api server-side only, so this is not a `VITE_` var (stays plain http in local dev)

Server-side, on the `api` service only:
- `DATABASE_URL`, `MIGRATION_DATABASE_URL` — Postgres (pooled / direct)
- `ELECTRIC_URL`, `ELECTRIC_SECRET` — the ElectricSQL service the shape proxy fronts
- `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `TRUSTED_ORIGINS`, `COOKIE_DOMAIN`, `COOKIE_PREFIX`, `AUTH_RESET_URL`
- `RESEND_API_KEY`, `EMAIL_FROM` — invite + password-reset mail
- `CLOUDFLARE_TURNSTILE_SECRETKEY` — public intake verification

## Agent skills

### Issue tracker

Issues live as GitHub issues in `thebigthing313/mcmec-apps`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, each label string equal to its name (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context — one root `GLOSSARY.md` plus `docs/adr/`, created lazily. See `docs/agents/domain.md`.

<!-- intent-skills:start -->
## TanStack DB Skill Mappings

When working in these areas, load the linked skill file into context.

skills:
  - task: "Creating or configuring TanStack DB collections (eager, on-demand, collection setup)"
    load: "node_modules/@tanstack/db/skills/db-core/collection-setup/SKILL.md"
  - task: "Writing live queries (from, where, join, select, groupBy, orderBy, operators)"
    load: "node_modules/@tanstack/db/skills/db-core/live-queries/SKILL.md"
  - task: "Optimistic mutations (insert, update, delete, transactions, createOptimisticAction)"
    load: "node_modules/@tanstack/db/skills/db-core/mutations-optimistic/SKILL.md"
  - task: "Integrating TanStack DB with route loaders and meta-frameworks (preloading, SSR caveats)"
    load: "node_modules/@tanstack/db/skills/meta-framework/SKILL.md"
  - task: "Building custom collection adapters or understanding sync internals"
    load: "node_modules/@tanstack/db/skills/db-core/custom-adapter/SKILL.md"
<!-- intent-skills:end -->

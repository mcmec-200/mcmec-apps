# Railway deployment

How the apps run on Railway. Every service deploys this way: `api` started here, and the five
frontends moved off Vercel to join it on 2026-08-13 (#122). Nothing deploys to Vercel any more,
and the `vercel.json` files and the `scripts/vercel-ignore.sh` build gate have been deleted.

## Service topology

Five services per environment, in one Railway project (`mcmec`):

| Service | Kind | Serves | Sleeps when idle |
| --- | --- | --- | --- |
| `Postgres` | Docker image | database | no |
| `electric` | Docker image | ElectricSQL sync | no |
| `api` | git → repo | Hono API + shape proxy | no |
| `central` | git → repo | static SPA (`dist/`) | yes |
| `public` | git → repo | SSR (Nitro) | staging only |

The staff app is **Serverless (app sleep)** — it is a low-traffic internal tool, and
Railway zeroes idle cost regardless of how many services exist. In production, `public`
stays always-on so search engines never hit a cold boot. Staging has no such visitors, so there it
sleeps too, and the first request after a quiet spell is slow.

They are separate services rather than one combined static server so each app deploys
independently: a Railway service is one build producing one container, so bundling them would
mean any change redeploys all of them and one bad build blocks the lot.

"Private" here means auth-gated at the API, **not** network-isolated. The static bundles are
served to the internet; privacy lives in the Better Auth session and permission checks.

> [!NOTE]
> Both environments run exactly these five. The old `hr`, `admin` and `website-management`
> services, their custom domains, DNS records and `TRUSTED_ORIGINS` entries were deleted from
> staging (#248, #250) and then production (#254). They live on in `central` at `/hr`, `/admin`
> and `/website-management`, with no redirects from the old hosts.

## Branch mapping

- **production** environment ← `main`
- **staging** environment ← `develop`

Production deploys on every merge to `main`. **Staging does not deploy on every merge to
`develop`** — see below.

## Staging deploys on demand (`pnpm run stage`)

Staging is only worth rebuilding when someone is about to browser-test it. Every service
rebuilding on every merged PR is build minutes and churn spent on a copy nobody is looking at,
and it means the environment moves under you mid-test.

So each `railway.json` carries an `environments.staging` block whose `watchPatterns` list holds
exactly one path:

```json
"environments": {
	"staging": {
		"build": { "watchPatterns": ["deploy/staging-release.txt"] }
	}
}
```

Railway skips a build when nothing in a service's watch patterns changed, so **pushes to
`develop` deploy nothing**. When you are ready:

```bash
git checkout develop && git pull
pnpm run stage              # or: pnpm run stage --dry-run
```

`scripts/stage.mjs` writes a timestamp into `deploy/staging-release.txt`, commits it and pushes
`develop`. That one changed path matches every service's staging watch pattern, so all three
rebuild together from the latest `develop`.

Two things make this work the way it does:

- **The override is per-environment, so production is untouched.** Config-as-code resolves
  environment-specific config above base config *per setting*, so staging replaces
  `watchPatterns` while keeping the base `buildCommand` and `startCommand`. `main` still deploys
  on every merge. The `api` service had no base watch patterns at all — it deployed on every
  push — and now has the staging gate like the rest.
- **The marker has to change content.** Railway does not redeploy on an *empty* commit when
  watch paths are configured; the diff is what gets matched. That is why the script writes a
  timestamp rather than touching the file.

> [!IMPORTANT]
> A skipped deploy is invisible unless you look for it. Railway's deployment list hides skipped
> deploys behind **Show Skipped** — a merge to `develop` that produces no new deployment is the
> gate working, not a broken webhook. Conversely, if a push to `develop` *does* still build
> staging, the override is not being read: check that the service's config-as-code path is set
> (`apps/<app>/railway.json`, or the repo root for `api`) and that the environment is named
> exactly `staging`.

To rebuild one service without a commit, use **Deploy Latest Commit** from the Railway command
palette (`CMD+K`) on that service — it ignores watch patterns.

## Per-service configuration

Each app carries its own `apps/<app>/railway.json` with its build command, start command and
watch patterns. The service's **Root Directory stays `/`** (the repo root) so the pnpm
workspace install resolves, and its **config-as-code path** is set to `apps/<app>/railway.json`.

> [!IMPORTANT]
> The repo-root `railway.json` belongs to `api` — its start command is
> `pnpm --filter api db:migrate && pnpm --filter api start`. A service left on the default
> config path while rooted at `/` will read that file and try to boot the API. Always set the
> config path explicitly for the frontend services.

### Static apps

Built with Vite to `dist/`, served by `apps/central/server/serve.mjs` (`pnpm --filter central
start`), a few lines of Node around `sirv`:

- The SPA fallback replaces Vercel's `/(.*) → /index.html` rewrite. Without it every deep link
  (`/hr/employees`, `/notices/:id`) 404s on refresh. A path with a file extension never falls
  back, so a missing asset is a 404 rather than the app shell.
- **Cache headers.** The app shell (and everything outside `/assets/`) is `no-cache` with an
  ETag, so each load revalidates and a deploy is picked up on the next navigation. Vite's
  content-hashed `/assets/*` are `public, max-age=31536000, immutable`. `sirv-cli`, which served
  `central` until #317's staging check, sent no `Cache-Control` at all, and browsers kept running
  the previous build after a deploy until a manual reload.
- It listens on `0.0.0.0`, which is **required**: binding `localhost` in a container is loopback
  only and Railway returns 502. It reads `PORT`, which Railway injects.
- `sirv` is a regular `dependency`, not a devDependency: the production install prunes
  devDependencies, so a devDependency would be missing at runtime. (Same reason `tsx` and
  `drizzle-kit` are dependencies of `api`.)

### SSR app (`public`)

Vite builds to `.output/` (Nitro), started with `node .output/server/index.mjs`, which honours
`PORT`. Its runtime dependencies are real `dependencies`, so they survive the prod install.

## Builder and Node version

**Every service builds with Railpack, and takes its Node version from `.nvmrc`.** There is no
`NIXPACKS_NODE_VERSION` variable on any service; if you find one, it is a leftover and does
nothing.

The single builder is not tidiness for its own sake. Nixpacks' pinned nixpkgs offers only
18.20.5 / 20.18.1 / 22.11.0, and the repo's floor is `engines.node >= 22.12` — so under Nixpacks
every available version misses. That matters because **pnpm silently skips optional dependencies
whose `engines` do not match the running Node**: nothing fails at install time, and the missing
package resurfaces much later as a `Cannot find native binding` error that points nowhere near
Node. Nixpacks also **fails open** — `NIXPACKS_NODE_VERSION=23` does not error, it falls back to
`nodejs_18` — so each attempted fix looked like it did nothing. That chain cost several deploys
on `public` (#115).

`api` was the last holdout, kept on Nixpacks with `NIXPACKS_NODE_VERSION=22` (→ 22.11.0) because
it runs `tsx` with no Vite build and had never hit this. It moved to Railpack anyway (#116): a
service running below the floor the repo declares is one dependency away from the same silent
skip, and the diagnosis would look exactly as misleading the second time.

> [!IMPORTANT]
> `api`'s start command is `pnpm --filter api db:migrate && pnpm --filter api start`, so its
> build is in front of the migrations. It fails closed — a broken build leaves the previous
> deployment serving and applies nothing — but land builder changes on staging and watch a
> deploy through before promoting to `main`.

Two guards keep the mismatch from being silent again:

- A root `preinstall` script (`scripts/check-node-version.mjs`) refuses to install on a Node
  below `engines.node`, and refuses if `.nvmrc` itself drops below the floor. It runs before
  `node_modules` exists, so it is Node builtins only.
- CI resolves its Node from `.nvmrc` (`node-version-file`) rather than a loose `22`, so a green
  CI run and a Railway build agree on the version.

## Shared brand images

The nine images every frontend uses — logos, favicon, hero, the 404 illustration — live in
`apps/api/assets/` and are served by the `api` service at `/assets/<filename>`. Apps never
reference them by path; they import the URLs from `@mcmec/lib/constants/assets`.

They previously sat in a public Supabase Storage bucket. `api` inherits that job because it is
the only always-on service present in both environments, and keeping **one** origin is the point:
every app shares a single copy and a single browser cache entry, and a logo change is one
commit rather than one per app.

`apps/api/src/assets.ts` reads the directory once at boot into memory (~2 MB) and serves from
there. That is not just a speed trick — a request never carries a caller-supplied path to the
filesystem, so path traversal is unreachable by construction instead of by validation. Responses
carry a content hash as `ETag`, so a client that revalidates anyway gets a 304 rather than 2 MB.

The route sits outside `/api/*` and therefore outside the CORS middleware, deliberately: these
are `<img>` and `<link rel="icon">` loads, which are not CORS-gated and need no origin allowlist.

> [!IMPORTANT]
> `Cache-Control` is `public, max-age=31536000, immutable` — carried over unchanged from the
> Supabase upload. The filenames are **unversioned**, so `immutable` means a browser that has
> `logo512.png` will not ask again for a year. **Changing an image requires a new filename**, in
> `apps/api/assets/` and in `packages/lib/src/constants/assets.ts` together. Overwriting one in
> place looks like it worked — the deploy serves the new bytes, and every returning visitor keeps
> seeing the old one.

`ASSETS_BASE` in `packages/lib/src/constants/assets.ts` is hardcoded to the **production** API
origin, in every environment including local dev. The bytes are identical everywhere, so this
buys one shared cache and adds no build variable a service could be provisioned without. It also
sidesteps a real constraint: `public` could not read such a variable anyway, because its API
origin is deliberately server-side only (`API_URL`, not `VITE_API_URL`). The cost is that staging
loads images from a production host — cosmetic-only if that host is down, and staging is already
non-canonical.

Because of that hardcoding, the staging API's own `/assets/*` is served but never referenced.

`public`'s CSP must therefore allow the API origin in `img-src`. See the caveat under
[Response headers on `public`](#response-headers-on-public).

### Response headers on `public`

The CSP lives in `server/plugins/csp.ts`, set from Nitro's `response` hook so it covers SSR
pages, static assets and errors alike. It was previously configured in
`apps/public/vercel.json`, which **Railway does not read** — a header defined only there would
have disappeared the moment the app was served from Railway. The move dropped `vercel.live` /
`*.vercel.com`, which only Vercel's preview toolbar needed. `csp.ts` is now the only copy.

> [!IMPORTANT]
> The policy must allow `fonts.googleapis.com` in `style-src` and `fonts.gstatic.com` in
> `font-src`. `@mcmec/ui`'s `globals.css` opens with an `@import` of Roboto from Google Fonts,
> and that `@import` survives into the built stylesheet. The original policy allowed neither, so
> the webfont was blocked in production and the site rendered in the fallback stack (#99). A CSP
> rejecting a stylesheet the app itself ships is easy to miss, because nothing fails — the page
> renders, in the wrong font. Self-hosting Roboto would drop both origins and a round trip.

The long-cache rule did **not** move, because Nitro already sends
`public, max-age=31536000, immutable` with an `ETag` on the content-hashed files it emits under
`/assets/`, and withholds it from the unhashed files copied out of `public/` (the Search Console
verification page). That is stricter than the `vercel.json` rule, which matched on
file extension and would have frozen an unhashed image for a year if one were added to `public/`.

The brand images are unaffected by any of this — their headers come from `api`, which serves them
the same way on either host.

## Search indexing

Exactly one origin belongs in search results: `public` in **production**. Everything else —
the whole staging environment, and `central` in production as well as staging — is
`noindex`.

The stakes are higher than ordinary SEO hygiene. This site is the Commission's official channel
for legal notices under P.L. 2025, c.72, and staging serves the same pages from a database that
gets truncated and reloaded during testing. An indexed staging copy could surface a throwaway
notice as though it were the statutory posting. Staging hosts are ordinary publicly-resolvable
subdomains — they have to be, so the session cookie can span them — so nothing about the topology
hides them from a crawler.

### `public`

`server/plugins/robots.ts` sets `X-Robots-Tag: noindex, nofollow` from Nitro's `response` hook,
which covers everything the server emits — SSR pages, static assets, errors — not just routes
that render the shared document head. `server/routes/robots.txt.ts` serves `Disallow: /` in the
same environments. The header is the load-bearing half: `robots.txt` asks crawlers not to
*fetch*, but a URL linked from elsewhere can be indexed without ever being fetched.

`robots.txt` is a route rather than a file in `public/` because a file is baked into the build
and would ship production's crawl rules to staging.

The switch reads `PUBLIC_ENV`, falling back to Railway's injected `RAILWAY_ENVIRONMENT_NAME`, and
asks **"is this production?"** rather than "is this staging?". That direction is deliberate:
asking whether the environment is staging fails open, so a service missing the variable — or an
environment added later under a name nobody thought to check — would be indexed. Asking whether
it is production fails closed, and the worst an unconfigured service can do is decline to be
indexed, which shows up in Search Console instead of silently.

### `central`

`central` carries `<meta name="robots" content="noindex, nofollow">` in `index.html` and a
`public/robots.txt` of `Disallow: /`, in **every** environment — it has no public audience
anywhere. This is not gated on environment, so there is nothing
to configure and nothing to forget.

It gets a meta tag rather than a header; the tag predates `central`'s own server, when
`sirv-cli` could not set response headers. The coverage is equivalent here: the SPA fallback
serves that one document for every path, so every URL a crawler can reach carries the tag. It would not be equivalent on `public`, which serves PDFs and
XML.

### HTTP Basic auth on staging `public`

**Decided against**, for now. It is the only measure that prevents access rather than requesting
good behaviour, but it would sit in front of every reviewer and every form test, and the major
crawlers honour `X-Robots-Tag`. Nothing links to the staging host, so discovery would have to be
deliberate. If a staging URL ever does appear in search results, Basic auth is the escalation —
add it in `server/plugins/`, gated on the same `PUBLIC_ENV` check.

### Verifying

```bash
curl -sI https://staging.middlesexmosquito.org/ | grep -i x-robots-tag
curl -s  https://staging.middlesexmosquito.org/robots.txt
curl -sI https://www.middlesexmosquito.org/ | grep -i x-robots-tag   # must print nothing
curl -s  https://www.middlesexmosquito.org/robots.txt                # must still allow crawling
```

## Environment variables

`VITE_*` variables are **baked in at build time**, not read at runtime. They must be set as
Railway build variables on each frontend service; setting them only at runtime silently ships
a bundle pointing at the wrong API.

| Variable | Services | Notes |
| --- | --- | --- |
| `VITE_API_URL` | central | API origin, build-time |
| `API_URL` | public | server-side only, never exposed to the browser |
| `VITE_CLOUDFLARE_TURNSTILE_SITEKEY` | public | build-time |
| `PUBLIC_ENV` | public | `production` or `staging`, runtime — see [Search indexing](#search-indexing) |

The `api` service additionally needs every frontend origin in `TRUSTED_ORIGINS`, or the
browser calls fail CORS.

> [!IMPORTANT]
> `TRUSTED_ORIGINS` must contain the origins **as actually configured on the services**, not as
> planned. These are compared as exact strings, so a near miss fails closed and silently: the
> app loads, then every API call is blocked by CORS. Read the real hostnames back from Railway
> (`RAILWAY_PUBLIC_DOMAIN`, or the service's custom domains) rather than trusting a doc. This
> already bit once in each environment — the since-retired `website-management` was provisioned as
> `website-management-staging.…` while the origin list carried `website-staging.…`, and again in
> production as `website-management.…` against an origin list carrying `website.…`.

The same hostname has to satisfy two places at once, and only one of them complains when it is
wrong:

1. the **custom domain** on the Railway service,
2. the API's **`TRUSTED_ORIGINS`** — fails closed and silently.

The staging host must also be exactly the production label plus `-staging` (`central` /
`central-staging`): `@mcmec/lib`'s app registry reads the environment off that label to link the
right environment's public site.

## Domains and the session cookie

The session is a single Better Auth cookie that `api` sets and `central` sends back, so **the two
must sit under a shared parent domain**. Railway's generated `*.up.railway.app` hosts cannot do
this — they are distinct sites under the public suffix list, so no cookie can span them, and
`central`'s calls to `api` would arrive without the session.

| Service | production host | staging host |
| --- | --- | --- |
| `central` | `central.middlesexmosquito.org` | `central-staging.middlesexmosquito.org` |
| `api` | `api.middlesexmosquito.org` | `api-staging.middlesexmosquito.org` |
| `public` | `www.middlesexmosquito.org` | `staging.middlesexmosquito.org` |

| Environment | `COOKIE_DOMAIN` | `COOKIE_PREFIX` |
| --- | --- | --- |
| production | `.middlesexmosquito.org` | `mcmec` |
| staging | `.middlesexmosquito.org` | `mcmec-staging` |

`public` is the exception to most of this: it is anonymous, and it forwards form submissions
**server-side** rather than calling the API from the browser, so it never makes a cross-origin
request. It does not need to be in `TRUSTED_ORIGINS`, and it does not need the session cookie.
Its host still lives under the same parent for consistency and TLS convenience.

### `www` and the apex

**`www` is canonical.** Every URL the app declares about itself is built from `SITE_URL` in
`apps/public/src/lib/site.ts` — the `rel="canonical"` link and `og:url` on every page, the JSON-LD
`url`, the `Sitemap:` line of robots.txt, and every `<loc>` in the sitemap, which
`server/routes/sitemap.xml.ts` builds from a list of paths (#257). Changing `SITE_URL` moves them
all. The app must never declare one host while the edge serves another.

`www.middlesexmosquito.org` is the custom domain on the production `public` service. The bare
apex is **not** a Railway domain: its DNS points at the registrar's forwarding service (AWS
addresses, `Server: ip-….ec2.internal`), which 301s `/` to `www` and **404s every other path**
(`/about`, `/sitemap.xml`). This used to be backwards: until #232 the app declared the apex
canonical, so every canonical tag and sitemap `<loc>` named a URL that did not load. Moving the
app to `www` was a change to the repo alone, and it matched what was already being served.

The apex forward is still worth fixing at the registrar. It should keep the path, so that a link
to `https://middlesexmosquito.org/about` lands on `www`'s `/about` instead of a 404. That is a
convenience for old links, not an SEO problem any more, because nothing the site publishes names
the apex.

> [!NOTE]
> Before the cutover the plan was the reverse: apex canonical, served by Railway, with `www`
> 308ing to it. That needs the apex record pointed at Railway (an ALIAS / flattened CNAME) and
> the redirect built. If anyone revives that plan, `SITE_URL` flips back in the same change that makes the apex serve.

`BETTER_AUTH_URL` must match the host actually serving the API. Change it in the same step as
adding the custom domain, never before — pointing it at a domain that does not resolve yet
breaks auth on the host that is currently working.

`COOKIE_PREFIX` is what keeps the two environments apart. Staging hosts are siblings of
production under the same parent, and the cookie is scoped to that parent — so without
distinct prefixes both environments write the same cookie name at the same scope. Signing into
staging would overwrite a production session and vice versa, and each API would receive the
other environment's token and reject it. That surfaces as sporadic unexplained logouts rather
than as an error, which makes it expensive to diagnose.

## Manual steps (dashboard only)

The Railway CLI can create services and set variables, but it **cannot** set the root directory,
the config-as-code path, the deploy branch, or the Serverless toggle — `railway service` only
lists, deletes, links and redeploys. Connecting a service to GitHub additionally requires the
Railway GitHub App, a browser OAuth flow unreachable from the CLI, the MCP server, or a personal
token.

> [!WARNING]
> **Set the config path before, or immediately when, connecting the repo.** Connecting triggers
> a deploy, and a service rooted at `/` with no config path reads the repo-root `railway.json` —
> which belongs to `api` and starts with `pnpm --filter api db:migrate`. A frontend service left
> in that state will run migrations against the environment's database and try to boot a second
> copy of the API.

For each service:

1. Connect the repo `thebigthing313/mcmec-apps`.
2. Root Directory `/`; config-as-code path `apps/<app>/railway.json`.
3. Set the deploy branch: `main` for production, `develop` for staging.
4. Confirm the build variables (the CLI can set these ahead of time). On `public`, that includes
   `PUBLIC_ENV`. Never create `NIXPACKS_NODE_VERSION` — Railpack ignores it and its presence
   invites someone to "fix" a build by changing it.
5. Enable Serverless on `central`, and on `public` in staging only; production `public` stays
   always-on.
6. Add the custom domain and the matching DNS CNAME.
7. Add the new origin to the `api` service's `TRUSTED_ORIGINS` (not needed for `public`).
8. Once the API's own domain resolves, update `BETTER_AUTH_URL` to match and redeploy.

### Bringing services into a second environment

Services are **per-environment**, not project-wide: creating one in `staging` does not create it
in `production`. Railway's mechanism for the second environment is **Sync Environments** — open
the target environment, Sync, pick the source, review the staged changes, approve.

Beware two things the CLI makes look otherwise. `railway add --service <name>` refuses with *"a
service named X already exists in this project"*, because the **name** is project-scoped even
though the instance is not. And `railway variables --service X --environment Y` returns a
resolved variable set — injected `RAILWAY_*` values and all — for an environment where the
service does not exist, so a successful response is **not** evidence that it does. The dashboard
is the authority.

What sync carried, when production was built from staging:

| | Carried |
| --- | --- |
| Repo connection, Root Directory | yes |
| Config-as-code path | yes |
| Deploy branch | yes |
| **Service variables** | **yes — overwriting the target's** |
| Serverless toggle | no |

> [!WARNING]
> **Re-assert every variable after a sync, then rebuild.** The synced services arrived carrying
> staging's `VITE_API_URL`, `API_URL` and `PUBLIC_ENV=staging`. `VITE_*` is inlined at build
> time, so fixing the variable afterwards changes nothing until a rebuild — and the failure is
> invisible from outside: the service builds, deploys, goes green, and serves a working app that
> talks to the **staging** API under the staging cookie prefix. The only way to see it is to read
> the shipped bundle:
>
> ```bash
> curl -s https://<host>/ | grep -oE '/assets/[a-zA-Z0-9_-]+\.js' | head -1   # entry chunk
> curl -s https://<host>/assets/<chunk>.js | grep -c 'api-staging'            # must be 0
> ```
>
> Setting a variable *without* `--skip-deploys` triggers the rebuild that re-bakes it.

Sync also does not carry the Serverless toggle, and the environments differ on purpose: `public`
sleeps on staging and must not in production. Set it per service after a sync.

Finally, a health check on a Serverless service can take longer than a naive timeout allows — a
cold boot plus TLS negotiation exceeded `curl --max-time 12` repeatedly and reported `000` on a
service that was serving `200` perfectly well. Allow tens of seconds before concluding anything
is down.

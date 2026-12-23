// Electric shape auth-proxy.
//
// Electric's HTTP API is private (no public domain). Browsers hit THIS endpoint instead; we
// validate the Better Auth session, set the shape's `table`/`where`/`columns` SERVER-SIDE
// (authorization — the client can never widen it), append ELECTRIC_SECRET, and reverse-proxy
// to Electric. Read rules mirror the old Postgres RLS SELECT policies.

import type { Context, MiddlewareHandler } from "hono";
import { getSessionInfo, type SessionInfo } from "./session";

// Server-injected shape params, or null to DENY the request.
type PolicyResult = { where?: string; columns?: string[] } | null;
type ShapePolicy = (session: SessionInfo | null) => PolicyResult;

// ── policies ─────────────────────────────────────────────────────────────────
const publicAll: ShapePolicy = () => ({});
const authenticated: ShapePolicy = (s) => (s ? {} : null);
const withPermission =
	(perm: string): ShapePolicy =>
	(s) =>
		s?.permissions.includes(perm) ? {} : null;

// Holders of `perm` (or any session when perm is null) see everything; everyone else is
// restricted to `publishedWhere`.
const publishedUnless =
	(perm: string | null, publishedWhere: string): ShapePolicy =>
	(s) => {
		const full = perm ? Boolean(s?.permissions.includes(perm)) : Boolean(s);
		return full ? {} : { where: publishedWhere };
	};

// table -> read policy (mirrors the old RLS SELECT rules)
const POLICIES: Record<string, ShapePolicy> = {
	// fully public lookups + content
	notice_types: publicAll,
	document_types: publicAll,
	insecticides: publicAll,
	meetings: publicAll,
	municipalities: publicAll,
	spray_schedules: publicAll,
	spray_schedule_municipalities: publicAll,
	mosquito_activity_data: publicAll,
	zip_codes: publicAll,
	// published-only for the public; full for any authenticated employee.
	// TODO: confirm the notices published filter (date/is_archived) during Electric wiring;
	// time-varying predicates (notice_date <= current_date) don't auto-update an Electric shape,
	// so is_published is the durable gate for now.
	notices: publishedUnless(null, "is_published = true"),
	documents: publishedUnless(null, "is_published = true"),
	// published + open for everyone; full listing for website managers.
	// The gate is `manage_website`, not `manage_employees`: #134 puts job postings in the
	// `website` domain, and a read rule that disagreed with the write rule would leave the
	// authoring screens able to save a draft they cannot see (#145).
	job_postings: publishedUnless(
		"manage_website",
		"published_at is not null and is_closed = false",
	),
	// staff-only
	employees: authenticated,
	// Every Employee sees the Commission's Holidays on the Calendar; never the public (#302).
	holidays: authenticated,
	// Shown to every Employee alike and never to the public (GLOSSARY.md: Staff Event).
	staff_events: authenticated,
	public_requests: withPermission("manage_website"),
	notice_postings: withPermission("manage_website"),
};

// Client may pass only these (sync cursor state + log mode — can't widen access).
const SAFE_PARAMS = [
	"offset",
	"handle",
	"live",
	"cursor",
	"replica",
	"log",
] as const;

// On-demand collections additionally send `subset__where` / `subset__order_by` /
// `subset__params` to pull slices instead of the whole table. Forwarding them is safe:
// Electric intersects a subset with the shape's own `where` rather than replacing it, so a
// client cannot reach rows the policy excludes. Verified against staging — a shape pinned to
// `status = 'resolved'` returned 0 rows for `subset__where: status = 'new'` even though such
// a row exists, and `subset__where: true = true` still returned only the resolved set.
//
// Without these the collection doesn't fail loudly, it just syncs nothing (a 178-row table
// renders as "0 of 0"), so don't narrow this back without re-checking the on-demand screens.
//
// UPCOMING: Electric is moving shape fetching from GET to POST so subset predicates aren't
// bound by URL length limits. When the client starts sending POST, this proxy needs to:
//   - accept POST on the route (it's GET-only today, see app.ts),
//   - sanitize the request BODY instead of the query string — strip any client-supplied
//     `table`/`where`/`columns`/`secret` and inject the policy's server-side, since the
//     allowlist below only guards the URL,
//   - keep `shapeCacheHeaders` on the POST route too.
// The security property itself still holds either way — Electric intersects the subset with
// the shape's `where` regardless of how the request is framed.
const SAFE_PARAM_PREFIX = "subset__";

// How undici reports a connection that closed before any response arrived.
const DROPPED_CONNECTION_CODES = new Set([
	"UND_ERR_SOCKET",
	"ECONNRESET",
	"EPIPE",
]);

function isDroppedConnection(e: unknown): boolean {
	const cause = e instanceof Error ? e.cause : undefined;
	return (
		cause instanceof Error &&
		"code" in cause &&
		DROPPED_CONNECTION_CODES.has(String(cause.code))
	);
}

// Node reuses connections to Electric, and Electric can close one just as a request goes out on
// it (#331). Reading a shape changes nothing, so a dropped connection is safe to retry, once.
//
// Aborts when the browser leaves, so a live request doesn't stay open at Electric (#339). That
// stops once Electric starts answering: from there @hono/node-server cancels the body itself, and
// would log an error for one that had been aborted.
async function fetchElectric(
	url: URL,
	browserSignal: AbortSignal,
): Promise<Response> {
	browserSignal.throwIfAborted();
	const controller = new AbortController();
	const { signal } = controller;
	const abort = () => controller.abort();
	browserSignal.addEventListener("abort", abort);
	try {
		return await fetch(url, { signal });
	} catch (e) {
		if (!isDroppedConnection(e)) throw e;
		return await fetch(url, { signal });
	} finally {
		browserSignal.removeEventListener("abort", abort);
	}
}

// Sets the cache headers on every answer from the shape route: Electric's, the proxy's own
// refusals, and an uncaught error, which Hono has already turned into a response by the time
// `next()` resolves.
//
// Electric marks its responses cacheable (a catch-up for 60s, the initial snapshot for a week) so
// a CDN can collapse requests. We have no CDN, and in the browser that cache is a bug: a fresh
// page whose catch-up comes from it reaches up-to-date without a row written a moment ago, and a
// record route 404s or an edit form opens on old values (#317).
//
// Vary on Cookie so caches never mix authenticated and anonymous shapes.
export const shapeCacheHeaders: MiddlewareHandler = async (c, next) => {
	await next();
	c.header("cache-control", "private, no-cache");
	c.header("vary", "cookie");
};

export async function shapeProxy(c: Context): Promise<Response> {
	const table = c.req.param("table");
	// Own keys only: a plain lookup also finds what every object inherits, such as `constructor`.
	const policy =
		table && Object.hasOwn(POLICIES, table) ? POLICIES[table] : undefined;
	if (!table || !policy) {
		return c.json({ error: `unknown shape: ${table}` }, 404);
	}

	const session = await getSessionInfo(c.req.raw.headers);
	const resolved = policy(session);
	if (!resolved) return c.json({ error: "forbidden" }, session ? 403 : 401);

	const electricUrl = process.env.ELECTRIC_URL;
	const electricSecret = process.env.ELECTRIC_SECRET;
	if (!electricUrl || !electricSecret) {
		return c.json({ error: "electric not configured" }, 500);
	}

	const origin = new URL("/v1/shape", electricUrl);
	// server-controlled shape definition
	origin.searchParams.set("table", table);
	if (resolved.where) origin.searchParams.set("where", resolved.where);
	if (resolved.columns?.length) {
		origin.searchParams.set("columns", resolved.columns.join(","));
	}
	origin.searchParams.set("secret", electricSecret);
	// client-controlled sync params only
	const incoming = new URL(c.req.url);
	for (const p of SAFE_PARAMS) {
		const v = incoming.searchParams.get(p);
		if (v !== null) origin.searchParams.set(p, v);
	}
	for (const [k, v] of incoming.searchParams) {
		if (k.startsWith(SAFE_PARAM_PREFIX)) origin.searchParams.set(k, v);
	}

	const browserSignal = c.req.raw.signal;
	let electricRes: Response;
	try {
		electricRes = await fetchElectric(origin, browserSignal);
	} catch (e) {
		// Nobody is left to read this answer. 499 is nginx's status for a client that has gone.
		if (browserSignal.aborted) return new Response(null, { status: 499 });
		// The Electric client retries a 5xx with backoff, so the browser recovers from this.
		console.error(`[shapes] Electric request failed for ${table}`, e);
		return c.json({ error: "electric unavailable" }, 502);
	}

	// Stream Electric's response back. Drop encoding/length (undici already decoded the body).
	const headers = new Headers(electricRes.headers);
	headers.delete("content-encoding");
	headers.delete("content-length");

	return new Response(electricRes.body, {
		status: electricRes.status,
		headers,
	});
}

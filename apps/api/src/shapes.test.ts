import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	requestShape,
	resetDatabase,
	sessionWithRoles,
	type TestSession,
} from "./test/helpers";

let employee: TestSession;

beforeEach(async () => {
	employee = await sessionWithRoles([]);
});

afterEach(resetDatabase);

// #317: a browser that reuses a cached catch-up reports a record created a moment ago as missing.
describe("the shape proxy's cache headers", () => {
	it.each([
		["an initial", "public, max-age=604800, s-maxage=3600"],
		["a catch-up", "public, max-age=60, stale-while-revalidate=300"],
		["a live", "public, max-age=5, stale-while-revalidate=5"],
	])("never lets the browser reuse %s response", async (_, electricCache) => {
		const { headers } = await requestShape("staff_events", employee, {
			headers: { "cache-control": electricCache },
		});

		expect(headers.get("cache-control")).toBe("private, no-cache");
	});

	it("never lets the browser reuse an error from Electric", async () => {
		const { headers, status } = await requestShape("staff_events", employee, {
			headers: { "cache-control": "public, max-age=60" },
			status: 409,
		});

		expect(status).toBe(409);
		expect(headers.get("cache-control")).toBe("private, no-cache");
	});

	it("still passes Electric's sync headers through, varied on the session cookie", async () => {
		const { headers } = await requestShape("staff_events", employee, {
			headers: {
				"electric-handle": "123-456",
				"electric-offset": "0_0",
				"electric-schema": '{"id":{"type":"uuid"}}',
				"electric-up-to-date": "",
			},
		});

		expect(headers.get("electric-handle")).toBe("123-456");
		expect(headers.get("electric-offset")).toBe("0_0");
		expect(headers.get("electric-schema")).toBe('{"id":{"type":"uuid"}}');
		expect(headers.has("electric-up-to-date")).toBe(true);
		expect(headers.get("vary")).toMatch(/\bcookie\b/i);
	});
});

/** The error Node's fetch throws when the connection fails with `code`. */
function fetchFailed(code: string): Error {
	return new TypeError("fetch failed", {
		cause: Object.assign(new Error("connection failed"), { code }),
	});
}

// #331: Electric closed a reused connection as a request went out on it.
describe("the shape proxy when Electric can't be reached", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("retries once when the connection drops", async () => {
		const { attempts, status } = await requestShape("staff_events", employee, {
			failures: [fetchFailed("UND_ERR_SOCKET")],
		});

		expect(status).toBe(200);
		expect(attempts).toBe(2);
	});

	it("logs and answers 502, uncached, when the retry drops too", async () => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		const failure = fetchFailed("UND_ERR_SOCKET");
		const { attempts, headers, status } = await requestShape(
			"staff_events",
			employee,
			{ failures: [failure, failure] },
		);

		expect(status).toBe(502);
		expect(attempts).toBe(2);
		expect(headers.get("cache-control")).toBe("private, no-cache");
		expect(log).toHaveBeenCalledWith(expect.any(String), failure);
	});

	it("does not retry when Electric refuses the connection", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { attempts, status } = await requestShape("staff_events", employee, {
			failures: [fetchFailed("ECONNREFUSED")],
		});

		expect(status).toBe(502);
		expect(attempts).toBe(1);
	});
});

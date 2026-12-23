import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendEmail } from "./email";

const mail = { html: "<p>Hi</p>", subject: "Hello", to: "pat@example.com" };

describe("sendEmail", () => {
	const send = vi.fn<typeof fetch>(async () => new Response("{}"));

	beforeEach(() => {
		send.mockClear();
		vi.stubGlobal("fetch", send);
		vi.stubEnv("RESEND_API_KEY", "a-key");
		vi.stubEnv("EMAIL_FROM", "MCMEC <noreply@example.com>");
		vi.stubEnv("RESEND_API_URL", undefined);
	});
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it("sends through Resend", async () => {
		await sendEmail(mail);

		const [url, init] = send.mock.calls[0] ?? [];
		expect(url).toBe("https://api.resend.com/emails");
		expect(new Headers(init?.headers).get("authorization")).toBe(
			"Bearer a-key",
		);
		expect(JSON.parse(String(init?.body))).toEqual({
			...mail,
			from: "MCMEC <noreply@example.com>",
			to: ["pat@example.com"],
		});
	});

	it("sends to RESEND_API_URL when the e2e suite sets it", async () => {
		vi.stubEnv("RESEND_API_URL", "http://localhost:3749");
		await sendEmail(mail);

		expect(send.mock.calls[0]?.[0]).toBe("http://localhost:3749/emails");
	});
});

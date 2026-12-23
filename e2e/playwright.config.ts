import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";
import { isLocal, MAIL_PORT, proxy, target } from "./support/target";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

const API_UPSTREAM = "http://localhost:3743";

/** Set to test servers already running on the e2e ports, skipping the builds. */
const reuseExistingServer = Boolean(process.env.E2E_REUSE);

const server = (
	command: string,
	url: string,
	env: Record<string, string> = {},
) => ({
	command,
	cwd: repoRoot,
	env,
	ignoreHTTPSErrors: true,
	reuseExistingServer,
	timeout: 180_000,
	url,
});

export default defineConfig({
	expect: { timeout: 10_000 },
	forbidOnly: Boolean(process.env.CI),
	outputDir: "./test-results",
	projects: [
		{ name: "setup", teardown: "cleanup", testMatch: "auth.setup.ts" },
		{ name: "cleanup", testMatch: "cleanup.teardown.ts" },
		{ dependencies: ["setup"], name: "e2e" },
	],
	reporter: [["list"], ["html", { open: "never" }]],
	testDir: "./tests",
	timeout: 45_000,
	use: {
		baseURL: target.central,
		// The installed Chrome, so there is no browser to download.
		channel: "chrome",
		// Caddy's local CA is not in Chrome's store. Staging has a real certificate.
		ignoreHTTPSErrors: isLocal,
		locale: "en-US",
		proxy,
		screenshot: "only-on-failure",
		timezoneId: "America/New_York",
		trace: "retain-on-failure",
		viewport: { height: 900, width: 1280 },
	},
	// Production builds, not dev servers: a page that fails only once bundled (two Reacts in the
	// server build, say) looks healthy under `pnpm dev`.
	webServer: isLocal
		? [
				server(
					"pnpm --filter api exec tsx --env-file-if-exists=.env src/index.ts",
					`${API_UPSTREAM}/health`,
					{
						BETTER_AUTH_URL: API_UPSTREAM,
						EMAIL_FROM: "MCMEC <noreply@example.com>",
						PORT: "3743",
						RESEND_API_KEY: "e2e",
						RESEND_API_URL: `http://localhost:${MAIL_PORT}`,
						TRUSTED_ORIGINS: target.central,
					},
				),
				server(
					"pnpm --filter central build && pnpm --filter central start",
					"http://localhost:3744",
					{
						PORT: "3744",
						VITE_API_URL: target.api,
						VITE_ASSETS_ORIGIN: target.api,
					},
				),
				server(
					"pnpm --filter public build && pnpm --filter public start",
					"http://localhost:3748",
					{
						API_URL: API_UPSTREAM,
						PORT: "3748",
						VITE_ASSETS_ORIGIN: target.api,
					},
				),
				server("caddy run --config e2e/Caddyfile", `${target.api}/health`),
			]
		: undefined,
	workers: isLocal ? 3 : 1,
});

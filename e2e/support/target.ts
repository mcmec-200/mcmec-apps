import { fileURLToPath } from "node:url";

/** The five Users of docs/staff-spa-staging-check.md, by what they are for. */
export type Role = "website" | "hr" | "admin" | "norole" | "noemployee";

type Target = {
	api: string;
	central: string;
	public: string;
	emails: Record<Role, string>;
	password: string | undefined;
};

const stagingEmail = (alias: string) =>
	`adriankabigting+staging-${alias}@gmail.com`;

const TARGETS: Record<"local" | "staging", Target> = {
	// Accounts and password come from `pnpm dev:setup` (apps/api/src/dev/setup.ts).
	local: {
		api: "https://localhost:3643",
		central: "https://localhost:3644",
		emails: {
			admin: "users@example.com",
			hr: "hr@example.com",
			noemployee: "noemployee@example.com",
			norole: "staff@example.com",
			website: "website@example.com",
		},
		password: "local-dev-password",
		public: "https://localhost:3648",
	},
	staging: {
		api: "https://api-staging.middlesexmosquito.org",
		central: "https://central-staging.middlesexmosquito.org",
		emails: {
			admin: stagingEmail("admin"),
			hr: stagingEmail("hr"),
			noemployee: stagingEmail("noemployee"),
			norole: stagingEmail("norole"),
			website: stagingEmail("website"),
		},
		password: process.env.E2E_PASSWORD,
		public: "https://staging.middlesexmosquito.org",
	},
};

const name = process.env.E2E_TARGET ?? "local";
if (name !== "local" && name !== "staging") {
	throw new Error(`E2E_TARGET must be "local" or "staging", not "${name}"`);
}

export const isLocal = name === "local";
export const target = TARGETS[name];

/** Node and Chrome both ignore HTTPS_PROXY unless told; the dev VM has no other way out. */
export const proxy = process.env.HTTPS_PROXY
	? { bypass: "localhost,127.0.0.1", server: process.env.HTTPS_PROXY }
	: undefined;

/** Where the local api sends its mail, for the one test that reads it (support/inbox.ts). */
export const MAIL_PORT = 3749;

/** The saved session of one User, written by tests/auth.setup.ts. */
export const sessionFile = (role: Role) =>
	fileURLToPath(new URL(`../.auth/${role}.json`, import.meta.url));

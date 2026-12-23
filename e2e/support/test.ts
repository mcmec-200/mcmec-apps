import {
	test as base,
	expect,
	type Page,
	type Request,
	type Response,
} from "@playwright/test";
import { Records } from "./records";
import { type Role, sessionFile, target } from "./target";

const tableOf = (req: Request) => req.url().match(/\/api\/shapes\/(\w+)/)?.[1];

/** The shape requests a page makes, by table: which data it loads. */
export class Shapes {
	#tables: string[] = [];
	readonly #open = new Set<Request>();

	constructor(page: Page) {
		page.on("request", (req) => {
			const table = tableOf(req);
			if (!table) return;
			this.#tables.push(table);
			this.#open.add(req);
		});
		page.on("requestfinished", (req) => this.#open.delete(req));
		page.on("requestfailed", (req) => this.#open.delete(req));
	}

	/**
	 * Tables with a request still unanswered. A live shape waits about 20 seconds on one request,
	 * so a stream nobody stopped shows here long before it sends another.
	 */
	get open(): string[] {
		return [
			...new Set([...this.#open].map((req) => tableOf(req) ?? "")),
		].sort();
	}

	get tables(): string[] {
		return [...new Set(this.#tables)].sort();
	}

	clear(): void {
		this.#tables = [];
	}

	/** Waits for exactly these tables, then a little longer for one that should not follow. */
	async expectOnly(...expected: string[]): Promise<void> {
		const sorted = expected.sort();
		await expect.poll(() => this.tables).toEqual(sorted);
		await new Promise((resolve) => setTimeout(resolve, 750));
		expect(this.tables).toEqual(sorted);
	}
}

const OWN_ORIGINS = [target.api, target.central, target.public];

export const test = base.extend<{
	records: Records;
	shapes: Shapes;
	noPageErrors: undefined;
}>({
	/**
	 * Fails any test whose page throws, logs an error (React reports a hydration mismatch that
	 * way) or gets a 5xx from us, whatever the test was checking. A refused write or a 404 is
	 * something a test may cause on purpose, so those are left to the test.
	 */
	noPageErrors: [
		async ({ page }, use) => {
			const problems: string[] = [];
			page.on("pageerror", (error) => problems.push(`threw: ${error}`));
			page.on("console", (message) => {
				if (message.type() !== "error") return;
				// The response listener below judges responses.
				if (message.text().startsWith("Failed to load resource")) return;
				// How `central`'s gates refuse; the router logs what they throw.
				if (/^(ForbiddenError|NoEmployeeError):/.test(message.text())) return;
				// Cloudflare's and Google's own scripts are not ours to fix.
				const from = message.location().url;
				if (from && !OWN_ORIGINS.some((origin) => from.startsWith(origin))) {
					return;
				}
				problems.push(`logged: ${message.text()}`);
			});
			page.on("response", (res) => {
				if (
					res.status() >= 500 &&
					OWN_ORIGINS.some((origin) => res.url().startsWith(origin))
				) {
					problems.push(`${res.status()} from ${res.url()}`);
				}
			});
			await use(undefined);
			expect(problems, "errors on the page").toEqual([]);
		},
		{ auto: true },
	],
	// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured argument.
	records: async ({}, use) => {
		const records = new Records();
		await use(records);
		await records.dispose();
	},
	shapes: async ({ page }, use) => use(new Shapes(page)),
});

export { expect };

/** Runs the enclosing `describe`'s tests signed in as this User. */
export const signedInAs = (role: Role) =>
	test.use({ storageState: sessionFile(role) });

/** Opens the sign-in page and signs in, for the tests that are about sessions. */
export async function signIn(page: Page, role: Role): Promise<void> {
	await page.goto(`${target.central}/login`);
	await fillSignIn(page, role);
}

/**
 * Presses a signed-out form's button and returns the api's answer. Deployed, the api limits how
 * fast one address may use each endpoint, so a refusal for that is waited out, once.
 */
export async function submitAuth(
	page: Page,
	button: string,
	path: string,
): Promise<Response> {
	const submit = async () => {
		const answered = page.waitForResponse(
			(res) =>
				res.url().split("?")[0] === `${target.api}${path}` &&
				res.request().method() === "POST",
		);
		await page.getByRole("button", { name: button }).click();
		return answered;
	};
	const res = await submit();
	if (res.status() !== 429) return res;
	const seconds = Number(res.headers()["x-retry-after"] ?? 10);
	await page.waitForTimeout((seconds + 1) * 1000);
	return submit();
}

/** Signs in on the page already open, keeping whatever the tab still holds in memory. */
export async function fillSignIn(page: Page, role: Role): Promise<void> {
	if (!target.password) throw new Error("set E2E_PASSWORD");
	await page.getByLabel("Email").fill(target.emails[role]);
	await page.getByLabel("Password", { exact: true }).fill(target.password);
	await submitAuth(page, "Sign in", "/api/auth/sign-in/email");
	await page.waitForURL((url) => url.pathname !== "/login");
}

/** Picks a day in one of `central`'s date fields. */
export async function pickDate(
	page: Page,
	label: string,
	day: string,
): Promise<void> {
	const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
	// Anchored, so an optional date's "Clear Falls on" button is not a match.
	await page.getByRole("button", { name: new RegExp(`^${label}`) }).click();
	const picker = page.getByRole("dialog");
	await picker.getByLabel("Choose the Year").selectOption(String(year));
	await picker.getByLabel("Choose the Month").selectOption(String(month - 1));
	await picker.locator(`[data-day="${month}/${date}/${year}"]`).click();
	await expect(picker).toBeHidden();
}

/** Deletes the record on a detail page, through the danger zone's confirm. */
export async function deleteFromDangerZone(
	page: Page,
	label: string | RegExp,
): Promise<void> {
	await page.getByRole("button", { name: label }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { exact: true, name: "Delete" })
		.click();
}

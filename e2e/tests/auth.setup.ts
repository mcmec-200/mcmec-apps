import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { Records } from "../support/records";
import { type Role, sessionFile } from "../support/target";
import { signIn, test } from "../support/test";

const ROLES: Role[] = ["website", "hr", "admin", "norole", "noemployee"];

for (const role of ROLES) {
	test(`sign in as ${role}`, async ({ page }) => {
		await signIn(page, role);
		await mkdir(dirname(sessionFile(role)), { recursive: true });
		await page.context().storageState({ path: sessionFile(role) });
	});
}

test("clear records an interrupted run left", async () => {
	const records = new Records();
	await records.sweep();
	await records.dispose();
});

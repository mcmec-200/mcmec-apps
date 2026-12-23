import { test } from "@playwright/test";
import { Records } from "../support/records";

test("delete every record the suite wrote", async () => {
	const records = new Records();
	await records.sweep();
	await records.dispose();
});

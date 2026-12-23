/** Step 4 of every section: the data-leak path on a shared workstation. */
import { expect, fillSignIn, signIn, test } from "../support/test";

test("signing out stops one User's data before the next signs in", async ({
	page,
	shapes,
}) => {
	// Tables the Portal never reads, so the next User has no reason to ask for them.
	const documents = ["document_types", "documents"];
	await signIn(page, "website");
	await page.goto("/website-management/documents");
	await expect
		.poll(() => shapes.open)
		.toEqual(expect.arrayContaining(documents));

	await page.locator("[data-sidebar=footer] [aria-haspopup=menu]").click();
	await page.getByRole("menuitem", { name: "Log out" }).click();
	await expect(page).toHaveURL(/\/login/);
	await expect.poll(() => shapes.open, "still open after sign-out").toEqual([]);
	shapes.clear();

	// No `goto` from here on: a page load would drop whatever the tab still holds in memory.
	await fillSignIn(page, "admin");
	await expect
		.poll(() => shapes.open)
		.toEqual(expect.arrayContaining(["employees", "staff_events"]));
	for (const table of documents) {
		expect(shapes.tables, "asked for by the next User").not.toContain(table);
	}
	await expect(page.locator("[data-sidebar=footer]")).not.toContainText(
		/Website/,
	);
});

/** HR step 6 of docs/staff-spa-staging-check.md, and step 8's `updated_at` for this table. */
import { dayLongPadded, HR_YEAR } from "../support/dates";
import { PREFIX } from "../support/records";
import {
	deleteFromDangerZone,
	expect,
	pickDate,
	signedInAs,
	test,
} from "../support/test";

signedInAs("hr");

test("a Holiday can be added, edited and deleted", async ({
	page,
	records,
}) => {
	const name = `${PREFIX} Added Holiday`;
	const observed = `${HR_YEAR}-07-03`;
	const fallsOn = `${HR_YEAR}-07-04`;

	await page.goto("/hr/holidays/create");
	await page.getByLabel("Name").fill(name);
	await pickDate(page, "Observed", observed);
	await pickDate(page, "Falls on", fallsOn);
	await page.getByRole("button", { name: "Add Holiday" }).click();
	await page.waitForURL((url) => !url.pathname.endsWith("/create"));

	// The ‹ year › stepper reaches it from this year.
	await page.goto(`/hr/holidays?year=${HR_YEAR - 1}`);
	const list = page.getByRole("table", { name: "Holidays" });
	await page.getByRole("button", { name: `Next year, ${HR_YEAR}` }).click();
	await list.getByRole("link", { name }).click();
	await expect(page.getByRole("heading", { name })).toBeVisible();
	await expect(page.getByText(dayLongPadded(observed))).toBeVisible();
	await expect(page.getByText(dayLongPadded(fallsOn))).toBeVisible();

	const renamed = `${PREFIX} Renamed Holiday`;
	await page.getByRole("link", { name: "Edit" }).click();
	await page.getByLabel("Name").fill(renamed);
	await page.getByRole("button", { name: "Clear Falls on" }).click();
	await page.getByRole("button", { name: /^(Update|Save)/ }).click();
	await expect(page.getByRole("heading", { name: renamed })).toBeVisible();
	await expect(page.getByText("The day it is observed")).toBeVisible();

	// `updated_at` moves on an edit: the trigger is attached to the table.
	const row = (await records.rows("holidays", "hr")).find(
		(holiday) => holiday.name === renamed,
	);
	expect(row?.falls_on).toBeNull();
	expect(Date.parse(row?.updated_at ?? "")).toBeGreaterThan(
		Date.parse(row?.created_at ?? ""),
	);

	await deleteFromDangerZone(page, "Delete Holiday");
	await expect(page).toHaveURL(new RegExp(`/hr/holidays\\?.*${HR_YEAR}`));
	await expect(
		page.getByText(`No Holidays entered for ${HR_YEAR}`),
	).toBeVisible();
	await expect
		.poll(async () =>
			(await records.rows("holidays", "hr")).some((h) => h.name === renamed),
		)
		.toBe(false);
});

test("a second Holiday on a taken day is refused under Observed", async ({
	page,
	records,
}) => {
	const day = `${HR_YEAR}-09-05`;
	await records.create("holidays", "employees.createHoliday", {
		falls_on: null,
		name: `${PREFIX} First Holiday`,
		observed_on: day,
	});

	const second = `${PREFIX} Second Holiday`;
	await page.goto("/hr/holidays/create");
	await page.getByLabel("Name").fill(second);
	await pickDate(page, "Observed", day);
	await page.getByRole("button", { name: "Add Holiday" }).click();

	await expect(
		page
			.locator("[data-slot=field]")
			.filter({ has: page.getByLabel("Observed") })
			.getByText(/There is already a Holiday on/),
	).toBeVisible();
	await expect(page).toHaveURL(/\/hr\/holidays\/create$/);
	const names = (await records.rows("holidays", "hr")).map((h) => h.name);
	expect(names).not.toContain(second);
});

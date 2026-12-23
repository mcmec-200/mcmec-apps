/** HR step 7 of docs/staff-spa-staging-check.md, and step 8's `updated_at` for this table. */
import { HR_YEAR } from "../support/dates";
import { PREFIX } from "../support/records";
import {
	deleteFromDangerZone,
	expect,
	pickDate,
	signedInAs,
	test,
} from "../support/test";

signedInAs("hr");

test("a timed Staff Event is checked, then added and deleted", async ({
	page,
}) => {
	const title = `${PREFIX} Timed event`;
	await page.goto("/hr/staff-events/create");
	await page.getByLabel("Title").fill(title);
	await pickDate(page, "Date", `${HR_YEAR}-03-14`);
	await page.getByLabel("Start time").fill("13:00");
	await page.getByLabel("End time").fill("09:00");
	const add = page.getByRole("button", { name: "Add Staff Event" });
	await add.click();
	const refusal = page.getByText(/end time has to be after the start time/);
	await expect(refusal).toBeVisible();

	await page.getByLabel("End time").fill("15:00");
	await expect(refusal).toBeHidden();
	await add.click();
	await expect(page.getByRole("heading", { name: title })).toBeVisible();
	await expect(page.getByText("1:00 PM – 3:00 PM")).toBeVisible();

	await deleteFromDangerZone(page, "Delete Staff Event");
	await expect(page).toHaveURL(/\/hr\/staff-events(\?|$)/);
	await expect(page.getByRole("link", { name: title })).toHaveCount(0);
});

test("an all-day Staff Event over several days is checked, then added", async ({
	page,
}) => {
	const title = `${PREFIX} All-day event`;
	await page.goto("/hr/staff-events/create");
	await page.getByLabel("Title").fill(title);
	await pickDate(page, "Date", `${HR_YEAR}-03-20`);
	await pickDate(page, "End date", `${HR_YEAR}-03-18`);
	await page.getByLabel("All day").click();
	const add = page.getByRole("button", { name: "Add Staff Event" });
	await add.click();
	await expect(
		page.getByText("The end date can't be before the start date."),
	).toBeVisible();

	await pickDate(page, "End date", `${HR_YEAR}-03-22`);
	await add.click();
	await expect(page.getByRole("heading", { name: title })).toBeVisible();
	await expect(page.getByText(/· All day$/)).toBeVisible();
});

test("a Staff Event is cancelled, reinstated, and saved and cancelled together", async ({
	page,
	records,
}) => {
	const title = `${PREFIX} Lifecycle event`;
	const id = await records.create(
		"staff_events",
		"employees.createStaffEvent",
		{
			description: null,
			end_time: null,
			ends_on: null,
			location: null,
			start_time: "10:00",
			starts_on: `${HR_YEAR}-04-10`,
			title,
			url: null,
		},
	);
	const status = page.locator("[data-slot=badge]", { hasText: "Cancelled" });

	await page.goto("/hr/staff-events");
	await page.getByPlaceholder("Search Staff Events").fill(title);
	await page.getByRole("button", { name: `Actions for ${title}` }).click();
	await page.getByRole("menuitem", { name: "Cancel Event" }).click();
	await expect(status).toBeVisible();

	await page.getByRole("link", { name: title }).click();
	await page.getByRole("button", { name: "Reinstate" }).click();
	await expect(status).toHaveCount(0);

	await page.getByRole("link", { name: "Edit" }).click();
	const location = `${PREFIX} Garage`;
	await page.getByLabel("Location").fill(location);
	const both = page.waitForRequest(/\/api\/commands$/);
	await page.getByRole("button", { name: "Save and Cancel Event" }).click();
	expect((await both).postDataJSON().intents).toEqual([
		"employees.updateStaffEventDetails",
		"employees.cancelStaffEvent",
	]);

	await expect
		.poll(async () => {
			const rows = await records.rows("staff_events", "hr");
			const row = rows.find((event) => event.id === id);
			return {
				// Postgres's own text for a boolean.
				cancelled: row?.is_cancelled?.startsWith("t"),
				location: row?.location,
				touched:
					Date.parse(row?.updated_at ?? "") > Date.parse(row?.created_at ?? ""),
			};
		})
		.toEqual({ cancelled: true, location, touched: true });
});

test("a Staff Event's page opens on a hard load straight after it is added or edited", async ({
	page,
}) => {
	// The browser answered the load from its cache (#317). Two things turn that cache off: a
	// `page.route`, so there is none here, and a certificate Chrome doesn't trust, which Caddy's is.
	// Locally, then, only the header below can fail; on staging the page itself can.
	const title = `${PREFIX} Just added`;
	const saved = () =>
		page.waitForResponse(
			(res) => /\/api\/commands$/.test(res.url()) && res.ok(),
		);
	// Two loads, so the cache would hold the table from before the event, up to date and all.
	await page.goto("/hr/staff-events");
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	await page.goto("/hr/staff-events/create");
	await page.getByLabel("Title").fill(title);
	await pickDate(page, "Date", `${HR_YEAR}-05-12`);
	await page.getByLabel("All day").click();
	const added = saved();
	await page.getByRole("button", { name: "Add Staff Event" }).click();
	await added;
	await page.waitForURL((url) => !url.pathname.endsWith("/create"));
	const shape = page.waitForResponse(/\/api\/shapes\/staff_events/);
	await page.reload();
	expect((await shape).headers()["cache-control"]).toBe("private, no-cache");
	await expect(page.getByRole("heading", { name: title })).toBeVisible();

	// The same stale read would open the form on the old title, and saving would put it back.
	const renamed = `${PREFIX} Just renamed`;
	const detail = page.url();
	await page.getByRole("link", { name: "Edit" }).click();
	await page.getByLabel("Title").fill(renamed);
	const updated = saved();
	await page
		.getByRole("button", { name: /^(Update|Save)(?!.*Cancel)/ })
		.click();
	await updated;
	await page.goto(`${detail}/edit`);
	await expect(page.getByLabel("Title")).toHaveValue(renamed);
});

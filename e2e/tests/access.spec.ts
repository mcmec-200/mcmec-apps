/** Steps 1, 2, 3 and 5 of each App's section in docs/staff-spa-staging-check.md. */
import type { Role } from "../support/target";
import { expect, signedInAs, test } from "../support/test";

const APPS: {
	name: string;
	home: string;
	holder: Role;
	other: Role;
	homeTables: string[];
	/** Screens inside the App, each with the tables a deep link to it loads. */
	screens: Record<string, string[]>;
}[] = [
	{
		holder: "website",
		home: "/website-management",
		homeTables: [
			"documents",
			"employees",
			"insecticides",
			"job_postings",
			"meetings",
			"notices",
			"public_requests",
			"spray_schedules",
		],
		name: "Website Management",
		other: "hr",
		screens: {
			"/website-management/notices": ["employees", "notice_types", "notices"],
			"/website-management/spray-missions": [
				"employees",
				"insecticides",
				"municipalities",
				"spray_schedule_municipalities",
				"spray_schedules",
			],
		},
	},
	{
		holder: "hr",
		home: "/hr",
		homeTables: ["employees"],
		name: "HR",
		other: "admin",
		screens: {
			"/hr/employees": ["employees"],
			"/hr/holidays": ["employees", "holidays"],
			"/hr/staff-events": ["employees", "staff_events"],
		},
	},
	{
		holder: "admin",
		home: "/admin",
		homeTables: ["employees"],
		name: "Admin",
		other: "hr",
		screens: { "/admin/users": ["employees"] },
	},
];

for (const app of APPS) {
	test.describe(app.name, () => {
		test.describe("with its App Role", () => {
			signedInAs(app.holder);

			test("opens, and loads only its own tables", async ({ page, shapes }) => {
				await page.goto(app.home);
				await expect(
					page.getByRole("navigation", { name: `${app.name} sections` }),
				).toBeVisible();
				await shapes.expectOnly(...app.homeTables);
			});

			for (const [screen, tables] of Object.entries(app.screens)) {
				test(`${screen} survives a hard refresh`, async ({ page, shapes }) => {
					await page.goto(screen);
					await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
					await shapes.expectOnly(...tables);
					await page.reload();
					await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
					await expect(page).toHaveURL(new RegExp(`${screen}(\\?|$)`));
				});
			}
		});

		test.describe("with another App Role", () => {
			signedInAs(app.other);

			for (const screen of Object.keys(app.screens)) {
				test(`${screen} is refused, keeps its URL and loads no table`, async ({
					page,
					shapes,
				}) => {
					await page.goto(screen);
					await expect(
						page.getByRole("heading", {
							name: `You do not have access to ${app.name}`,
						}),
					).toBeVisible();
					await expect(page).toHaveURL(new RegExp(`${screen}(\\?|$)`));
					await shapes.expectOnly("employees");
				});
			}
		});

		test.describe("with no linked Employee", () => {
			signedInAs("noemployee");

			test("shows the full-page refusal and loads nothing", async ({
				page,
				shapes,
			}) => {
				await page.goto(app.home);
				await expect(
					page.getByRole("heading", {
						name: "Your account is not linked to an employee record",
					}),
				).toBeVisible();
				await shapes.expectOnly();
			});
		});
	});
}

test.describe("Self Service Portal", () => {
	test.describe("with no App Role", () => {
		signedInAs("norole");

		test("loads the Calendar's tables, and Notices' only once opened", async ({
			page,
			shapes,
		}) => {
			const calendar = [
				"employees",
				"holidays",
				"meetings",
				"spray_schedules",
				"staff_events",
			];
			await page.goto("/");
			await shapes.expectOnly(...calendar);
			await page
				.getByRole("navigation", { name: "Self Service Portal sections" })
				.getByRole("link", { name: "Notices" })
				.click();
			await expect(page).toHaveURL(/\/notices/);
			await shapes.expectOnly(...calendar, "notice_types", "notices");
		});

		test("names the Self Service Portal without offering a switcher", async ({
			page,
		}) => {
			await page.goto("/");
			const header = page.locator("[data-sidebar=header]");
			await expect(header).toContainText("Self Service Portal");
			await expect(header.locator("[aria-haspopup=menu]")).toHaveCount(0);
		});

		test("loads only Holidays when the schedule is opened directly", async ({
			page,
			shapes,
		}) => {
			await page.goto("/holidays");
			await shapes.expectOnly("employees", "holidays");
		});

		test("survives a hard refresh on Notices", async ({ page }) => {
			await page.goto("/notices");
			await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
			await page.reload();
			await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
			await expect(page).toHaveURL(/\/notices/);
		});
	});

	test.describe("with no linked Employee", () => {
		signedInAs("noemployee");

		test("shows the full-page refusal and loads nothing", async ({
			page,
			shapes,
		}) => {
			await page.goto("/");
			await expect(
				page.getByRole("heading", {
					name: "Your account is not linked to an employee record",
				}),
			).toBeVisible();
			await shapes.expectOnly();
		});
	});
});

test("a signed-out deep link goes to sign-in and comes back", async ({
	page,
	shapes,
}) => {
	await page.goto("/hr/holidays");
	await expect(page).toHaveURL(/\/login\?redirect=%2Fhr%2Fholidays/);
	await shapes.expectOnly();
});

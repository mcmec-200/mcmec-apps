/** The Calendar section (steps 6 to 11) of docs/staff-spa-staging-check.md. */
import type { Page } from "@playwright/test";
import {
	addDays,
	CALENDAR_YEAR,
	dayLong,
	dayShort,
	EMPTY_YEAR,
	firstWeekday,
	today,
} from "../support/dates";
import { PREFIX, type Records } from "../support/records";
import { expect, signedInAs, test } from "../support/test";

// An Employee with no App Role: what everyone sees.
signedInAs("norole");

const staffEvent = (
	records: Records,
	fields: { starts_on: string; title: string } & Record<string, unknown>,
) =>
	records.create("staff_events", "employees.createStaffEvent", {
		description: null,
		end_time: null,
		ends_on: null,
		location: null,
		start_time: null,
		url: null,
		...fields,
	});

async function sprayMission(
	records: Records,
	fields: { area_description: string; mission_date: string } & Record<
		string,
		unknown
	>,
) {
	const [insecticide] = await records.rows("insecticides", "website");
	return records.create("spray_schedules", "website.createSprayMission", {
		end_time: "22:00",
		insecticide_id: insecticide?.id,
		map_url: null,
		municipality_ids: [],
		rain_date: null,
		start_time: "19:00",
		...fields,
	});
}

/** An item's button; its name is the item's whole description. */
const item = (page: Page, text: string) =>
	page.getByRole("main").getByRole("button", { name: text });

const openCalendar = (page: Page, month: string, view?: "agenda") =>
	page.goto(`/calendar?month=${month}${view ? `&view=${view}` : ""}`);

test("the Upcoming card lists what is next, in Calendar order", async ({
	page,
	records,
}) => {
	const tomorrow = addDays(today, 1);
	const off = `${PREFIX} Called off`;
	const timed = `${PREFIX} Tomorrow evening`;
	const mission = `${PREFIX} Rained out`;
	const cancelled = await staffEvent(records, { starts_on: today, title: off });
	await records.act("staff_events", "employees.cancelStaffEvent", cancelled);
	await staffEvent(records, {
		start_time: "19:00",
		starts_on: tomorrow,
		title: timed,
	});
	const delayed = await sprayMission(records, {
		area_description: mission,
		mission_date: today,
		rain_date: tomorrow,
	});
	await records.act("spray_schedules", "website.delaySprayMission", delayed);

	await page.goto("/");
	await expect(item(page, off)).toContainText("Cancelled");
	await expect(item(page, off).getByText(off, { exact: true })).toHaveCSS(
		"text-decoration-line",
		"line-through",
	);
	await expect(item(page, timed)).toContainText("Tomorrow · 7pm");
	// Only its rain date: the day it was put off from is not coming up.
	await expect(item(page, mission)).toHaveCount(1);
	await expect(item(page, mission)).toContainText("Rain date");
	const rows = page
		.getByRole("main")
		.getByRole("listitem")
		.filter({ has: page.locator("button[aria-haspopup=dialog]") });
	expect(await rows.count()).toBeLessThanOrEqual(5);

	await page.getByRole("link", { name: /Open Calendar/ }).click();
	await expect(page).toHaveURL(/\/calendar/);
});

test("the month grid draws bars across weeks, times and overflow", async ({
	page,
	records,
}) => {
	const month = `${CALENDAR_YEAR}-03`;
	const friday = firstWeekday(`${month}-08`, 5);
	const long = `${PREFIX} Over a weekend`;
	await staffEvent(records, {
		ends_on: addDays(friday, 3),
		starts_on: friday,
		title: long,
	});
	const timed = `${PREFIX} At one`;
	const timedDay = addDays(friday, 5);
	await staffEvent(records, {
		start_time: "13:00",
		starts_on: timedDay,
		title: timed,
	});
	const busy = addDays(friday, 12);
	for (const n of [1, 2, 3, 4]) {
		await staffEvent(records, {
			starts_on: busy,
			title: `${PREFIX} Busy ${n}`,
		});
	}

	await openCalendar(page, month);
	await expect(page.getByRole("columnheader").first()).toContainText("Sunday");

	// Friday and Saturday, then Sunday and Monday on the next row, squared off where they meet.
	const bars = item(page, long);
	await expect(bars).toHaveCount(2);
	await expect(bars.first()).toHaveAttribute("data-continues-after", "true");
	await expect(bars.first()).toHaveAttribute("data-span", "2");
	await expect(bars.last()).toHaveAttribute("data-continues-before", "true");
	await expect(bars.last()).toHaveAttribute("data-span", "2");

	await expect(item(page, timed)).toContainText("1pm");
	// In the cell of its own day, not the one before.
	await expect(
		page
			.getByRole("cell")
			.filter({ has: page.getByRole("button", { name: timed }) }),
	).toContainText(dayLong(timedDay));

	await page
		.getByRole("button", { name: `+1 more on ${dayLong(busy)}` })
		.click();
	const day = page.getByRole("dialog");
	for (const n of [1, 2, 3, 4]) {
		await expect(day.getByText(`${PREFIX} Busy ${n}`)).toBeVisible();
	}
});

test("the month moves with the buttons and stays in the URL", async ({
	page,
}) => {
	await openCalendar(page, `${CALENDAR_YEAR}-03`);
	const heading = page.getByRole("heading", { level: 2 });
	await page.getByRole("link", { name: /^Next month/ }).click();
	await expect(page).toHaveURL(new RegExp(`month=${CALENDAR_YEAR}-04`));
	await expect(heading).toHaveText(`April ${CALENDAR_YEAR}`);
	await page.getByRole("link", { name: /^Previous month/ }).click();
	await expect(page).toHaveURL(new RegExp(`month=${CALENDAR_YEAR}-03`));
	await page.getByRole("link", { exact: true, name: "Today" }).click();
	await expect(page).not.toHaveURL(/month=/);
	await expect(page.locator("[aria-current=date]")).toContainText(
		dayLong(today),
	);
});

test("the agenda says each item's status in words", async ({
	page,
	records,
}) => {
	const month = `${CALENDAR_YEAR}-05`;
	const long = `${PREFIX} Three days`;
	await staffEvent(records, {
		ends_on: `${month}-04`,
		starts_on: `${month}-02`,
		title: long,
	});
	const off = `${PREFIX} Cancelled event`;
	const offId = await staffEvent(records, {
		starts_on: `${month}-09`,
		title: off,
	});
	await records.act("staff_events", "employees.cancelStaffEvent", offId);
	const delayed = `${PREFIX} Delayed mission`;
	const delayedId = await sprayMission(records, {
		area_description: delayed,
		mission_date: `${month}-14`,
		rain_date: `${month}-16`,
	});
	await records.act("spray_schedules", "website.delaySprayMission", delayedId);
	const done = `${PREFIX} Finished mission`;
	const doneId = await sprayMission(records, {
		area_description: done,
		mission_date: `${month}-20`,
	});
	await records.act("spray_schedules", "website.completeSprayMission", doneId);

	await openCalendar(page, month, "agenda");
	// `ol > li` is a day; the items in it are a list of their own.
	const day = (iso: string) =>
		page
			.locator("main ol > li")
			.filter({ has: page.getByRole("heading", { name: dayShort(iso) }) });

	await expect(item(page, long)).toHaveCount(1);
	await expect(day(`${month}-02`)).toContainText(long);
	await expect(day(`${month}-09`)).toContainText("Cancelled");
	await expect(day(`${month}-14`)).toContainText("Delayed");
	await expect(day(`${month}-14`)).toContainText(
		`Moved to its rain date, ${dayShort(`${month}-16`)}.`,
	);
	const rain = day(`${month}-16`).getByRole("button");
	await expect(rain).toContainText("Rain date");
	await expect(rain).toHaveCSS("border-style", "dashed");
	await expect(day(`${month}-20`)).toContainText("Completed");
});

test("the keyboard reaches an item, opens it and comes back", async ({
	page,
	records,
}) => {
	const month = `${CALENDAR_YEAR}-06`;
	const title = `${PREFIX} By keyboard`;
	await staffEvent(records, { starts_on: `${month}-11`, title });
	await openCalendar(page, month);
	const target = item(page, title);
	await expect(target).toBeVisible();

	await page.getByRole("link", { exact: true, name: "Today" }).focus();
	for (let presses = 0; presses < 15; presses++) {
		await page.keyboard.press("Tab");
		if (await target.evaluate((el) => el === document.activeElement)) break;
	}
	await expect(target).toBeFocused();
	await page.keyboard.press("Enter");
	const popover = page.getByRole("dialog");
	await expect(popover).toContainText(title);
	await page.keyboard.press("Escape");
	await expect(popover).toBeHidden();
	await expect(target).toBeFocused();
});

test("popovers carry what each source knows", async ({ page, records }) => {
	const month = `${CALENDAR_YEAR}-08`;
	const meeting = `${PREFIX} Meeting`;
	const meetingId = await records.create("meetings", "website.createMeeting", {
		location: "Board room",
		meeting_at: `${month}-07T23:00:00Z`,
		minutes_url: null,
		name: meeting,
		notes: null,
		notice_url: null,
	});
	const holiday = `${PREFIX} Observed early`;
	await records.create("holidays", "employees.createHoliday", {
		falls_on: `${month}-15`,
		name: holiday,
		observed_on: `${month}-14`,
	});
	const mission = `${PREFIX} Mapped mission`;
	await sprayMission(records, {
		area_description: mission,
		map_url: "https://example.com/map",
		mission_date: `${month}-21`,
	});
	await openCalendar(page, month);
	const popover = page.getByRole("dialog");

	await item(page, holiday).click();
	await expect(popover).toContainText(
		`Falls on ${dayShort(`${month}-15`)}; offices close on the observed day.`,
	);
	await page.keyboard.press("Escape");

	await item(page, mission).click();
	await expect(popover.getByRole("link")).toHaveCount(1);
	await expect(popover.getByRole("link")).toHaveAttribute(
		"href",
		"https://example.com/map",
	);
	await page.keyboard.press("Escape");

	// 23:00 UTC in August is 7pm in Edison.
	await expect(item(page, meeting)).toContainText("7pm");
	await item(page, meeting).click();
	await popover.getByRole("link", { name: "Open meeting" }).click();
	await expect(page).toHaveURL(new RegExp(`/meetings/${meetingId}`));
	await expect(page.getByRole("heading", { name: meeting })).toBeVisible();
});

test("the Holiday Schedule reads a year at a time", async ({
	page,
	records,
}) => {
	const observed = `${CALENDAR_YEAR}-10-12`;
	const name = `${PREFIX} Scheduled Holiday`;
	await records.create("holidays", "employees.createHoliday", {
		falls_on: null,
		name,
		observed_on: observed,
	});
	await page.goto(`/holidays?year=${CALENDAR_YEAR}`);
	await expect(page.getByRole("row").filter({ hasText: name })).toContainText(
		dayLong(observed),
	);
	await expect(page.locator("caption")).toHaveText(
		new RegExp(`^\\d+ Holidays? in ${CALENDAR_YEAR}$`),
	);
	await page.getByRole("button", { name: `Next year, ${EMPTY_YEAR}` }).click();
	await expect(page).toHaveURL(new RegExp(`year=${EMPTY_YEAR}`));
	await expect(
		page.getByText(`No Holidays entered for ${EMPTY_YEAR} yet.`),
	).toBeVisible();
	await expect(
		page.getByText(
			"HR adds a year's Holidays once the Commission adopts them.",
		),
	).toBeVisible();
});

test("the Holiday Schedule mutes what is past and badges what is next", async ({
	page,
	records,
}) => {
	const holiday = async (name: string, observed_on: string) => {
		await records.create("holidays", "employees.createHoliday", {
			falls_on: null,
			name: `${PREFIX} ${name}`,
			observed_on,
		});
		return page.getByRole("row").filter({ hasText: `${PREFIX} ${name}` });
	};
	const past = await holiday("Past", `${CALENDAR_YEAR}-10-12`);
	const next = await holiday("Coming up", `${CALENDAR_YEAR}-11-11`);
	const later = await holiday("Later", `${CALENDAR_YEAR}-12-25`);

	// The page asks the browser what today is, so today can be in a year with no real Holidays.
	await page.clock.setFixedTime(new Date(`${CALENDAR_YEAR}-10-15T16:00:00Z`));
	await page.goto("/holidays");
	await expect(next.getByText("Next", { exact: true })).toBeVisible();
	await expect(page.getByText("Next", { exact: true })).toHaveCount(1);
	const color = (row: typeof past) =>
		row.evaluate((el) => getComputedStyle(el).color);
	expect(await color(later)).toBe(await color(next));
	expect(await color(past)).not.toBe(await color(next));
});

test.describe("as HR", () => {
	signedInAs("hr");

	test("a day reads the same on the card, the Calendar and in HR", async ({
		page,
		records,
	}) => {
		const day = addDays(today, 1);
		const title = `${PREFIX} Same day everywhere`;
		const id = await staffEvent(records, { starts_on: day, title });

		await page.goto("/");
		await expect(item(page, title)).toContainText("Tomorrow");

		await openCalendar(page, day.slice(0, 7), "agenda");
		await expect(
			page
				.locator("main ol > li")
				.filter({ has: page.getByRole("heading", { name: dayShort(day) }) }),
		).toContainText(title);

		await page.goto(`/hr/staff-events/${id}`);
		await expect(
			page.getByText(`${dayShort(day)}, ${day.slice(0, 4)} · All day`),
		).toBeVisible();
	});
});

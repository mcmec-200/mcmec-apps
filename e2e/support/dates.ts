/**
 * Days as `YYYY-MM-DD` text, as the `date` columns hold them, and worked out in UTC so that no
 * zone can move one.
 */
const format = (day: string, options: Intl.DateTimeFormatOptions) =>
	new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
		...options,
		timeZone: "UTC",
	});

/** Today in Edison, which is what `central` calls today. */
export const today = new Intl.DateTimeFormat("en-CA", {
	timeZone: "America/New_York",
}).format(new Date());

export function addDays(day: string, days: number): string {
	const date = new Date(`${day}T00:00:00Z`);
	date.setUTCDate(date.getUTCDate() + days);
	return date.toISOString().slice(0, 10);
}

/** "Wednesday, October 21, 2026" */
export const dayLong = (day: string) =>
	format(day, {
		day: "numeric",
		month: "long",
		weekday: "long",
		year: "numeric",
	});

/** "Friday, July 03, 2026", as HR's detail pages write it. */
export const dayLongPadded = (day: string) =>
	format(day, {
		day: "2-digit",
		month: "long",
		weekday: "long",
		year: "numeric",
	});

/** "Wed, Oct 21" */
export const dayShort = (day: string) =>
	format(day, { day: "numeric", month: "short", weekday: "short" });

/** The first `weekday` (0 is Sunday) on or after a day. */
export function firstWeekday(day: string, weekday: number): string {
	const from = new Date(`${day}T00:00:00Z`).getUTCDay();
	return addDays(day, (weekday - from + 7) % 7);
}

/**
 * Years no real record is in, so the suite's own are alone there. HR's specs and the Calendar's
 * run at the same time, so each has its own. The date picker reaches five years ahead.
 */
const thisYear = Number(today.slice(0, 4));
export const HR_YEAR = thisYear + 3;
export const CALENDAR_YEAR = thisYear + 4;
export const EMPTY_YEAR = thisYear + 5;

/** The public site: every page is rendered on the server, and then works in the browser. */
import { isLocal, target } from "../support/target";
import { expect, test } from "../support/test";

test.use({ baseURL: target.public });

const PAGES = [
	"/",
	"/about/leadership",
	"/about/mission",
	"/contact/adult-mosquito-requests",
	"/contact/contact-us",
	"/contact/mosquitofish-requests",
	"/contact/service-request",
	"/contact/water-management-requests",
	"/job-opportunities",
	"/mosquito-control/how-we-control-mosquitoes",
	"/mosquito-control/mosquito-control-products",
	"/mosquito-control/spray-schedule",
	"/mosquito-surveillance/municipal-packet",
	"/mosquito-surveillance/weekly-activity",
	"/notices",
	"/notices/archive",
	"/notices/meetings",
	"/notices/transparency",
];

for (const path of PAGES) {
	test(`${path} is rendered on the server`, async ({ page }) => {
		const res = await page.goto(path);
		expect(res?.status()).toBe(200);
		// The HTML as sent. A page that fails to render on the server still answers 200, and the
		// browser then renders it, so the page alone would look fine.
		expect(await res?.text()).toMatch(/<h1[\s>]/);
		expect(res?.headers()["content-security-policy"]).toContain(
			"default-src 'self'",
		);
		// Only production may be indexed.
		expect(res?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	});
}

for (const path of [
	"/notices/meetings",
	"/mosquito-control/mosquito-control-products",
]) {
	test(`${path} sends its table's rows from the server`, async ({
		request,
	}) => {
		const html = await (await request.get(path)).text();
		expect(html).toMatch(/<tbody[\s\S]*?<td[\s>]/);
	});
}

test("a missing page is a 404 with a page of its own", async ({ page }) => {
	const res = await page.goto("/no-such-page");
	expect(res?.status()).toBe(404);
	await expect(
		page.getByRole("heading", { name: "Page Not Found" }),
	).toBeVisible();
});

test("a link moves between pages without a reload", async ({ page }) => {
	await page.goto("/notices");
	await page.evaluate(() => Object.assign(window, { sameDocument: true }));
	await page
		.getByRole("link", { name: /meetings/i })
		.first()
		.click();
	await expect(page).toHaveURL(/\/notices\/meetings/);
	await expect(
		page.getByRole("heading", { level: 1, name: "Meetings" }),
	).toBeVisible();
	expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);
});

test("a draft Notice is not shown", async ({ page }) => {
	test.skip(!isLocal, "reads the content `pnpm dev:setup` seeds");
	await page.goto("/notices");
	await expect(page.getByText("Published sample notice").first()).toBeVisible();
	await expect(page.getByText("Draft sample notice")).toHaveCount(0);
});

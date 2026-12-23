/** What the signed-out forms say when the api refuses, limits or never answers (#332, #335, #341). */
import type { Page } from "@playwright/test";
import { target } from "../support/target";
import { expect, fillSignIn, submitAuth, test } from "../support/test";

const SIGN_IN = "/api/auth/sign-in/email";
const REQUEST_RESET = "/api/auth/request-password-reset";
const RESET = "/api/auth/reset-password";

const message = (page: Page) => page.getByRole("alert");

/** Answers one endpoint with a 429, as the deployed api does; local ones have no limit. */
const rateLimit = (page: Page, path: string) =>
	page.route(`${target.api}${path}`, (route) =>
		route.fulfill({
			headers: {
				"access-control-allow-credentials": "true",
				"access-control-allow-origin": target.central,
			},
			json: { message: "Server wording" },
			status: 429,
		}),
	);

const cutOff = (page: Page, path: string) =>
	page.route(`${target.api}${path}`, (route) => route.abort());

test("a wrong password is refused, and the right one then signs in", async ({
	page,
}) => {
	await page.goto("/login");
	await page.getByLabel("Email").fill(target.emails.norole);
	await page.getByLabel("Password", { exact: true }).fill("not-the-password");
	const res = await submitAuth(page, "Sign in", SIGN_IN);
	expect(res.status()).toBe(401);
	await expect(message(page)).toHaveText(
		"That email and password don't match an account.",
	);
	await expect(page).toHaveURL(/\/login/);

	await fillSignIn(page, "norole");
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("sign-in blames the password for neither a limit nor a lost connection", async ({
	page,
}) => {
	await page.goto("/login");
	await page.getByLabel("Email").fill(target.emails.norole);
	await page.getByLabel("Password", { exact: true }).fill("any-password");
	const submit = page.getByRole("button", { name: "Sign in" });

	await rateLimit(page, SIGN_IN);
	await submit.click();
	await expect(message(page)).toHaveText(
		"Too many sign-in attempts. Wait a moment and try again.",
	);

	await page.unrouteAll();
	await cutOff(page, SIGN_IN);
	await submit.click();
	await expect(message(page)).toHaveText(
		"Sign-in couldn't be completed. Try again.",
	);
});

test("a reset is confirmed only once the api accepts it", async ({ page }) => {
	// No User has this address, so nothing is mailed. The page must not let on.
	const email = "e2e-nobody@example.com";
	const confirmation = page.getByRole("heading", { name: "Check your email" });
	await page.goto("/login");
	await page.getByRole("link", { name: "Forgot password?" }).click();
	await page.getByLabel("Email").fill(email);
	const submit = page.getByRole("button", { name: "Send reset link" });

	await rateLimit(page, REQUEST_RESET);
	await submit.click();
	await expect(message(page)).toHaveText(
		"Too many reset requests. Wait a moment and try again.",
	);
	await expect(confirmation).toBeHidden();

	await page.unrouteAll();
	await cutOff(page, REQUEST_RESET);
	await submit.click();
	await expect(message(page)).toHaveText(
		"The request couldn't be completed. Try again.",
	);
	await expect(confirmation).toBeHidden();
	await expect(page.getByLabel("Email")).toHaveValue(email);

	await page.unrouteAll();
	const res = await submitAuth(page, "Send reset link", REQUEST_RESET);
	expect(res.status()).toBe(200);
	await expect(confirmation).toBeVisible();
	await expect(
		page.getByText(/^If an account exists with that email/),
	).toBeVisible();
});

for (const { button, invalid, path } of [
	{
		button: "Reset password",
		invalid: "That reset link is invalid or has expired.",
		path: "/reset-password",
	},
	{
		button: "Set password",
		invalid: "That invite link is invalid or has expired.",
		path: "/set-password",
	},
]) {
	test(`${path} blames the link only when the api rejects it`, async ({
		page,
	}) => {
		await page.goto(`${path}?token=e2e-not-a-token`);
		await page.getByLabel("New password").fill("a-new-password");
		await page.getByLabel("Confirm password").fill("a-new-password");

		await cutOff(page, RESET);
		await page.getByRole("button", { name: button }).click();
		await expect(message(page)).toHaveText(
			"Your password couldn't be saved. Try again.",
		);

		await page.unrouteAll();
		const res = await submitAuth(page, button, RESET);
		expect(res.status()).toBe(400);
		await expect(message(page)).toHaveText(invalid);
		await expect(
			page.getByRole("link", { name: "Request a new link" }),
		).toBeVisible();
	});

	// Where the api sends a mailed link whose token has expired or been used.
	test(`${path} offers a new link at once when the api rejected this one`, async ({
		page,
	}) => {
		await page.goto(`${path}?error=INVALID_TOKEN`);
		await expect(page.getByText(invalid)).toBeVisible();
		await expect(page.getByRole("heading")).toHaveCount(1);
		await expect(page.getByLabel("New password")).toBeHidden();

		await page.getByRole("link", { name: "Request a new link" }).click();
		await expect(page).toHaveURL(/\/forgot-password$/);
		await expect(
			page.getByRole("heading", { name: "Reset your password" }),
		).toBeVisible();
	});
}

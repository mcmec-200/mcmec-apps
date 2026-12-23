/** A password reset from end to end, through the mail the api sends. */
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { Inbox } from "../support/inbox";
import { isLocal, target } from "../support/target";
import { expect, submitAuth, test } from "../support/test";

test.skip(!isLocal, "a deployed api sends its mail to Resend");

// An account no other test signs in as.
const EMAIL = "reset@example.com";

const inbox = new Inbox();
test.beforeAll(() => inbox.open());
test.afterAll(() => inbox.close());

async function requestReset(page: Page, email: string): Promise<void> {
	await page.goto("/forgot-password");
	await submitResetRequest(page, email);
}

async function submitResetRequest(page: Page, email: string): Promise<void> {
	await page.getByLabel("Email").fill(email);
	await page.getByRole("button", { name: "Send reset link" }).click();
	await expect(
		page.getByRole("heading", { name: "Check your email" }),
	).toBeVisible();
}

/** Opens the newest mail, once `count` have arrived, and follows its link. */
async function followLink(page: Page, count: number): Promise<void> {
	await expect
		.poll(() => inbox.mail.length, "mail sent; is `pnpm dev:setup` up to date?")
		.toBe(count);
	const mail = inbox.mail[count - 1];
	expect(mail?.to).toEqual([EMAIL]);
	expect(mail?.subject).toBe("Set your MCMEC password");
	await page.setContent(mail?.html ?? "");
	await expect(page.getByText("Hi Local Reset,")).toBeVisible();
	await page.getByRole("link", { name: "Set your password" }).click();
	await expect(page).toHaveURL(/\/reset-password\?/);
}

async function choosePassword(page: Page, password: string): Promise<void> {
	await page.getByLabel("New password").fill(password);
	await page.getByLabel("Confirm password").fill(password);
	await page.getByRole("button", { name: "Reset password" }).click();
}

async function trySignIn(page: Page, password: string): Promise<number> {
	await page.goto("/login");
	await page.getByLabel("Email").fill(EMAIL);
	await page.getByLabel("Password", { exact: true }).fill(password);
	const res = await submitAuth(page, "Sign in", "/api/auth/sign-in/email");
	return res.status();
}

test("a mailed link sets a new password, once", async ({ page }) => {
	// An address with no User reads the same, and is sent nothing: the counts below would be off.
	await requestReset(page, "e2e-nobody@example.com");

	const temporary = `e2e-${randomUUID()}`;
	await requestReset(page, EMAIL);
	await followLink(page, 1);
	await choosePassword(page, temporary);
	await expect(
		page.getByRole("heading", { name: "Password updated" }),
	).toBeVisible();
	await expect(page).toHaveURL(/\/login$/);
	expect(await trySignIn(page, temporary)).toBe(200);
	await expect(page).not.toHaveURL(/\/login/);

	// The link works once. Following it again leads to no form.
	await followLink(page, 1);
	await expect(
		page.getByText("That reset link is invalid or has expired."),
	).toBeVisible();
	await expect(page.getByLabel("New password")).toBeHidden();

	// A second reset puts the usual password back, and the one before it stops working.
	await page.context().clearCookies();
	await page.getByRole("link", { name: "Request a new link" }).click();
	await submitResetRequest(page, EMAIL);
	await followLink(page, 2);
	await choosePassword(page, target.password ?? "");
	await expect(
		page.getByRole("heading", { name: "Password updated" }),
	).toBeVisible();
	expect(await trySignIn(page, temporary)).toBe(401);
	expect(await trySignIn(page, target.password ?? "")).toBe(200);
});

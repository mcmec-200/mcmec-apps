// @vitest-environment happy-dom
/**
 * What the two password forms say when a request fails (#335) or a mailed link can't be used
 * (#341). Tested here because `@mcmec/ui` has no test suite of its own. Vitest fails the run on an unhandled rejection, so the cases where the
 * api is never reached also prove the form caught the error.
 */
import type { AuthClient } from "@mcmec/auth/client";
import {
	ChoosePasswordForm,
	RequestPasswordResetForm,
} from "@mcmec/ui/blocks/password-forms";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderAt, signedOut } from "./harness";

afterEach(cleanup);

const accepted = { data: { status: true }, error: null };
const failure = (
	status: number,
	body: { code?: string; message?: string },
) => ({
	data: null,
	error: { status, ...body },
});
const answers = (response: unknown) => async () => response;
const unreachable = async () => {
	throw new TypeError("Failed to fetch");
};

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const fill = (label: string, value: string) =>
	fireEvent.change(input(label), { target: { value } });
const button = (name: string) =>
	screen.getByRole<HTMLButtonElement>("button", { name });
const status = () => screen.getByRole("alert").textContent;

/** A response held open, so a message is seen to clear before the retry is answered. */
function heldOpen() {
	let answer = (_: unknown) => {};
	const response = new Promise((resolve) => {
		answer = resolve;
	});
	return { answer, response };
}

describe("RequestPasswordResetForm", () => {
	const RATE_LIMITED = "Too many reset requests. Wait a moment and try again.";
	const INCOMPLETE = "The request couldn't be completed. Try again.";

	function renderForm() {
		const requestPasswordReset = vi.fn();
		render(
			<RequestPasswordResetForm
				authClient={{ requestPasswordReset } as unknown as AuthClient}
				redirectTo="https://central.test/reset-password"
			/>,
		);
		fill("Email", "pat@example.com");
		return requestPasswordReset;
	}

	const submit = () => fireEvent.click(button("Send reset link"));

	it("confirms an accepted request without saying whether the account exists", async () => {
		renderForm().mockImplementation(answers(accepted));
		submit();

		await screen.findByRole("heading", { name: "Check your email" });
		screen.getByText(
			"If an account exists with that email, a reset link is on its way. The link expires, so use it soon.",
		);
	});

	it.each([
		[
			"it is rate-limited",
			answers(failure(429, { message: "Server wording" })),
			RATE_LIMITED,
		],
		["the api fails", answers(failure(500, {})), INCOMPLETE],
		[
			"the api refuses it with a message",
			answers(failure(400, { message: "Server wording" })),
			INCOMPLETE,
		],
		["the api is never reached", unreachable, INCOMPLETE],
	])("says so in its own words when %s", async (_, respond, message) => {
		renderForm().mockImplementation(respond);
		submit();

		await waitFor(() => expect(status()).toBe(message));
		expect(screen.queryByText("Check your email")).toBeNull();
	});

	it("stays usable, and a retry clears the message", async () => {
		const request = renderForm();
		request.mockImplementationOnce(unreachable);
		submit();
		await waitFor(() => expect(status()).toBe(INCOMPLETE));
		await waitFor(() => expect(button("Send reset link").disabled).toBe(false));
		expect(input("Email").value).toBe("pat@example.com");

		const { answer, response } = heldOpen();
		request.mockReturnValueOnce(response);
		submit();
		await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
		expect(status()).toBe("");

		answer(accepted);
		await screen.findByRole("heading", { name: "Check your email" });
	});
});

describe("ChoosePasswordForm", () => {
	const INVALID_TOKEN = "That invite link is invalid or has expired.";
	const MISSING_TOKEN = "This invite link is missing its token.";
	const RATE_LIMITED = "Too many attempts. Wait a moment and try again.";
	const INCOMPLETE = "Your password couldn't be saved. Try again.";

	function renderLink(link: { linkRejected: boolean; token?: string }) {
		const resetPassword = vi.fn();
		render(
			<ChoosePasswordForm
				{...link}
				authClient={{ resetPassword } as unknown as AuthClient}
				copy={{
					description: "Choose a password.",
					doneDescription: "Your password has been set.",
					doneTitle: "You're all set",
					invalidToken: INVALID_TOKEN,
					missingToken: MISSING_TOKEN,
					submitLabel: "Set password",
					title: "Set your password",
				}}
				newLink={<a href="/forgot-password">Request a new link</a>}
				onDone={() => {}}
			/>,
		);
		return resetPassword;
	}

	function renderForm() {
		const resetPassword = renderLink({ linkRejected: false, token: "a-token" });
		fill("New password", "securepassword123");
		fill("Confirm password", "securepassword123");
		return resetPassword;
	}

	const submit = () => fireEvent.click(button("Set password"));
	const newLink = () =>
		screen.queryByRole("link", { name: "Request a new link" });

	it("keeps offering a new link after a rejection, whatever a retry runs into", async () => {
		const resetPassword = renderForm();
		resetPassword.mockImplementationOnce(
			answers(failure(400, { code: "INVALID_TOKEN" })),
		);
		submit();
		await waitFor(() => expect(status()).toBe(INVALID_TOKEN));
		expect(newLink()).not.toBeNull();

		resetPassword.mockImplementationOnce(unreachable);
		submit();
		await waitFor(() => expect(status()).toBe(INCOMPLETE));
		expect(newLink()).not.toBeNull();
	});

	it.each([
		["the link was rejected", { linkRejected: true }, INVALID_TOKEN],
		[
			"the link was rejected but still has a token",
			{ linkRejected: true, token: "a-token" },
			INVALID_TOKEN,
		],
		["the link has no token", { linkRejected: false }, MISSING_TOKEN],
		[
			"the link's token is empty",
			{ linkRejected: false, token: "" },
			MISSING_TOKEN,
		],
	])("offers a new link instead of the form when %s", (_, link, message) => {
		renderLink(link);

		expect(screen.getAllByRole("heading")).toHaveLength(1);
		screen.getByText(message);
		expect(newLink()).not.toBeNull();
		expect(screen.queryByLabelText("New password")).toBeNull();
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("shows only the form when the link has a token", () => {
		renderForm();

		screen.getByRole("heading", { name: "Set your password" });
		expect(status()).toBe("");
		expect(newLink()).toBeNull();
	});

	it("shows the done screen when the password is saved", async () => {
		const resetPassword = renderForm();
		resetPassword.mockImplementation(answers(accepted));
		submit();

		await screen.findByRole("heading", { name: "You're all set" });
		expect(resetPassword).toHaveBeenCalledWith({
			newPassword: "securepassword123",
			token: "a-token",
		});
	});

	it.each([
		[
			"the link is rejected",
			answers(
				failure(400, { code: "INVALID_TOKEN", message: "Invalid token" }),
			),
			INVALID_TOKEN,
		],
		[
			"the password is rejected",
			answers(
				failure(400, {
					code: "PASSWORD_TOO_SHORT",
					message: "Password too short",
				}),
			),
			"Password too short",
		],
		[
			"it is rate-limited",
			answers(failure(429, { message: "Server wording" })),
			RATE_LIMITED,
		],
		["the api fails without a message", answers(failure(500, {})), INCOMPLETE],
		[
			"the api fails with a message",
			answers(failure(503, { message: "Server wording" })),
			INCOMPLETE,
		],
		["the api is never reached", unreachable, INCOMPLETE],
	])("says so when %s", async (_, respond, message) => {
		renderForm().mockImplementation(respond);
		submit();

		await waitFor(() => expect(status()).toBe(message));
		expect(screen.queryByText("You're all set")).toBeNull();
		// Only a rejected link needs replacing. The other failures can be retried.
		expect(newLink() !== null).toBe(message === INVALID_TOKEN);
	});

	it("stays usable, and a retry clears the message", async () => {
		const resetPassword = renderForm();
		resetPassword.mockImplementationOnce(unreachable);
		submit();
		await waitFor(() => expect(status()).toBe(INCOMPLETE));
		await waitFor(() => expect(button("Set password").disabled).toBe(false));
		expect(input("New password").value).toBe("securepassword123");
		expect(input("Confirm password").value).toBe("securepassword123");

		const { answer, response } = heldOpen();
		resetPassword.mockReturnValueOnce(response);
		submit();
		await waitFor(() => expect(resetPassword).toHaveBeenCalledTimes(2));
		expect(status()).toBe("");

		answer(accepted);
		await screen.findByRole("heading", { name: "You're all set" });
	});
});

describe.each([
	{
		title: "Set a new password",
		invalid: "That reset link is invalid or has expired.",
		missing: "This reset link is missing its token.",
		path: "/reset-password",
	},
	{
		title: "Set your password",
		invalid: "That invite link is invalid or has expired.",
		missing: "This invite link is missing its token.",
		path: "/set-password",
	},
])("$path", ({ invalid, missing, path, title }) => {
	it.each([
		["?error=INVALID_TOKEN", invalid],
		["?error=INVALID_TOKEN&token=a-token", invalid],
		["?error=1", invalid],
		["?error=a&error=b", invalid],
		["", missing],
		["?token=", missing],
		["?token=123", missing],
		["?token=a&token=b", missing],
	])("opened with %j, offers a new link and no form", async (search, message) => {
		const { router } = await renderAt(`${path}${search}`, signedOut);

		await screen.findByText(message);
		expect(screen.getAllByRole("heading")).toHaveLength(1);
		expect(screen.queryByLabelText("New password")).toBeNull();
		expect(document.body.textContent).not.toContain("INVALID_TOKEN");
		expect(
			screen
				.getByRole("link", { name: "Back to sign in" })
				.getAttribute("href"),
		).toBe("/login");

		fireEvent.click(screen.getByRole("link", { name: "Request a new link" }));
		await screen.findByRole("heading", { name: "Reset your password" });
		expect(router.state.location.pathname).toBe("/forgot-password");
	});

	it("opened with a token, shows the form", async () => {
		await renderAt(`${path}?token=a-token`, signedOut);

		await screen.findByRole("heading", { name: title });
		expect(input("New password")).toBeTruthy();
	});
});

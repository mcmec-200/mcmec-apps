// @vitest-environment happy-dom
/**
 * What the two password forms say when a request fails (#335). Tested here because `@mcmec/ui` has
 * no test suite of its own. Vitest fails the run on an unhandled rejection, so the cases where the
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
	const RATE_LIMITED = "Too many attempts. Wait a moment and try again.";
	const INCOMPLETE = "Your password couldn't be saved. Try again.";

	function renderForm() {
		const resetPassword = vi.fn();
		render(
			<ChoosePasswordForm
				authClient={{ resetPassword } as unknown as AuthClient}
				copy={{
					description: "Choose a password.",
					doneDescription: "Your password has been set.",
					doneTitle: "You're all set",
					invalidToken: INVALID_TOKEN,
					missingToken: "This invite link is missing its token.",
					submitLabel: "Set password",
					title: "Set your password",
				}}
				onDone={() => {}}
				token="a-token"
			/>,
		);
		fill("New password", "securepassword123");
		fill("Confirm password", "securepassword123");
		return resetPassword;
	}

	const submit = () => fireEvent.click(button("Set password"));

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

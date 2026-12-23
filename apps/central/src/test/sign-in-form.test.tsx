// @vitest-environment happy-dom
/**
 * What the sign-in form says when a sign-in fails (#332). Tested here because `@mcmec/ui` has no
 * test suite of its own. Only the Better Auth client is stubbed, so `signIn` runs for real.
 */
import type { AuthClient } from "@mcmec/auth/client";
import { SignInForm } from "@mcmec/ui/blocks/sign-in-form";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const REJECTED = "That email and password don't match an account.";
const RATE_LIMITED = "Too many sign-in attempts. Wait a moment and try again.";
const INCOMPLETE = "Sign-in couldn't be completed. Try again.";

const failure = (status: number) => ({ data: null, error: { status } });

function renderForm() {
	const email = vi.fn();
	const onSignedIn = vi.fn();
	render(
		<SignInForm
			authClient={{ signIn: { email } } as unknown as AuthClient}
			onSignedIn={onSignedIn}
		/>,
	);
	fireEvent.change(screen.getByLabelText("Email"), {
		target: { value: "pat@example.com" },
	});
	fireEvent.change(screen.getByLabelText("Password"), {
		target: { value: "securepassword123" },
	});
	return { email, onSignedIn };
}

const submitButton = () =>
	screen.getByRole<HTMLButtonElement>("button", { name: "Sign in" });
const status = () => screen.getByRole("alert").textContent;

describe("a failed sign-in", () => {
	it.each([
		["the credentials are rejected", async () => failure(401), REJECTED],
		["sign-in is rate-limited", async () => failure(429), RATE_LIMITED],
		["the api fails", async () => failure(500), INCOMPLETE],
		[
			"the api is never reached",
			async () => {
				throw new TypeError("Failed to fetch");
			},
			INCOMPLETE,
		],
	])("says so when %s", async (_, respond, message) => {
		const { email, onSignedIn } = renderForm();
		email.mockImplementation(respond);

		fireEvent.click(submitButton());

		await waitFor(() => expect(status()).toBe(message));
		expect(onSignedIn).not.toHaveBeenCalled();
	});

	it("leaves the form usable, and a retry clears the message", async () => {
		const { email, onSignedIn } = renderForm();
		email.mockResolvedValueOnce(failure(429));
		fireEvent.click(submitButton());
		await waitFor(() => expect(status()).toBe(RATE_LIMITED));
		await waitFor(() => expect(submitButton().disabled).toBe(false));

		// Held open, so the message is seen to clear before the retry is answered.
		let answer = (_: unknown) => {};
		email.mockReturnValueOnce(
			new Promise((resolve) => {
				answer = resolve;
			}),
		);
		fireEvent.click(submitButton());
		await waitFor(() => expect(email).toHaveBeenCalledTimes(2));
		expect(status()).toBe("");
		expect(email).toHaveBeenLastCalledWith({
			email: "pat@example.com",
			password: "securepassword123",
		});

		answer({ data: { user: {} }, error: null });
		await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce());
	});
});

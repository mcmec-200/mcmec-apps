import type { AuthClient } from "@mcmec/auth/client";
import {
	PasswordSchema,
	ValidEmailSchema,
} from "@mcmec/lib/constants/validators";
import { useState } from "react";
import z from "zod";
import { useAppForm } from "../forms/form-context";
import {
	AuthActions,
	AuthFieldset,
	AuthHeading,
	AuthStatus,
} from "./auth-shell";

/**
 * Stands in for the response when the api is never reached. The client resolves with an `error`
 * when the api answers with one, but throws when there is no answer.
 */
const UNREACHED = {
	data: null,
	error: { code: undefined, message: undefined, status: 0 },
};

/**
 * Ask for a reset link.
 *
 * Whether the address exists is not ours to disclose, so the confirmation is worded to say nothing
 * either way, and a failure never shows the server's own message.
 */
export function RequestPasswordResetForm({
	authClient,
	redirectTo,
	backLink,
}: {
	authClient: AuthClient;
	/** Where the tokenized link in the email should land. */
	redirectTo: string;
	backLink?: React.ReactNode;
}) {
	const [submitted, setSubmitted] = useState(false);
	const [errorMessage, setErrorMessage] = useState("");

	const form = useAppForm({
		defaultValues: { email: "" },
		onSubmit: async ({ value }) => {
			setErrorMessage("");
			const { data, error } = await authClient
				.requestPasswordReset({
					email: value.email,
					redirectTo,
				})
				.catch(() => UNREACHED);

			if (error || !data) {
				setErrorMessage(
					error?.status === 429
						? "Too many reset requests. Wait a moment and try again."
						: "The request couldn't be completed. Try again.",
				);
				return;
			}
			setSubmitted(true);
		},
	});

	if (submitted) {
		return (
			<>
				<AuthHeading
					description="If an account exists with that email, a reset link is on its way. The link expires, so use it soon."
					title="Check your email"
				/>
				<AuthActions>{backLink}</AuthActions>
			</>
		);
	}

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				form.handleSubmit();
			}}
		>
			<AuthHeading
				description="Enter the email on your employee record and we'll send a link to set a new password."
				title="Reset your password"
			/>

			<AuthFieldset>
				<form.AppField name="email" validators={{ onBlur: ValidEmailSchema }}>
					{(field) => (
						<field.TextField
							autoComplete="username"
							label="Email"
							type="email"
						/>
					)}
				</form.AppField>
			</AuthFieldset>

			<AuthStatus>{errorMessage}</AuthStatus>

			<AuthActions aside={backLink}>
				<form.AppForm>
					<form.SubmitFormButton label="Send reset link" />
				</form.AppForm>
			</AuthActions>
		</form>
	);
}

interface ChoosePasswordCopy {
	title: string;
	description: string;
	submitLabel: string;
	/** Shown when the link arrived without a token. */
	missingToken: string;
	/** Shown when the api rejected the link, before the page opened or on submit. */
	invalidToken: string;
	doneTitle: string;
	doneDescription: string;
}

type ResetError = { code?: string; message?: string; status: number } | null;

const isTokenRejected = (error: ResetError) =>
	error?.status === 400 && error.code === "INVALID_TOKEN";

/** Blames the link only when the api rejected its token. */
function choosePasswordFailure(
	error: ResetError,
	copy: ChoosePasswordCopy,
): string {
	if (isTokenRejected(error)) return copy.invalidToken;
	if (error?.status === 400 && error.message) {
		return error.message;
	}
	if (error?.status === 429) {
		return "Too many attempts. Wait a moment and try again.";
	}
	return "Your password couldn't be saved. Try again.";
}

interface ChoosePasswordProps {
	authClient: AuthClient;
	copy: ChoosePasswordCopy;
	onDone: () => void;
	/** Leads to where a new link is requested. Shown once this one can't be used. */
	newLink: React.ReactNode;
	backLink?: React.ReactNode;
}

/**
 * Choose a password against a tokenized link.
 *
 * Better Auth's `resetPassword` backs both the reset flow and the invite flow — they are the same
 * call against the same kind of token, and differ only in what the recipient thinks is happening.
 * The copy is therefore a parameter and the flow is not duplicated.
 *
 * A link that can't work gets no form, only the reason and `newLink`.
 */
export function ChoosePasswordForm({
	linkRejected,
	token,
	...props
}: ChoosePasswordProps & {
	/** The api already rejected this link, so any `token` is ignored. */
	linkRejected: boolean;
	token?: string;
}) {
	if (linkRejected || !token) {
		const { backLink, copy, newLink } = props;
		return (
			<>
				<AuthHeading
					description={linkRejected ? copy.invalidToken : copy.missingToken}
					title="This link can't be used"
				/>
				<AuthActions aside={backLink}>{newLink}</AuthActions>
			</>
		);
	}
	return <TokenPasswordForm {...props} token={token} />;
}

function TokenPasswordForm({
	authClient,
	token,
	copy,
	onDone,
	newLink,
	backLink,
}: ChoosePasswordProps & { token: string }) {
	const [status, setStatus] = useState<"error" | "idle" | "success">("idle");
	const [errorMessage, setErrorMessage] = useState("");
	const [tokenRejected, setTokenRejected] = useState(false);

	const form = useAppForm({
		defaultValues: {
			confirmPassword: "",
			password: "",
		},
		onSubmit: async ({ value }) => {
			setStatus("idle");
			setErrorMessage("");

			if (value.password !== value.confirmPassword) {
				setStatus("error");
				setErrorMessage("Those two passwords don't match.");
				return;
			}

			const { data, error } = await authClient
				.resetPassword({
					newPassword: value.password,
					token,
				})
				.catch(() => UNREACHED);

			if (error || !data) {
				setStatus("error");
				setErrorMessage(choosePasswordFailure(error, copy));
				// Never cleared: a rejected token stays rejected, whatever a retry runs into.
				if (isTokenRejected(error)) setTokenRejected(true);
				return;
			}

			setStatus("success");
			setTimeout(onDone, 2000);
		},
	});

	if (status === "success") {
		return (
			<>
				<AuthHeading
					description={copy.doneDescription}
					title={copy.doneTitle}
				/>
				<AuthActions>{backLink}</AuthActions>
			</>
		);
	}

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				form.handleSubmit();
			}}
		>
			<AuthHeading description={copy.description} title={copy.title} />

			<AuthFieldset>
				<form.AppField name="password" validators={{ onBlur: PasswordSchema }}>
					{(field) => (
						<field.PasswordField
							autoComplete="new-password"
							label="New password"
						/>
					)}
				</form.AppField>

				<form.AppField
					name="confirmPassword"
					validators={{
						onBlur: z.string().min(1, "Please confirm your password."),
					}}
				>
					{(field) => (
						<field.PasswordField
							autoComplete="new-password"
							label="Confirm password"
						/>
					)}
				</form.AppField>
			</AuthFieldset>

			<AuthStatus>{errorMessage}</AuthStatus>

			<AuthActions
				aside={
					<div className="flex flex-wrap gap-x-6 gap-y-4">
						{tokenRejected && newLink}
						{backLink}
					</div>
				}
			>
				<form.AppForm>
					<form.SubmitFormButton label={copy.submitLabel} />
				</form.AppForm>
			</AuthActions>
		</form>
	);
}

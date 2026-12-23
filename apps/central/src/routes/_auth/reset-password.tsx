import { authLinkClassName } from "@mcmec/ui/blocks/auth-shell";
import { ChoosePasswordForm } from "@mcmec/ui/blocks/password-forms";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { passwordLinkSearch } from "../../lib/password-link-search";

export const Route = createFileRoute("/_auth/reset-password")({
	component: ResetPasswordPage,
	// Better Auth redirects here with the reset token, or an error, in the query string.
	validateSearch: passwordLinkSearch,
});

function ResetPasswordPage() {
	const { authClient } = Route.useRouteContext();
	const { error, token } = Route.useSearch();
	const navigate = useNavigate();

	return (
		<ChoosePasswordForm
			authClient={authClient}
			backLink={
				<Link className={authLinkClassName} to="/login">
					Back to sign in
				</Link>
			}
			copy={{
				description: "Choose a new password for your Commission account.",
				doneDescription:
					"Your password has been reset. Taking you to sign in...",
				doneTitle: "Password updated",
				invalidToken: "That reset link is invalid or has expired.",
				missingToken: "This reset link is missing its token.",
				submitLabel: "Reset password",
				title: "Set a new password",
			}}
			linkRejected={error !== undefined}
			newLink={
				<Link className={authLinkClassName} to="/forgot-password">
					Request a new link
				</Link>
			}
			onDone={() => navigate({ to: "/login" })}
			token={token}
		/>
	);
}

import { ErrorMessages } from "@mcmec/lib/constants/errors";

export class AuthError extends Error {
	readonly code: string;

	constructor(message: string, code: string, options?: ErrorOptions) {
		super(message, options);
		this.name = "AuthError";
		this.code = code;
	}
}

export class UnauthenticatedError extends AuthError {
	constructor(message: string = ErrorMessages.AUTH.UNAUTHORIZED) {
		super(message, "UNAUTHENTICATED");
		this.name = "UnauthenticatedError";
	}
}

export class ForbiddenError extends AuthError {
	constructor(message: string = ErrorMessages.AUTH.FORBIDDEN) {
		super(message, "FORBIDDEN");
		this.name = "ForbiddenError";
	}
}

export class NoEmployeeError extends AuthError {
	constructor(message: string = ErrorMessages.AUTH.NO_EMPLOYEE) {
		super(message, "NO_EMPLOYEE");
		this.name = "NoEmployeeError";
	}
}

/** The api refused a sign-in for coming too soon after others. Says nothing about the password. */
export class RateLimitedError extends AuthError {
	constructor(message: string = ErrorMessages.AUTH.RATE_LIMITED) {
		super(message, "RATE_LIMITED");
		this.name = "RateLimitedError";
	}
}

/** The api never gave a verdict on the credentials: it failed, or was never reached. */
export class SignInIncompleteError extends AuthError {
	constructor(
		message: string = ErrorMessages.AUTH.SIGN_IN_INCOMPLETE,
		options?: ErrorOptions,
	) {
		super(message, "SIGN_IN_INCOMPLETE", options);
		this.name = "SignInIncompleteError";
	}
}

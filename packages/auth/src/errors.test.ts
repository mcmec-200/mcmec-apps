import { describe, expect, it } from "vitest";
import {
	AuthError,
	ForbiddenError,
	NoEmployeeError,
	RateLimitedError,
	SignInIncompleteError,
	UnauthenticatedError,
} from "./errors";

describe("AuthError", () => {
	it("should have correct name, code, and message", () => {
		const error = new AuthError("test message", "TEST_CODE");
		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe("AuthError");
		expect(error.code).toBe("TEST_CODE");
		expect(error.message).toBe("test message");
	});
});

describe("UnauthenticatedError", () => {
	it("should have correct defaults", () => {
		const error = new UnauthenticatedError();
		expect(error).toBeInstanceOf(AuthError);
		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe("UnauthenticatedError");
		expect(error.code).toBe("UNAUTHENTICATED");
		expect(error.message).toBe(
			"You must be logged in to access this resource.",
		);
	});

	it("should accept a custom message", () => {
		const error = new UnauthenticatedError("Custom message");
		expect(error.message).toBe("Custom message");
		expect(error.code).toBe("UNAUTHENTICATED");
	});
});

describe("ForbiddenError", () => {
	it("should have correct defaults", () => {
		const error = new ForbiddenError();
		expect(error).toBeInstanceOf(AuthError);
		expect(error.name).toBe("ForbiddenError");
		expect(error.code).toBe("FORBIDDEN");
		expect(error.message).toBe(
			"You do not have permission for this action or resource.",
		);
	});
});

describe("NoEmployeeError", () => {
	it("should have correct defaults", () => {
		const error = new NoEmployeeError();
		expect(error).toBeInstanceOf(AuthError);
		expect(error.name).toBe("NoEmployeeError");
		expect(error.code).toBe("NO_EMPLOYEE");
		expect(error.message).toBe("This account is not linked to an Employee.");
	});
});

describe("RateLimitedError", () => {
	it("should have correct defaults", () => {
		const error = new RateLimitedError();
		expect(error).toBeInstanceOf(AuthError);
		expect(error.name).toBe("RateLimitedError");
		expect(error.code).toBe("RATE_LIMITED");
		expect(error.message).toBe(
			"Too many sign-in attempts. Wait a moment and try again.",
		);
	});
});

describe("SignInIncompleteError", () => {
	it("should have correct defaults", () => {
		const error = new SignInIncompleteError();
		expect(error).toBeInstanceOf(AuthError);
		expect(error.name).toBe("SignInIncompleteError");
		expect(error.code).toBe("SIGN_IN_INCOMPLETE");
		expect(error.message).toBe("Sign-in couldn't be completed. Try again.");
	});
});

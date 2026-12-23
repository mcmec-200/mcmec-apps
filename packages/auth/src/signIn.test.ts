import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	RateLimitedError,
	SignInIncompleteError,
	UnauthenticatedError,
} from "./errors";

const mockEmailSignIn = vi.fn();
const mockClient = {
	signIn: {
		email: mockEmailSignIn,
	},
};

import { signIn } from "./signIn";

beforeEach(() => {
	vi.clearAllMocks();
});

describe("signIn", () => {
	const validInput = {
		email: "user@example.com",
		password: "securepassword123",
		// biome-ignore lint/suspicious/noExplicitAny: structural mock of the Better Auth client
		client: mockClient as any,
	};

	it("should successfully sign in with valid credentials", async () => {
		mockEmailSignIn.mockResolvedValue({
			data: {
				user: {
					id: "123e4567-e89b-12d3-a456-426614174000",
					email: "user@example.com",
				},
				token: "mock-session-token",
			},
			error: null,
		});

		await expect(signIn(validInput)).resolves.toBeUndefined();

		expect(mockEmailSignIn).toHaveBeenCalledWith({
			email: "user@example.com",
			password: "securepassword123",
		});
	});

	it("should throw UnauthenticatedError when the api rejects the credentials", async () => {
		mockEmailSignIn.mockResolvedValue({
			data: null,
			error: { message: "Invalid credentials", status: 401 },
		});

		await expect(signIn(validInput)).rejects.toThrow(UnauthenticatedError);
	});

	it("should throw RateLimitedError on a 429", async () => {
		mockEmailSignIn.mockResolvedValue({
			data: null,
			error: { message: "Too many requests", status: 429 },
		});

		await expect(signIn(validInput)).rejects.toThrow(RateLimitedError);
	});

	it.each([
		500, 503,
	])("should throw SignInIncompleteError on a %i", async (status) => {
		mockEmailSignIn.mockResolvedValue({
			data: null,
			error: { status },
		});

		await expect(signIn(validInput)).rejects.toThrow(SignInIncompleteError);
	});

	it("should throw SignInIncompleteError, keeping the cause, when the api is never reached", async () => {
		const cause = new TypeError("Failed to fetch");
		mockEmailSignIn.mockRejectedValue(cause);

		const error = await signIn(validInput).catch((e) => e);
		expect(error).toBeInstanceOf(SignInIncompleteError);
		expect(error.cause).toBe(cause);
	});

	it("should throw SignInIncompleteError when there is neither data nor error", async () => {
		mockEmailSignIn.mockResolvedValue({
			data: null,
			error: null,
		});

		await expect(signIn(validInput)).rejects.toThrow(SignInIncompleteError);
	});

	it("should throw error for invalid email format", async () => {
		const invalidInput = {
			...validInput,
			email: "not-an-email",
		};

		await expect(signIn(invalidInput)).rejects.toThrow();
	});

	it("should throw error for password shorter than 6 characters", async () => {
		const invalidInput = {
			...validInput,
			password: "short",
		};

		await expect(signIn(invalidInput)).rejects.toThrow();
	});

	it("should accept a 6-character password", async () => {
		mockEmailSignIn.mockResolvedValue({
			data: {
				user: {
					id: "123e4567-e89b-12d3-a456-426614174000",
					email: "user@example.com",
				},
				token: "mock-session-token",
			},
			error: null,
		});

		await expect(
			signIn({ ...validInput, password: "abcdef" }),
		).resolves.toBeUndefined();
	});
});

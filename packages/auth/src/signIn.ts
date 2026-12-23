import { ErrorMessages } from "@mcmec/lib/constants/errors";
import {
	PasswordSchema,
	ValidEmailSchema,
} from "@mcmec/lib/constants/validators";
import z from "zod";
import type { AuthClient } from "./client";
import {
	RateLimitedError,
	SignInIncompleteError,
	UnauthenticatedError,
} from "./errors";

const SignInInputSchema = z.object({
	email: ValidEmailSchema,
	password: PasswordSchema,
});

/**
 * Signs in, or throws: `UnauthenticatedError` when the api rejects the credentials,
 * `RateLimitedError` when it refuses the attempt as one too many, and `SignInIncompleteError`
 * for everything else.
 */
export const signIn = async (input: {
	email: string;
	password: string;
	client: AuthClient;
}): Promise<void> => {
	const validatedInput = SignInInputSchema.parse({
		email: input.email,
		password: input.password,
	});

	// The client resolves with an `error` when the api answers with one, but throws when the api
	// is never reached.
	const { data, error } = await input.client.signIn
		.email({
			email: validatedInput.email,
			password: validatedInput.password,
		})
		.catch((cause: unknown) => {
			throw new SignInIncompleteError(undefined, { cause });
		});

	if (error?.status === 401) {
		throw new UnauthenticatedError(ErrorMessages.AUTH.UNAUTHORIZED);
	}
	if (error?.status === 429) {
		throw new RateLimitedError();
	}
	if (error || !data) {
		throw new SignInIncompleteError(undefined, { cause: error });
	}
};

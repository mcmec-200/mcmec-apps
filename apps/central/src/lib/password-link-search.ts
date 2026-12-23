/**
 * The search params of a mailed password link, for /reset-password and /set-password.
 *
 * The api redirects a link here with a `token`, or with an `error` when it rejects the link.
 * Anything malformed still opens the page: a `token` that isn't a string counts as missing, and
 * any `error` at all means the link was rejected.
 */
import z from "zod";

export const passwordLinkSearch = z.object({
	error: z.unknown().optional(),
	token: z.string().optional().catch(undefined),
});

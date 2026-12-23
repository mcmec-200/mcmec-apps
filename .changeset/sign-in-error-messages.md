---
"central": patch
"@mcmec/auth": patch
"@mcmec/lib": patch
"@mcmec/ui": patch
---

The sign-in form blames the email and password only when the api rejected them. A rate-limited sign-in now says there were too many attempts, and one that failed because the api couldn't be reached or returned an error says sign-in couldn't be completed (#332)

`@mcmec/auth`: `signIn` throws `UnauthenticatedError` for rejected credentials only. The other failures are the new `RateLimitedError` and `SignInIncompleteError`.

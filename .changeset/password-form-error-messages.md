---
"central": patch
"@mcmec/ui": patch
---

The forgot-password form shows "Check your email" only when the request was accepted. When it was rate-limited or failed, the form says so. The reset and invite password forms blame the link only when the api rejected it, and say so when the password couldn't be saved (#335)

---
"api": patch
---

A shape request whose connection to Electric drops is retried once instead of failing with a 500. If Electric still can't be reached, the api logs the error and answers 502 (#331)

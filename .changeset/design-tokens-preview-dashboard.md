---
"@scoutui/web-app": minor
"@scoutui/web-shared": minor
---

Preview: a Tokens page shows each token set's hard-coded values, the tiers the set has, the tokens in use, and how one token resolves. It's hidden until you turn it on in your browser by opening any page with `?flags=tokens`; `?flags=-tokens` hides it again. The flag only hides the page, so anyone signed in can still reach the data. Scans that didn't read tokens show no data there.

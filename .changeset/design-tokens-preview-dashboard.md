---
"@scoutui/web-app": minor
"@scoutui/web-shared": minor
---

Preview: a Tokens page lists each token set's tokens in use and hard-coded values, searchable and filterable by tier, type, component, match and flag, with filters kept in the address. Each token has its own page: the rule it breaks with one suggested alias, how it resolves, and the components that use it with the places to fix. A component's page gets a Tokens tab. It's hidden until you turn it on in your browser by opening any page with `?flags=tokens`; `?flags=-tokens` hides it again. The flag only hides the page, so anyone signed in can still reach the data. Scans that didn't read tokens show no data there.

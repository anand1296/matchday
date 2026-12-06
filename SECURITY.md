# Security

## Reporting

Please report vulnerabilities privately by opening a GitHub security advisory on this repository (Security tab → "Report a vulnerability"), or by contacting the maintainer directly. Please don't file public issues for security problems. We'll acknowledge reports within a few days.

## Data we hold

Name, username, date of birth (required); email and phone (optional); per-sport self-ratings; tournament data. Nothing else, and none of it is used for anything other than signing you in and running tournaments. Accounts can be deleted from the profile page.

## Known trade-off

Sign-in uses a username and a date of birth, which is **not a secret**. See [docs/DECISIONS.md](docs/DECISIONS.md#adr-3-username--date-of-birth-sign-in) for the mitigations and the recommended upgrade (a second factor for organisers) before using Matchday for anything high-stakes.

## What's in place

- Session tokens are random, stored only as SHA-256 hashes, sent in an HttpOnly, SameSite=Lax cookie (`__Host-` prefixed and Secure over HTTPS).
- State-changing requests require a custom `X-Matchday` header (CSRF defence).
- Sign-in and sign-up are rate limited (per address, and per username for sign-in).
- All SQL is parameterised; request bodies are size-limited and strictly decoded.
- Access logs never include bodies, cookies or query strings.
- Security headers (CSP, `nosniff`, frame denial, referrer policy, HSTS on Vercel).

# Secrets and production

Read when your task touches config, environment variables, keys, auth, payments, wallets, CORS or frontend variables. The `pre-commit` hook blocks environment files, key material, Stellar secret keys (`S...`) and common secret patterns, and the `secrets` job of CI scans the whole history with gitleaks, but they cannot catch everything.

Secrets (API keys, private keys, seed phrases, tokens, passwords, RPC URLs with embedded keys) never go in code, tests, fixtures, docs, comments, commit messages, logs or screenshots.

- **Project secrets** (`STELLAR_SECRET_KEY`, any CI or deployment token) live **only in environment variables**; every variable is listed in `.env.example` with an empty or dummy value and a comment.
- **User secrets** (the key of the account that signs) stay **outside our code**: the Varial extension holds it for the web app; for the command, `STELLAR_IDENTITY` names an identity of the stellar CLI, which signs and may hold the key in the system's secure store. The key of a throwaway account stays in the page's memory, and the visitor can discard it. Never in `localStorage`, `sessionStorage`, files or logs, and never sent anywhere. The user can replace or remove them, and is told when the identity cannot be used. The command also takes a testnet secret key from `STELLAR_SECRET_KEY`, in place of `STELLAR_IDENTITY`: it signs in memory, and never repeats either value in a message.
- **Nothing secret in the frontend.** Everything in `web/`, `VITE_*` variables included, ships to every visitor, and there is no server to hide a private call behind.
- **Production secrets** live in GitHub's encrypted secrets, never in a committed file. There is none today: GitHub Pages deploys with the workflow's own token. Separate keys for development and production.
- **Wallets:** a dedicated wallet for this project, on testnet whenever possible, holding only what the demo needs. Never a personal wallet.
- Never log secrets or full request headers; redact them in errors.
- Lock down production: no debug routes, no server the content security policy of [`vite.config.ts`](../../web/vite.config.ts) does not need, no admin function of the contract without its `require_auth`. If a server is ever added: no unauthenticated admin endpoint, no `*` CORS on routes that use secrets, rate limits on anything that spends money.
- **A committed or exposed secret:** stop and tell the user. The key must be revoked and rotated; removing it from history is not enough once pushed.
- A known false positive (a public, documented test key) can be allowed with a trailing `secret-scan:allow` comment, only with the user's approval.

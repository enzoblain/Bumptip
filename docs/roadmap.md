# Roadmap

Who builds what, and when, until the Stellar Hacks: Full Orbit submission. Every agent picks its task here and works only on it.

Last updated: 2026-12-27. All times are Europe/Paris (UTC+1). Days are targets: one Claude account is shared by four projects.

## Who is who
| Person | Role | Claude accounts | Time zone | Owns (folders) |
|--------|------|-----------------|-----------|----------------|
| enzoblain | Decisions, device tests, accounts, submission | 1 (shared) | Europe/Paris | everything |

## Milestones
| When | Milestone |
|------|-----------|
| Dec 27 | ✅ Riskiest assumption tested: npm accepted and signed a claim, and the contract took it: **go** ([npm-spike.md](npm-spike.md)). Its release is to come, after Dec 28, 12:24 UTC |
| Dec 28 | End-to-end demo on testnet |
| Dec 29, 09:00 | Crunch start |
| Dec 29, 20:30 | Merge freeze |
| Dec 29, 21:00 | Submission deadline |

## Shared groundwork (blocks everything else)
| # | Task | When | Depends on | Branch | Files | Done when | Status |
|---|------|------|------------|--------|-------|-----------|--------|
| T1 | Repository skeleton, CI, npm test package ready to publish and signature fetch script (hard) | Dec 25 | — | `feat/skeleton` | /, scripts/ | CI is green; `scripts/npm-spike` builds the test package and, once the user has published it, fetches and checks its registry signature. The go/no-go result is written in docs/npm-spike.md | ✅ PR 3. The check of a signature is now `bumptip verify` (T3), and the package was replaced in T13. The owner published it on Dec 27: **go**, see [npm-spike.md](npm-spike.md) |

## Track A — build · enzoblain, single account
Features, each merged into `main` when finished: `feature/claim` (T2, T3); `feature/app` (T4, T5). T1 and T6 to T21 go straight to `main`.

| # | Task | When | Depends on | Branch | Files | Done when | Status |
|---|------|------|------------|--------|-------|-----------|--------|
| T2 | Escrow contract: fund, claim, delay, release, refund, npm key rotation (hard) | Dec 26 | T1 | `feat/claim-escrow` | soroban/ | Unit tests cover a real npm signature, wrong name, altered address, replayed and older sequence, high-S signature, competing claim, expiry refund, scoped names | ✅ PR 4; interface in [contract.md](contract.md) |
| T3 | CLI `bumptip claim` and `bumptip verify` | Dec 27 | T2 | `feat/claim-cli` | cli/ | Claims the published test package on testnet from a clean clone | ✅ PR 5, merged with PR 6. The published package was claimed on testnet on Dec 27. **Still open**: its release, after Dec 28, 12:24 UTC, step 6 of [npm-spike.md](npm-spike.md). Reference in [cli.md](cli.md) |
| T4 | **UI** Web app: fund from package.json, package status, claim timeline | Dec 27 | T2 | `feat/app-web` | web/ | A visitor funds a package.json on testnet with Varial (formerly Freighter) and follows a claim; unknown and private packages are skipped with a reason; UI skills from docs/agents/ui.md applied, ux-audit clean | ✅ PR 7, on `main` with PR 9. **Still open**: the real extension (Varial, formerly Freighter) was not exercised, only a stub that answers in its place: try it by hand before the submission. Checked on testnet: a payment, a claim with test data, a refund and a release |
| T5 | Testnet deployment and one-command end-to-end demo (hard) | Dec 28 | T3, T4 | `feat/app-e2e` | scripts/, docs/, web/, .github/ | `npm run demo` replays funding, claim and three refusals on testnet and prints transaction links | ✅ PR 8, on `main` with PR 9. Demo, lifetimes (contracts kept until 2027-06-24) and recorded example: [testnet.md](testnet.md). Site live on GitHub Pages: <https://enzoblain.github.io/Bumptip/>. What the demo cannot show is open in T1 (npm) and T4 (wallet extension) |

## Assembly and submission
| # | Task | When | Depends on | Branch | Files | Done when | Status |
|---|------|------|------------|--------|-------|-----------|--------|
| T6 | README, limits, evidence table, live link | Dec 28 | T5 | `docs/submission` | README.md, docs/ | Every claim in the README links to a file or a transaction; a clean clone runs with one command; a final `vectorlab-ux-skills:ux-audit` of every screen has no open finding | ✅ PR 10: README, [submission.md](submission.md), live site checked. **Still open**: the DoraHacks submission and the optional video |
| T7 | **UI** Split the payment page and cover it with component tests; refund button that appears by itself; review leftovers | Dec 25 | T6 | `refactor/web-fund-page` | web/, scripts/npm-spike/, README.md, docs/ | Component tests written before the split pass after it; refund and release buttons appear without "Refresh"; `npm run spike:build` works before and after the publication | ✅ PR 11 |
| T8 | **UI** Quality round: small files and tests for every important screen of the web app. The CLI part is PR 15 | Dec 26 | T7 | `refactor/web-split` | web/, docs/ | No file of `web/` over the limits of [hygiene.md](agents/hygiene.md); same built CSS and same page content as before; component tests for the find, package and pay pages, refunds, releases, the header and the wallet panel | ✅ PR 16 |
| T9 | **UI** A refund or release whose result is not known is no longer offered again: it is followed after a reload and in other tabs, as payments are | Dec 26 | T8 | `fix/unconfirmed-escrow-actions` | web/, docs/ | What is followed has tests that fail without the fix; other tests guard that other packages, tokens and accounts are not blocked; a late answer about an older transaction, payments included, never erases a newer one; the page works without browser storage | ✅ PR 17 |
| T10 | Split the contract and its tests into small files; CI checks file sizes | Dec 26 | T9 | `refactor/contract-split` | soroban/, .github/, docs/ | No file over the limits of [hygiene.md](agents/hygiene.md) and no exception; the Wasm keeps the hash deployed on testnet; same tests as before; the `file-size` job blocks a merge into `main` | ✅ PR 18 |
| T11 | Guarantees that no test covered, duplicated testnet code, dependency audit in CI, public vectors for the cryptography written by hand | Dec 26 | T10 | `fix/cli-guarantees` | cli/, scripts/, web/src/wallet.ts, soroban/, .github/, docs/ | Each new test fails when the code it covers is broken; one connection and one friendbot function for the CLI, the scripts and the web app; the `audit` job blocks a merge, with two exceptions explained in [audit.toml](../soroban/.cargo/audit.toml); the Wasm keeps the deployed hash | ✅ PR 19 |
| T12 | **UI** Payment hook split by job, and tests for what broke unnoticed: a second press during the signature, the sample, dropped files, the draft, the copy button, the site's security policy | Dec 26 | T11 | `refactor/web-payment-hooks` | web/, scripts/demo/, soroban/src/npm.rs (a comment), docs/ | Tests written before the split pass after it, and fail when the code they cover is broken; a payment stored by the version already online is still followed; the Wasm keeps the deployed hash | ✅ PR 20 |
| T13 | npm package with real code, `bumptip-claim-version`, and its claim, ready for the owner to publish | Dec 26 | T12 | `feat/npm-test-package` | scripts/npm-spike/, cli/src/core/claim-version.ts, docs/ | Both versions build, install in an empty folder and pass `npm publish --dry-run`; the claim comes from the code that authors use; [npm-spike.md](npm-spike.md) gives each command, its expected result and what npm's own documents say | ✅ PR 21. Published by the owner on Dec 27 |
| T14 | Second pass on small defects: unchecked stored draft, the same logic or constant written twice, a site published before `ci` ended, examples of another product in the agent rules, scripts without tests | Dec 26 | T13 | `fix/second-pass` | web/, scripts/, cli/test/, soroban/src/storage.rs (comments), .github/, docs/ | Each new test fails when the code it covers is broken; the site is published only once `ci` passed on the same commit; the Wasm keeps the deployed hash and `npm run spike:build` its output | ✅ PR 22. The linter came later, with PR 25 |
| T15 | First impression: README opening, sourced figures, contestable claims, submission text | Dec 26 | T14 | `docs/first-impression` | README.md, docs/, web/index.html (description) | Every figure was read at its source and dated; the submission text answers each judging criterion and holds no internal note; the README is no longer than before | ✅ PR 23 |
| T16 | **UI** Bounded claim numbers: a claim is at most 100 above the standing one, so an owner can take a stolen claim back for good (hard) | Dec 26 | T15 | `feat/bounded-claims` | soroban/, cli/, web/, scripts/demo/, contracts/, docs/ | The contract tests tell the whole story of a theft and a recovery; the CLI never submits another address's claim unasked; one shared function applies the rule in the CLI and the web app; `npm run spike:build` keeps its output | ✅ PR 26: both escrows deployed again on 2026-12-26, example and proofs made again ([testnet.md](testnet.md)) |
| T17 | **UI** A message ready to copy for the author of a package that money waits for; the app sends nothing | Dec 27 | T16 | `feat/tell-author` | web/, cli/src/core/registry.ts, README.md, docs/ | The message is on the page of an unclaimed package and after a payment to one, never for a claimed package or test data; a link from npm is shown only if it is an https page of a known code host; no new request | ✅ PR 27. **Still open**: nobody has sent the message to an author |
| T18 | **UI** Leftovers: shared hooks split by subject, one sentence per state for payers, guarantees that no test covered, true reasons when the network refuses a transaction, an amount in XLM that leaves nothing for the fee, actions pinned by commit | Dec 27 | T17 | `refactor/leftovers` | web/, cli/src/core/, soroban/src/test/lifetimes.rs, .github/workflows/ci.yml | Each new test fails when the code it covers is broken; the page keeps its texts; no new request; the Wasm keeps the deployed hash | ✅ PR 28 |
| T19 | **UI** Small XLM shares explained (an address without an account cannot receive less than 1 XLM), and texts that said too little: who sends the money, the refund window that a claim opens, collecting from the command line | Dec 27 | T18 | `fix/small-shares` | web/, cli/src/core/escrow-errors.ts, README.md, docs/ | The form hints at the limit without blocking the payment; token error 14 says what to do; each new test fails when the code it covers is undone; `docs/images/claim.jpg` shows the four steps | ✅ PR 29 |
| T20 | **UI** The first real claim, told everywhere: npm accepted and signed a claim version, and the contract took it | Dec 27 | T19 | `docs/npm-claim-proof` | README.md, docs/, cli/, web/, scripts/demo/ | No text says that npm was not tried; what is still unproven is written with its date; npm's temporary version and a version with several signatures are tested | ✅ PR 30. **Still open**: the release, after Dec 28, 12:24 UTC |
| T21 | A judge's five points: modes that could be crossed unnoticed, limits that only a comment explained, signing written twice, relative imports between packages, spam and Drips' Stellar Wave in the README | Dec 27 | T20 | `fix/judge-points` | cli/, web/, scripts/, soroban/src/ (a test, a comment), README.md, docs/ | Each new test fails when what it protects is broken; the imports leave the site's bundle as it was; the Wasm and the output of `npm run spike:build` keep every byte; the new sentences were read at their sources and dated | ✅ PR 31 |
| T22 | **UI** Readers' findings: `verify` checks the key that the contract uses now, aliases with a range, amounts taken from receipts, a file that cannot be read, a list with every package left out | Dec 27 | T21 | `fix/reader-findings` | cli/, web/, docs/ | Each new test fails when the code it covers is undone; no amount is shown that the contract did not give; `claim` and `verify` agree on the key | ✅ PR 32 |
| T23 | **UI** Scripts and CI: a new pull request title is checked, balances are extended even after a week without events, a fake publication never reads a folder as an npm package, and the refusal to pay twice says what is true in the same tab | Dec 27 | T22 | `fix/scripts-and-ci` | .github/workflows/ci.yml, scripts/, cli/test-registry/, web/src/pending.ts, docs/ | Each new test fails when what it protects is broken; `npm run spike:build` gives the same files; the payment lock is unchanged | ✅ PR 33 |

## Crunch mode (from Dec 29, 09:00)
- Only demo-path fixes on `hotfix/...` branches; merge freeze at 20:30; submission at 21:00.

## Interface tasks
Tasks marked **UI** follow [docs/agents/ui.md](agents/ui.md). Load these skills with the Skill tool before writing code: `vectorlab-ux-skills:defaults`, `vectorlab-ux-skills:anti-slop`, `ui-ux-behaves:ui-ux`, plus the ones listed there for the component. Load `vectorlab-ux-skills:page-patterns` before any new page. Run `vectorlab-ux-skills:ux-audit` before opening the pull request.

## Parallel-work rules
- One root folder per component. Smart contracts live in `soroban/`; `contracts/` holds the example data exchanged between components, tested from both sides.
- The task that creates a component adds its CI job in the same pull request and lists it in the `needs` of the final `ci` job.
- One task = one Claude Code session, in its own worktree.
- Two tasks run at the same time only if their files do not overlap.
- Contract interfaces are fixed by the contract task; changing one afterwards means updating every task that depends on it first.
- When a task changes status, update its row here in the same pull request.

## If we fall behind
Cut in this order: visual polish, secondary screens, then any case that is not in the demo script. Never cut the one-command launch, the refusal tests or the written limits.

# Repository hygiene and code comments

Read when your task adds files, dependencies or folders, and before opening a pull request. Judges read the repository.

- No dependencies, build output, caches, logs, coverage, OS or editor files: they belong in `.gitignore`.
- No file over 5 MB (the hook blocks it): compress images, link videos.
- No scratch files: personal notes, temporary scripts, debug output, agent plans (`docs/roadmap.md` is the only plan kept), `test.js`, `old_*`, `*_copy`, `*_v2`, backups.
- No dead code: remove unused files, functions, dependencies and commented-out blocks. `npm run lint` finds unused variables, and promises whose failure would go unnoticed ([`.oxlintrc.json`](../../.oxlintrc.json) says why there are so few rules).
- No unused template or scaffolding leftovers (default logos, sample pages, placeholder tests).
- A clear folder structure, described in the README.

## Code quality

- **Small files.** 300 lines at most for a source file, 500 for a test or a stylesheet; the `file-size` CI job checks it on every pull request. Split by responsibility while you write, not at the end: one screen, one state machine or one API client per file. An exception (generated code) goes in `.github/large-files.txt` (created with the first exception) with its reason, and needs the user's approval.
- **Every important screen has a component or browser test**: the main path, one error, and a reload in the middle of an action. Anything that sends money is also tested for a double click, a second tab and an unknown result, so that it never pays twice.
- **Test behavior, not source text.** A test that compares exact CSS or code strings proves nothing.
- **No duplicated logic.** Look for an existing helper before writing one; the second copy becomes a shared function.
- **No hand-written cryptography** when a maintained library or a platform function does it. If there is no choice, say so in the README limits and test it with official vectors.
- **Dependencies are current**: the audit command of each package manager reports no known vulnerability, in every folder that has a lockfile (`npm audit` at the root, `cargo audit` in `soroban/`). The `audit` CI job runs both on every pull request. Two Rust advisories are ignored, because nothing they affect is in the contract: [`soroban/.cargo/audit.toml`](../../soroban/.cargo/audit.toml) gives the reasons. It also explains the warnings that `cargo audit` prints without failing (unmaintained or unsound crates), `heapless` included, which is in the contract's dependencies.

### When a new advisory turns `audit` red

It can happen without any change here, even on the last day. The deployed contract and the live site stay as they are: only merges are blocked. Never disable the job or make it optional.

1. Read the advisory, and find what brings the package in: `npm ls <package>`, or `cargo tree -i <crate>` in `soroban/`.
2. If a patched version exists, take it, in its own pull request: `npm audit fix` without `--force`, an entry in `overrides` of the root `package.json`, or `cargo update -p <crate>`. The `soroban` job checks that the contract still builds to the deployed code. If it does not, undo the update.
3. If none exists and what we run or ship is not affected, ignore this one advisory, with the reason next to its ID. For Rust, in `soroban/.cargo/audit.toml`. npm has no such list: ask the user before adding an exception for that ID to the job.
4. If what we ship is affected, or if time is short, tell the user at once: they decide between fixing, removing the dependency and submitting as it is. In the merge freeze, nothing is merged for this unless they ask for it.

## Comments

- Explain **why**: intent, constraints, non-obvious decisions, workarounds for known SDK issues (with the issue link).
- No commented-out code; a `TODO` says what is missing and why it is deferred.
- Public functions, classes and modules have a docstring (JSDoc, rustdoc, NatSpec...) with purpose, parameters, return value and errors.

## Before ending a session

- Build passes, tests run; no scratch files, debug output or dead code left.
- No secret outside environment variables, and no personal path (`/Users/<name>/...`, `/home/<name>/...`) in any file.
- `CLAUDE.md` matches the repository: commands, folders and hosting, with no `TBD` for something that now exists. It is public, and judges read it.
- README and docs reflect the change (`docs/agents/docs.md`).
- Commits are conventional, on a task branch; the PR is open, with a review requested when required.
- The roadmap row and PR body say everything the next session needs.

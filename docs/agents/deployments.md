# Deployments

Read when your task touches hosting, CI deploys, or merges to `main` during the hackathon. The web app is a static site on GitHub Pages, under `/Bumptip/`.

- **Only `main` deploys**, through [`.github/workflows/pages.yml`](../../.github/workflows/pages.yml): when `ci` succeeds on a push to `main`, it builds `web/` from that same commit and publishes it. If `ci` fails, nothing is published. A commit that `main` has already moved past is skipped: the next one brings its changes, once its own `ci` passes. Check a branch locally (`npm run build:web`, `npm run dev`).
- **Push a branch when its pull request is ready for review,** not after every commit; review fixes go in one push.
- **Never deploy by hand** when a merge to `main` will deploy anyway.
- **Check that each merge to `main` deployed,** a few minutes later, since `ci` runs first: `gh run list --workflow pages.yml --limit 1`. `skipped` means that `ci` did not pass, or that `main` moved on. To try again, re-run the failed run of `ci` or of `pages`: just before publishing, `pages` compares its commit with the head of `main`, and fails with "Nothing published" if `main` moved on, so an old run cannot put an older site back. The run of the newer commit then publishes. If a run failed for another reason, tell the user at once: the site still shows the previous version.

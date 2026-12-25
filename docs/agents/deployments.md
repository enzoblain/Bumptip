# Deployments

Read when your task touches hosting, CI deploys, or merges to `main` during the hackathon. The web app is a static site on GitHub Pages, under `/Bumptip/`.

- **Only `main` deploys**, through [`.github/workflows/pages.yml`](../../.github/workflows/pages.yml): each push to `main` builds `web/` and publishes it. Check a branch locally (`npm run build:web`, `npm run dev`).
- **Push a branch when its pull request is ready for review,** not after every commit; review fixes go in one push.
- **Never deploy by hand** when a merge to `main` will deploy anyway.
- **Check that each merge to `main` deployed:** `gh run list --workflow pages.yml --limit 1`. If it failed, tell the user at once: the site still shows the previous version.

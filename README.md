# Codestead

See how any GitHub repo is built, step by step. Paste a repository link and Codestead:

- **App preview** runs the repository's web app (or its live site / README) in a sandbox.
- **Summary** explains the project in **English or Roman Urdu** (switch at the top): what it is, how it works, what is inside the codebase, what it is built with and what it does. It is generated from file names, manifests (`package.json`, `requirements.txt`, …) and the README, not by an AI model.
- **City build** turns the codebase into a 3D city and builds it in stages: Foundation (config) → Engine room (logic/API) → Interface → Look & feel → Tests → Docs. Each stage raises its buildings one by one, the building under construction glows coral, and a sticky note explains what that building does. Play, pause, step, change speed or skip.
- **Create poster** (after the build) renders a 1080 × 1350 PNG with the city, the build stages, languages and stack, ready to download and share.

## Run locally

Use Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Paste a GitHub repository URL or enter `owner/repo` and choose **Open app preview**.

- **Running app** opens first when the repository has a runnable browser entry. It renders HTML, CSS and JavaScript in an isolated iframe, including links to other HTML pages in the repository. Local ES modules, TypeScript and JSX can use the included React runtime. Browser storage lasts for the current preview session. **Open full preview** opens the running app in a dedicated tab.
- **Project review** builds an interactive overview from the repository README, HTML headings and file list. Search and read files from the pinned revision inside the review.
- **Live site** opens a configured project website or GitHub Pages URL when one is discoverable. Use a separate browser tab if the site blocks embedding.
- **README & files** shows repository setup documentation and links to the source at the same revision.

Select **Code city** to explore the 3D map. Hover over a building for a quick preview, click or tap it to pin its file details, and press `/` to find a file by path.

- **Repo tour** goes through a README or docs file, a likely entry point or source file, and a test when one is available. Each stop moves the camera to the corresponding building.
- **Timeline** scrubs the sampled commits and highlights their changed buildings in amber. Select a changed file to focus on it.
- **File types** highlights Source, Tests, or Docs while keeping the rest of the city visible.
- **Dependency view** traces outgoing relative JavaScript and TypeScript imports to files already in the map.
- **Copy link** saves the map revision, selected file, and camera. A localhost link can reopen on the same running local site. **Download PNG** saves a shareable image.

```sh
npm run build
npm run preview
```

Both local commands provide the GitHub API route through the Vite server. Public repository loading requires this route. When the GitHub API quota is reached, the server can read the file list from a public source archive up to 12 MiB. The preview fetches at most 48 files and 3 MiB per page. Larger projects and apps that require package installation, backend services or external requests can still use a published site and README when available.

For a repository you already run locally, set `REPO_PREVIEW_LOCAL_APPS` in `.env.local` to a JSON object keyed by `owner/repo`. Each entry has a trusted loopback `url`, an absolute Git `checkout` path, the full Git `revision` the running app uses, and its `branch` name. Repo Preview uses that checkout to read the pinned file tree and displays the registered local service. The service runs separately and retains its normal backend and access controls.

## Data and limits

- The map uses the default branch at a pinned revision. Height represents file size in bytes on a logarithmic scale.
- The viewport shows up to 1,600 eligible files and marks truncated views. Common binaries, lockfiles, generated folders and symlinks are excluded.
- Recent activity is measured across up to 30 commits. Partial scans are labeled. The heatmap measures change frequency.
- Dependency view supports source files up to 256 KB and resolves relative paths with common JavaScript and TypeScript extensions and index filenames. It covers static imports, re-exports, and literal dynamic imports and require calls.
- Public repositories work without signing in. For private repositories, sign in on this computer with `gh auth login --hostname github.com` or set a server-side `GITHUB_TOKEN` or `GH_TOKEN` with read access to the repository contents. The server reuses the active GitHub CLI credential, keeps credentials out of the browser, and restricts its API to same-origin loopback requests.
- Private files are read from authenticated GitHub blob endpoints at the selected revision. Repo Preview shows a running app when it can load that revision's web frontend. Repositories that need a custom build, external backend or credentials can still be explored through Project Review and the source browser.

MIT licensed.

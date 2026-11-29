# Codestead

**Paste any GitHub repository and watch it build itself as a 3D city — then read, ask and share it, without cloning.**

![A repository being built as a city, with a sticky note explaining each step](docs/demo.gif)

## What you can do

| | |
|---|---|
| **App preview** | Runs the repository's web app in a sandbox. Repositories without a web page get a generated preview of their 3D models and images. |
| **Summary** | A short explanation in your language. With an AI key it reads the code; without one it uses file names, manifests and the README. |
| **City build** | Buildings rise step by step, **by layers** or from the **real commit history**, with sticky notes, colour themes, a **video export** and a poster. |
| **Code** | Every file with search. Hover a building to peek, click it for its code, zoom in to see the code on its wall. |
| **Ask the city** | Ask questions about the repository; file names in the answers jump to their building. |
| **Share** | `your-site/owner/repo` opens a repository directly, and a README badge links to it. |

![A finished repository city](docs/city.png)
![The code browser](docs/code.png)
![A generated preview of a repository's 3D models](docs/generated.png)

## Run it locally

Node.js 22 or later.

```sh
git clone https://github.com/Ayesha-Ramzan/codestead.git
cd codestead
npm ci
npm run dev
```

Open the printed URL, paste a repository link or `owner/repo`, and pick a tab.

## AI (optional, any provider)

Click the **AI** button and paste a key. The provider is detected from the key — Google Gemini (has a free tier: [get a key](https://aistudio.google.com/apikey)), OpenAI, Anthropic, Groq, OpenRouter, Mistral, xAI, DeepSeek or Together — and a model is chosen from your account's live model list. When running locally you can also point it at any OpenAI-compatible URL.

A key typed in the app stays in your browser and is sent only to your Codestead server, which calls the provider. To configure the server instead, copy `.env.example` to `.env.local`. Using AI sends README text and source files of the open repository to the provider you chose.

## Languages

English and Roman Urdu are written by hand. Other languages are translated on your device by Chrome's built-in translator, where available. AI features answer in the selected language.

## Private repositories

Locally, sign in with `gh auth login --hostname github.com` or set `GITHUB_TOKEN`. Public deployments never show private repositories.

## Deploy

```sh
npm ci
npm run build
PUBLIC_HOSTS=your-domain.example npm start
```

Or use the included `Dockerfile` on any Node or container host (Render, Railway, Fly.io, a VPS). The server needs a long-running Node process; static-only hosting is not enough.

| Variable | Purpose |
|---|---|
| `PUBLIC_HOSTS` | Domains allowed to use the API (comma separated). Render and Railway domains are added automatically. |
| `GITHUB_TOKEN` | Recommended: raises GitHub's limit from 60 to 5,000 requests an hour. Use a token **without** access to private repositories. |
| `AI_API_KEY`, `AI_SHARE_KEY=true` | Optional: let visitors use your AI key. You pay for their usage. Without `AI_SHARE_KEY`, visitors add their own. |
| `TRUST_PROXY=true` | Set only behind a proxy you trust, so rate limits see the visitor's address. |
| `PORT` | Defaults to 3000. |

The public server never uses the GitHub CLI login, refuses private repositories and custom AI URLs, limits requests per visitor, and answers API calls only for its own site.

## Develop

```sh
npm test        # unit tests, including the access and URL security checks
npm run build   # type check, app build, server build
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Limits

- The city shows up to 1,600 files; binaries, lockfiles and generated folders are excluded.
- Real history samples up to 16 commits (8 without a GitHub token), so a file's date is the first sample that contains it. Renamed files appear when their current name does.
- Source previews fetch at most 48 files and 3 MiB per page. Apps that need installation, a backend or credentials cannot run here.
- Video is saved as MP4 or WebM, depending on the browser. Keep the tab visible while recording.

## License

[MIT](LICENSE)

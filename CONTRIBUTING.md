# Contributing to Codestead

Ideas, bug reports and pull requests are welcome.

1. Open an issue that describes the problem or idea.
2. Run `npm ci`, then `npm run dev`.
3. Keep changes focused. Run `npm test` and `npm run build` before opening a pull request.

## Where things live

| Path | Contents |
|---|---|
| `src/CityScene.tsx`, `src/layout.ts`, `src/streets.ts` | 3D city and build animation |
| `src/analyze.ts`, `src/history.ts` | Build stages and the built-in summary |
| `src/ai.ts`, `src/AiUi.tsx`, `server/ai.ts` | AI providers and features |
| `server/github.ts`, `server/preview.ts` | GitHub reading and sandboxed previews |
| `server/main.ts`, `server/access.ts` | Production server and access rules |

## Security

Repository content is untrusted. Previews stay in a sandboxed frame, AI prompts treat repository text as data, and credentials never reach page code that runs repository content. Please report security problems privately to the maintainer instead of opening a public issue.

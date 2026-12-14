# LLI Showcase

Static read-only trace viewer for sharing selected [LLM Interceptor](https://github.com/chouzz/llm-interceptor) sessions on Cloudflare Pages.

## Adding a New Session

1. Export a session from your local `~/.lli/lli.db` into `traces/`:
   ```bash
   lli export <session_id> -o ./traces/<session_id>
   ```
2. Review the exported JSON files with `git diff` to make sure no local secrets or private paths are exposed.
3. Commit and push — Cloudflare Pages runs `npm run build`, which scans `traces/` via `scripts/build-index.mjs` to generate `public/api/sessions.json` and builds the static bundle in `dist/`.

## Local Preview

```bash
npm install
npm run build
npm run preview
```

## Cloudflare Pages Settings

- **Build command**: `npm run build`
- **Build output directory**: `dist`

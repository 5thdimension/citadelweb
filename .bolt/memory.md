# Project memory

## Product intent & audience

- **CitadelOS**: an existing web-based "OS" shell app (sidebar, HUD, Apps pages) migrated into this environment. Likely a personal/hobby web desktop project.
- Audience inferred: the owner running it locally via preview; not a new build from scratch.

## Brand personality & voice

- Inferred: techy, system/shell-like aesthetic consistent with a "web OS" concept. No explicit brand voice known yet.

## Visual design & UX direction

- App UI includes: a sidebar, a HUD, and Apps pages — suggesting a desktop-shell layout (persistent navigation + status/HUD area + app views).
- Retains its original stylesheet/script/link structure; visual identity lives in existing files, not restyled by tooling.

## Decisions, constraints & rationale

- Project was authored for a server hosting assets under `/webui/...` and `/webos/...` paths.
- Original project had no `package.json`; one was added to enable the build/preview tooling.
- Bundled preview did not resolve the app's original paths, so setup was switched to serve files as-is (static serving) rather than a bundler-based build.
- A build/mapping config transparently remaps old-style links (stylesheets, scripts, app configs, icons) to actual project file locations, so `index.html` serves at the root without modifying app source paths.
- Setup verified: compiles and mapping logic works; preview loads the CitadelOS shell.

## Open questions & assumptions

- Whether the preview renders fully — a blank screen could indicate a specific resource failing to load; pending user confirmation.
- Assumption: preserving original `/webui/`/`/webos/` paths unmodified is preferred over refactoring the app's asset references.
- Unknown: full feature scope of CitadelOS, intended hosting target, and any backend dependencies.
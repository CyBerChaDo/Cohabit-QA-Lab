# Project notes

## Running the browser suite on this host (Alpine/musl sandbox)

- Playwright's bundled `chrome-headless-shell` is glibc-built and cannot run here (`ENOENT`).
  Use the system browser instead: `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npx playwright test …`.
- The override is applied in `configuration/projects.ts` (`browserLaunchOptions`) and must stay nested
  under `launchOptions` in `playwright.config.ts` — spreading `executablePath`/`args` into `use` directly
  is silently ignored by Playwright.
- The system chromium only reaches a page with `--no-sandbox --disable-dev-shm-usage --disable-gpu
  --use-gl=swiftshader` (no `/dev/shm`, no GPU in this container). Without them the browser process
  starts but never answers the CDP handshake.
- `npm run probe:browsers` honours the same variable, so the recorded verdict describes the binary the
  suite will actually launch.

## Test tagging

- Catalog IDs bind through the explicit `{ tag: ['@ID', …] }` option, not the title. Playwright parses
  inline title tags with `/@[\S]+/g`, so `"@INFRA-021: …"` produces the tag `@INFRA-021:` (colon
  included) and the safety guard rejects it as "declares no catalog ID tag".

## Verification commands

- `npm run ci:static:independent` — all Git-independent checks (typecheck, assets, HTTP smoke, discover, audit).
- `npm run verify` / `npm run ci:static` fail here on the git-dependent checks (no git repo in this sandbox).

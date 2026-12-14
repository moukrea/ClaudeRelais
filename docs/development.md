# Working on Claude Relais

[Install](../README.md#install) · [Français](development.fr.md) · [User guide](guide.md) · [Deployment](cloudflare.md) · [Measurements](benchmarks/README.md)

Use Linux with Node.js 22.19 or later, Git, npm and working unprivileged user namespaces for Bubblewrap.
Run these commands from the repository root. The build prepares the CLI in `dist/` and the dashboard in
`build/web/`. A symlink created by `install.sh` uses that build, so finish active jobs before replacing it.

```sh
npm ci --include=dev
npm run check
npm run test:https
```

The suite uses a system Chrome or Chromium under `/usr/bin`. Set `CHROME_BIN` to select another executable,
or run `npx playwright install --only-shell chromium` when no system browser is available. The HTTPS
test also uses OpenSSL and curl.

For the same UI checks on Firefox and WebKit, install both Playwright engines and their Linux
dependencies, then run each suite from the repository root. WebKit skips the optional diagnostic
screenshots because Playwright injects an inline style for those captures. All assertions and the
dashboard’s content security policy remain active.

```sh
npx playwright install firefox webkit
RELAIS_UI_BROWSER=firefox npm run test:ui
RELAIS_UI_BROWSER=webkit npm run test:ui
```

| Command                         | What it exercises                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run build`                 | TypeScript, local web assets, IBM Plex fonts and CLI                                      |
| `npm test`                      | CLI, Git worktrees, project access and ticket lifecycle                                   |
| `npm run test:ui`               | Playwright against disposable SQLite data, the guide and the interactive proposal         |
| `npm run test:cloud`            | Local Wrangler, D1, CLI clients and a deploy dry run                                      |
| `npm run test:https`            | Browser sign-in through a local TLS Worker, asset types, membership checks and revocation |
| `npm run check`                 | Formatting, Node tests, the guide build check, the cloud test and Playwright              |
| `node scripts/probe-claude.mjs` | The installed Claude Code binary with a loopback provider and isolated settings           |

`npm run test:terminal` also opens the actual Claude Code terminal in a pseudo-terminal using Linux `script` or Python 3, a loopback provider, a synthetic Git repository and a temporary home. It runs `claude-relais` without arguments from a project subdirectory and a workspace, then checks the exact integration commit and clean base branch. The workspace test posts a question while the terminal is idle and checks that one terminal alert appears and the status line refreshes without a lead request. Five runs cover compact approval, deferral followed by chat approval, workspace dispatch and two setup flows. A single repository and a workspace with two projects both allow work to start immediately in the same conversation. A streaming host can request forms by setting `RELAIS_REVIEW=form` with `--input-format stream-json --output-format stream-json --permission-prompts host` and handling MCP elicitation. Never auto-approve these requests.

These checks require no paid inference. The [live benchmark](benchmarks/README.md) is a separate,
explicit opt-in. Never use a real codebase, credentials or customer data as benchmark fixtures.

## Local coordination accounting

To inspect your own Claude Code history, select the log directories for the projects you want to measure. This optional script runs locally. It makes no model calls and prints aggregate counts only.

```sh
node scripts/measure-coordination.mjs \
  --from 2026-01-01T00:00:00Z --to 2026-01-31T00:00:00Z \
  /path/to/selected-claude-log-directory
```

- The interval includes the start and excludes the end. The script visits `.jsonl` files recursively, including subagents, and skips symlinks. It keeps the highest value of each usage counter per request ID, falling back to the assistant message ID.
- `send` counts requests containing `SendMessage`. For custom messaging integrations, pass the tool name suffix and inbound message marker, for example `--send-tool team_send --incoming-prefix "[team bridge]"`. `afterIncoming` counts the first assistant request after a recognized incoming message in the same log. A human message ends this attribution. `sendOrReceive` counts the union once. `questions` covers `AskUserQuestion` and optionally a named shell command such as `--ask-command "team ask"`.
- `invalidLines` counts unreadable candidate records across all dates. `missingUsage` counts assistant records in the interval without a usable ID or token report. Missing markers and incomplete logs can lower the counts.
- Read input, output, cache reads and cache writes separately. These requests may also do useful work. Their combined volume cannot establish the cost of the messages alone or predict a saving. For that, compare the same tasks with and without Relais, including the lead and the checks, and keep only equivalent outcomes.

Keep the raw logs private. The script never uploads them.

## Preview the dashboard

```sh
npm run build
claude-relais demo --open
```

Use `node bin/claude-relais.mjs demo --open` without the symlink. The CLI serves a fresh demo on
a free loopback port. Stop it with Ctrl+C. If your browser does not open, enter the URL and one-time
code printed in the terminal. Use `--lang en` for English sample tickets. **Settings** changes the
interface language separately from the contents of tickets.

The local HTTP server and the Cloudflare Worker serve the same allowlisted build. Add new web modules
and resources to `src/core/api.ts`, include any new media types in `src/local/client.ts`, and keep
scripts, styles, icons and fonts on the same origin. The browser only reads tickets. It authenticates
and signs out using the session endpoints.

## Preview the guide

Edit English and French together in `scripts/guide/`. Rebuild the generated pages, theme and local assets before committing.

| What you want to change                  | Where to edit                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Menus, tooltips and sliding selections   | `public/controls.css` and `public/controls.js`. The guide copies them and the offline proposal embeds them. |
| Navigation, search and directory picker  | `docs/ui/site.js` and `docs/ui/site.css`                                                                    |
| Walkthrough, question routes and artwork | `scripts/guide/film.mjs`, `questions.mjs` and `illustrations.mjs`                                           |
| Motion, timing and playback controls     | `docs/ui/motion.css` and `docs/ui/motion.js`                                                                |

Use `data-picker` around a labelled select, `data-rail` on a selection group and `data-tip` for short hints. Dispatch `relais:paint` when replacing controls. A stable rail name preserves the indicator's position across a dashboard redraw.

```sh
npm run guide
npm run guide:check
npm run guide:preview
```

Open the printed URL. The preview mirrors the `/ClaudeRelais/` project path. The root follows the browser language. Explicit `en/` and `fr/` links can be shared. The theme follows the system with a dark fallback. Test keyboard navigation, reduced motion, narrow screens and both languages. GitHub Pages serves `/docs` on `main` with `.nojekyll`. It has no connection to the ticket database.

```sh
npx playwright test tests/guide.spec.mjs
RELAIS_GUIDE_URL=https://moukrea.github.io/ClaudeRelais/ npx playwright test tests/guide.spec.mjs
```

The first command starts an isolated preview. The second runs the same browser checks against the published guide.

Try `#demo`, `#express` and `#questions` in the preview. Exercise both answers, check the diff and verify that playback stops before delivery. The walkthrough uses sample data. Its buttons never open a real ticket or call a model. Keep the text version readable with JavaScript disabled.

## Product assets

`assets/logo.svg` is the monochrome ticket glyph. Its burst is cut through the ticket. The dashboard
colours that mask and `assets/squircle.svg` with the selected accent and theme. The favicon, touch
icon and README use the default coral. The [IBM Plex licences](licenses) cover the bundled font subsets.

```sh
npm run assets
```

This regenerates `assets/icon.svg` and `assets/icon-256.png`, builds the project and starts an isolated
CLI demo per language. Playwright renders the two wordmarks and the four light and dark screenshots
at twice the display resolution. The screenshots use a 1080 × 700 viewport with 60 pixels of transparent
padding per side. The [user guide](guide.md) includes additional captures of the projects, mobile and
usage views in both languages. New ticket identifiers and dates are expected. Check all images before committing them.
Never take documentation screenshots from an actual local or team profile.

## Cloudflare

`npm run deploy -- --dry-run` checks the Worker package without publishing it. Read the
[deployment guide](cloudflare.md) before creating resources, applying migrations or enrolling devices.
Each person needs a separate account. Each machine needs its own device credential.

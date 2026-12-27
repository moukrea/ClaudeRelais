# Working on Claude Relais

[Install](../README.md#install) · [Français](development.fr.md) · [User guide](guide.md) · [Deployment](cloudflare.md) · [Measurements](benchmarks/README.md)

Use Linux with Git, Rust 1.91 or later, Cargo, a C toolchain, CMake, Node.js 22.19 or later, npm, tmux and Bubblewrap with working user namespaces. Terminal tests use `script` from util-linux or Python 3. Run the following in a fresh checkout.

```sh
npm ci --include=dev
npm run check
npm run test:https
npm run test:terminal
```

`npm ci` prepares `build/web/`. Rust embeds those files when it builds `target/debug/claude-relais`. Use that binary to test a change. `npm run build` leaves your installed command alone. To install a release build from a checkout, use `./install.sh --from-source --no-setup` after finishing active jobs. End users can install the published native binary without a development toolchain.

The window, `claude-relais-app`, is a second crate in `crates/relais-app`. It needs the GTK 3 and WebKitGTK 4.1 headers (`libgtk-3-dev` and `libwebkit2gtk-4.1-dev` on Debian and Ubuntu), so plain `cargo build` and `cargo test` leave it out. Build it with `cargo build -p claude-relais-app` and try it without any profile with `target/debug/claude-relais-app --demo`. Its frame, update dialog and own pages live in `crates/relais-app/ui/`. The app adds them to whatever dashboard it shows, so a team server needs no matching version. `RELAIS_APP_TRACE=1` prints the start of each message the page sends to the window.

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

| Command                 | What it does                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `npm run build`         | Web assets, IBM Plex fonts and the Rust CLI                                                  |
| `npm run typecheck`     | Types of the Worker and the dashboard, without writing any file                              |
| `npm run format`        | Formats Rust, TypeScript, scripts, tests and docs in place. `bench/` is left out             |
| `npm test`              | Rust unit tests, local SQLite service contract and CLI integration tests                     |
| `npm run test:ui`       | Playwright with a disposable dashboard, the Questions window and the guide                   |
| `npm run test:cloud`    | Local Wrangler, D1, Durable Object, two-device handoff and a deployment dry run              |
| `npm run test:https`    | Browser sign-in, refused writes, WSS signals to Rust and Chromium and loss of project access |
| `npm run check`         | Formatting, `npm test`, Clippy, guide consistency, local Cloudflare and Chromium             |
| `npm run test:terminal` | Installed Claude Code, a loopback provider, real terminals and isolated settings             |

The terminal suite uses a temporary home and synthetic Git repositories. Nine interactive runs check startup inside a project, a workspace, first use, a ticket done in the conversation, idle alerts, deferral, approval and the actual integration commit. The agent checks cover terminal input, native permission prompts, resumption and the request limit. The final fixture run uses a local test double.

Run these checks after building to exercise automatic turns with the installed client. A loopback provider returns scripted responses and the clock runs in seconds. The first three cases check the pending decision, its single refresh and the end of refreshes after delivery. The last two introduce a question while the terminal is idle and verify that it remains unanswered. These checks do not measure costs.

```sh
node scripts/test-terminal.mjs --watch=1h
node scripts/test-terminal.mjs --watch=5m
node scripts/test-terminal.mjs --watch=off
node scripts/test-terminal.mjs --workspace --watch=5m
node scripts/test-terminal.mjs --workspace --watch=off
```

To check the Jaunt backend, run `node scripts/test-terminal.mjs --workspace --jaunt` from an active Jaunt terminal after the build. It opens a temporary tab. The normal suite uses an isolated tmux server. Linux `script` or Python 3 supplies a pseudo-terminal to the lead.

None of these checks uses paid inference. [Measuring a version](#measure-a-version) does.

## Open a pull request

The title decides the next version. It must follow [Conventional Commits](https://www.conventionalcommits.org/), for example `fix(app): …`. The type is one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `style` and `revert`. The scope is optional. An exclamation mark before the colon marks a breaking change.

| Workflow                      | When                                               | What it checks                                                                                                                     |
| ----------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`    | On every pull request                              | The title, formatting, the generated guide, Clippy, the Rust and Node.js tests, the guide in a browser and the start of the window |
| `.github/workflows/bench.yml` | When `bench/` or this workflow changes, or by hand | The benchmark tools and their synthetic projects, real terminals on both sides and the replay of the two eleven-step cases         |

Neither workflow calls a model. Before pushing, run `npm run format`. After a change in `scripts/guide/`, `docs/ui/`, `public/` or `docs/benchmarks/`, run `npm run guide` too.

## Build a Linux release

Every push to `main` is released by `.github/workflows/release.yml`. The version comes from the commits merged since the last tag: a breaking change raises the major (the minor before 1.0), `feat` the minor, anything else the patch (`scripts/next-version.sh`, which also writes the release notes). The workflow writes that version in its checkout with `scripts/set-version.mjs`, packages, installs the result in an empty home and publishes. The repository itself keeps a development version.

To build the same files by hand on a Linux x86_64 host, install `musl-tools`, binutils and the window headers above, plus the Rust target and its standard library notices. Run `npm ci --include=dev` once in this checkout. The output path must be new.

```sh
rustup target add x86_64-unknown-linux-musl
./scripts/package-linux.sh target/package
(cd target/package && sha256sum --check SHA256SUMS)
```

The script checks versions, builds a static executable and the window, collects dependency licences and creates a checksum list. It never publishes. If your distribution keeps the musl notice elsewhere, set `MUSL_COPYRIGHT` to its path. Test the files with an isolated home and `./install.sh --release-dir target/package --no-setup`. The six files go out together with the corresponding Git tag, as the latest release: the install command downloads `install.sh` from `releases/latest`, and that script installs the version it was packaged with. A disconnected machine can use the same installer and release directory.

## Measure a version

The published figures describe one version of Relais: the last one measured. They come from two files, which hold counters and prices. They contain no request, code or transcript.

| File                          | What it holds                                       | Read by                    |
| ----------------------------- | --------------------------------------------------- | -------------------------- |
| `docs/benchmarks/usages.json` | Every measured use, one record per run              | `scripts/guide/usages.mjs` |
| `docs/benchmarks/chain.json`  | The runs of the eight related tickets, step by step | `scripts/guide/chain.mjs`  |

[The runner](../bench/README.md) leads one side through one case. A side is Claude Code alone, or Relais. Without `--real`, it prints the steps and starts nothing.

With `--real`, the sessions are billed. A positive `--budget` is then required, in API-equivalent USD. The runner checks it between two steps and counts the independent reader. Each run has its own budget. For a shared limit, subtract the `spentUsd` of the earlier runs before starting the next one. Never use a real codebase, credentials or customer data as benchmark fixtures.

1. **Choose the binary.** Take the published one of the version you measure. Use it for every run with Relais. The runner records its version and its digest.
2. **Run both sides.** Give both sides of a case the same options and the same version of Claude Code. Make at least two runs per side. From four per side, a statistical test can settle prices that overlap.

   ```sh
   node bench/run.mjs --side plain --case everyday --out passes/everyday-c1 \
     --model claude-opus-5-6 --effort high --extensions none --budget 10 --real
   node bench/run.mjs --side relais --case everyday --out passes/everyday-r1 \
     --model claude-opus-5-6 --effort high --extensions none --budget 10 --real
   ```

3. **Compare them.** Run `node bench/report.mjs passes/everyday-c1 passes/everyday-r1` and look into every warning. Repeat a run that an interruption or a change of account has affected.
4. **Write the records.** Replace the runs of both files, with one record per run. No script does it. The counters come from `pass.json` and from the report with `--json`, where `usd` is `measuredUsd` and `closedUsd` is `closingUsd`. `readerUsd` is `spentUsd` minus the closing price. `relais` holds the first twelve characters of the digest. Keep the runs with a failed step in `usages.json`, and name the step in `failed`. Leave the run folders out of the commit.
5. **Rebuild the site** with `npm run guide`.
6. **Update the tables**, and the sentences that sum them up, in `README.md` and `docs/benchmarks/README.md`, in both languages. The tests below compare them with the files, cell by cell. When a table differs, the failure shows the rows expected.

   ```sh
   node --test tests/usages.test.mjs tests/chain-measures.test.mjs
   ```

The build stops when the figures cannot be compared: two versions of Relais, two builds under one version, a use measured on one side only, or two sides on different versions of Claude Code. For the eight tickets, it also refuses a run with a failed step or a correction. It stops too when no use shows a saving, because the texts of the guide announce one. Review them first.

The runner has no case for the list left to two devices.

## Local coordination accounting

To inspect your own Claude Code history, select the log directories for the projects you want to measure. This optional script runs locally. It makes no model calls and prints aggregate counts only.

```sh
node scripts/measure-coordination.mjs \
  --from 2026-01-01T00:00:00Z --to 2026-01-31T00:00:00Z \
  /path/to/selected-claude-log-directory
```

- The interval includes the start and excludes the end. The script visits `.jsonl` files recursively, including subagents, and skips symlinks. It keeps the highest value of each usage counter per request ID, falling back to the assistant message ID.
- `send` counts requests containing `SendMessage`. For custom messaging integrations, pass the tool name suffix and inbound message marker, for example `--send-tool team_send --incoming-prefix "[team bridge]"`. `afterIncoming` counts the first assistant request after a recognised incoming message in the same log. A human message ends this attribution. `sendOrReceive` counts the union once. `questions` covers `AskUserQuestion` and optionally a named shell command such as `--ask-command "team ask"`.
- `invalidLines` counts unreadable candidate records across all dates. `missingUsage` counts assistant records in the interval without a usable ID or token report. Missing markers and incomplete logs can lower the counts.
- Read input, output, cache reads and cache writes separately. These requests may also do useful work. Their combined volume cannot establish the cost of the messages alone or predict a saving. For that, compare the same tasks with and without Relais, including the lead and the checks, and keep only equivalent outcomes.

Keep the raw logs private. The script never uploads them.

## Preview the dashboard

```sh
npm run build
target/debug/claude-relais demo --open
```

The CLI serves a fresh demo on a free loopback port. Stop it with Ctrl+C. If the browser stays closed, use the URL and one-time code in the terminal. `--lang fr` changes the sample tickets. **Settings** changes the interface language independently.

Keep the dashboard allowlists in `crates/relais/src/web.rs` and `src/core/api.ts` in sync. The Questions window runs on a separate local origin. It uses a one-time key and a dedicated socket. Never expose its write channel to the dashboard. The native SQLite service and the Worker must pass the same contract in `tests/contract.mjs`.

## Preview the guide

Edit English and French together in `scripts/guide/`. Rebuild the generated pages, theme and local assets before committing. Each guide page includes its own styles, navigation and walkthroughs. Only the fonts, screenshots and browser icons need separate downloads.

| What you want to change                   | Where to edit                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| Menus, tooltips and sliding selections    | `public/controls.css` and `public/controls.js`. The guide embeds them.      |
| Navigation, search and directory picker   | `docs/ui/site.js` and `docs/ui/site.css`                                    |
| Walkthroughs: texts and displayed objects | `scripts/guide/walk.mjs`. A story is a list of steps on six fixed stations. |
| Walkthroughs: track, panel and playback   | `docs/ui/walk.css` and `docs/ui/walk.js`                                    |
| Diagrams in the other chapters            | `scripts/guide/scenes.mjs` and `docs/ui/site.css`                           |

Use `data-picker` around a labelled select, `data-rail` on a selection group and `data-tip` for short hints. Dispatch `relais:paint` when replacing controls. A stable rail name preserves the indicator's position across a dashboard redraw.

```sh
npm run guide
npm run guide:check
npm run guide:preview
```

Open the printed URL. The preview mirrors the `/ClaudeRelais/` project path. The root follows the browser language. Explicit `en/` and `fr/` links can be shared. The theme follows the system with a dark fallback. Test keyboard navigation, reduced motion, narrow screens and both languages. GitHub Pages serves `/docs` on `main` with `.nojekyll`. It has no connection to the ticket database.

```sh
npx playwright test tests/guide
RELAIS_GUIDE_URL=https://moukrea.github.io/ClaudeRelais/ npx playwright test tests/guide
```

The first command starts an isolated preview. The second runs the same browser checks against the published guide.

Open every chapter that holds a walkthrough, such as `#start`, `#questions` or `#cross-project`. A walkthrough shows one step at a time on the same track of six stations. It plays once by itself, waits under the pointer and stops as soon as the reader chooses a step. Check **Next**, **Previous**, the marks and the arrow keys, then the numbered list with reduced motion and with JavaScript disabled. Links published earlier must still land. `tests/guide-walk.spec.mjs` checks them.

A step is one title, one sentence and one or two concrete objects. After editing a sentence spoken in a walkthrough (`script()` in `walk.mjs`), rebuild and run the command below. The Rust CLI replays those sentences in isolated Git repositories, with scripted agent replies.

```sh
node --test tests/feature.test.mjs tests/walkthrough.test.mjs tests/walkthrough-chat.test.mjs
```

- `feature.test.mjs` covers a one-line fix without an extra implementation call, and a price corrected across two repositories.
- `walkthrough.test.mjs` covers an agent that asks a question, and a sensitive file reviewed before the approval. Both run next to an unfinished draft. It also checks that the guide shows every sentence it replays.
- `walkthrough-chat.test.mjs` covers a ticket done in the conversation, with a failed check fixed before the approval.

`tests/remote-reply.mjs` exercises the transport between devices during `npm run test:cloud`. None of these tests supplies a cost. The costs of the guide come only from the [published runs](benchmarks/README.md).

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

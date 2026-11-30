# capcom-prs: My Watch, a panel of its own in the Herdr app

A Herdr app mod (`~/.config/herdr-app/mods/capcom-prs`) that lists your open and recently merged PRs in the **My Watch** panel on the right (the **My Watch** button in the tab bar),
in every tab. Under the PRs sits the Daily section (see below). The **CapCom** button opens a separate panel with the
Kanban board and your Jira tickets, so the left sidebar keeps its room for spaces and agents. It runs `capcom prs` every 30 seconds, so it needs `capcom` on your PATH and no web
service.

- Dot: red (failing check or conflict), amber (checks running), green, purple (merged). `auto` means automerge is on.
- Click an open PR to expand it: the rail (ready, CI, copilot, threads, approved, automerge, merge), what is in the
  way, the checks that are not passing (click one to open it), and toggles for automerge, auto-fix, auto-review and
  ready/draft. Hover a row for its blocker.
- `🤖` goes to the live agent that made the PR; else resumes its session in a new tab; else opens the PR.
  A merged row does the same when clicked. Merged PRs drop off after 30 minutes.
- `↗` opens the PR on GitHub. `↻` asks GitHub again. `⚙` shows the defaults for auto-fix and auto-review.
- Changes go through `capcom pr-do`. Auto-fix and auto-review are only settings: `capcom web` (or `capcom-tui`)
  has to be running to act on them, and the `⚙` strip says so when `capcom web` is not.

Install: `scripts/install.sh` then `scripts/install-herdr-mod.sh`. This repo is the source of truth for every CapCom
mod (`capcom-prs`, `capcom-agents`, `capcom-board`, `capcom-jira`, `capcom-plan`, `capcom-daily`, `capcom-usage`; `capcom-tabs` and `capcom-pane` are Herdr's `tabs` and `pane` mods plus `capcom-tabs.patch` and `capcom-pane.patch`, built at install) and for the `capcom` layout
(`herdr-mod/layouts/capcom.json`); the script copies them into the app and switches to the layout. Edit them here, not
in `~/.config/herdr-app`, or the next install overwrites the change.

## capcom-daily: the daily scripts

The **Daily** section at the bottom of the My Watch panel is `phildaily`, `db` and `dbpg` from `~/code/.dotfiles` as buttons.
Nothing runs until you press one.

- **▶ Run daily** signs in to AWS SSO (`linz-step-titles-preprod`, in the browser, only if not already signed in), then
  writes a fresh CodeArtifact token to `~/.gradle/gradle.properties` and logs Docker in to ECR, side by side. **▶** on a
  row runs just that step. **↻** checks whether AWS is signed in.
- Click the **Daily** title to fold it to one line (three dots show where each step stands). It opens by itself when a step
  newly needs running: AWS not signed in (checked on start and every 5 minutes) or a token expired. What you choose stays until then.
- **Link opening** restarts `xdg-document-portal` if it does not answer `GetMountPoint` within 3 seconds. When that service hangs, every
  link opened from Slack or Claude Code waits 25 seconds before Firefox starts. It also runs with **▶ Run daily**.
- The CodeArtifact and ECR rows count down from 12 hours after they last ran, and go red when expired.
- **Informix** and **Postgres** restart the `informix-db` and `db-postgres` containers (Postgres also runs its migrations).
- The work is done by `scripts/capcom-daily` (installed to `~/.local/bin`), which records each step in
  `~/.cache/capcom/daily/<step>`. Tokens stay in shell variables and pipes, never in arguments, output or those files.
  Override the AWS profile with `CAPCOM_DAILY_PROFILE`.

## capcom-usage: Claude usage

Under the PRs in My Watch: the account Claude Code is signed in with (email, organization, plan) and its plan limits as
`/usage` shows them: the five-hour session, the week across all models, and a model's own weekly limit, each as a bar with
its percentage and when it resets. Amber from 80%, red at 100%. A **Working week** row (cyan) shows how far through
  Monday to Friday, 06:00 to 17:00 it is, as in the Claude mod's status line, with the time until Friday 17:00.
- Click the title to fold it to one line (`session 5% · week 8%`); it starts open and remembers your choice.

- It asks Claude Code itself (`claude -p` with its `get_usage` request, and `claude auth status`). No prompt is sent, so no
  model runs and it costs nothing, and this mod never touches your login. Idea from Mansour's HERMES.
- It checks when the panel opens with figures over 10 minutes old, every 10 minutes while the panel is shown, and on `↻`.

## capcom-plan: a story's plan

The **PLAN** button in the board's story header opens `<capcom root>/<KEY>/story.md` as rendered markdown in a pane
split to the right of the board (Herdr has no markdown viewer of its own, so this mod is one). The pane reloads when
the file changes, and shows a hint if the story has no plan yet. Close it like any pane.

## capcom-agents: Pokémon personas

Each agent shows one of the first 151 Pokémon, handed out in order from Bulbasaur (1) to Mew (151), then back to 1, skipping any a live agent already has, and kept for as long as the agent exists. The face follows the agent's status:

| Status | Portrait |
|---|---|
| needs you | Worried |
| working | Determined |
| done | Joyous |
| idle | Normal |

Portraits are not in this repo. The first time one is needed it is downloaded from PMDCollab's SpriteCollab (needs
`curl`) into `<app home>/data/capcom-agents/pokemon/`; until it arrives, and if the download fails (retried after five
minutes), the row shows a Poké Ball. A Pokémon with no portrait for an expression upstream (about a quarter of them)
shows its Normal one. The pane header's strip shows the same Pokémon (through `capcom.persona`); My Watch and tabs are unchanged. While a portrait for the current status downloads, the agent's Normal one shows (all four expressions are fetched at once, only for Pokémon an agent actually has), and a Poké Ball (PokeAPI sprites) shows until the first one arrives. The pure helpers are
in `capcom-agents/pokemon.js`, tested by `node --test scripts/pokemon.test.mjs`.

### Session names

An agent row's top line is the Claude Code session name: what `/rename` sets, else the title Claude Code generates (the terminal's title). Hover it to see what the session was asked (the capcom note's task). Rename a session with `/rename` in Claude Code; the panel follows. The status line (`~/.claude/statusline-command.sh`) shows the same name first, then the branch, falling back to the folder when the session has no name.

Click the Pokémon's name under it to copy `Krabby (t5h)`, its name and terminal (for `capcom tell`); the session id is no longer copyable from the panel (it is in the status line).

### Agents message each other by name

`capcom tell <agent> "text"` sends a prompt to an agent, named by its Pokémon (`krabby`), its terminal (`t5h`, which also works without the panel) or both (`"Krabby (t5h)"`; the terminal wins, and it fails if that terminal is no longer that Pokémon). `capcom whois` lists them, read from `capcom.persona` in the app's `shared.json` (the app home is `$HERDR_APP_HOME`, default `~/.config/herdr-app`), so it works only while the Agents panel is running. The text reaches the other agent through `hc send` headed with the sender's Pokémon and how to answer. The `/agent-chat` skill teaches agents to use it.

## Folding the CapCom panel

Each block in the CapCom panel (Kanban, Worktrees, Jira) folds to one line: click its chevron title (`▾` / `▸`). The choice is remembered per block
(`<name>.collapsed` in the mod's local storage) and the freed room goes to the blocks still open. The helpers are in `shared/fold.js`.

## capcom-worktrees: your git worktrees

Between the Kanban and Jira in the CapCom panel: every linked git worktree of the repos directly under `~/code`, grouped by repo.
Each row shows the branch, badges (`locked`, `N changed` tracked files, `N unpushed` or `not pushed`) and the open PRs in My Watch
(open or watched) whose repo and branch match; a worktree with none says `no PR in My Watch`, and those sort first.

- **✕** arms the delete (it turns red, `Delete?`, or `Discard?` if there are changes or unpushed commits); click again within 4 seconds to
  remove the worktree. The branch is kept. A PR chip opens the PR.
- Data is `scripts/capcom-worktrees` (installed to `~/.local/bin`): `list` and `remove <repo> <path>`. It refreshes every 30 seconds while the
  panel is open, and on `↻`. Override the repos folder with `CAPCOM_CODE`.

## capcom-jira: your Jira tickets

The tickets assigned to you, grouped by Jira status, under the Kanban in the CapCom panel. Tickets whose status category is Done are not fetched. Click a card to expand it.

- Each card has ID and URL copy buttons, `↗` to open in Jira, and a `▶` button for the next skill: `Plan`
  (`/story-plan KEY`) for a ticket with no board, `Do T3` / `Resume T3` for the next ready task, `Review` once every
  task is done. The tag `CapCom 2/4` shows a ticket that already has a board, and, on a row of its own, one icon for every PR of the ticket, open, merged or closed (coloured by CI, purple once merged, grey when closed). Hover one for the same card as an agent's PR icon; click it to open the PR. The PRs come from the board's tasks, from My Watch (a PR whose title or branch names the ticket), and from a GitHub search that `capcom-jira-me` runs for each ticket key (the title must name the exact key), so merged PRs and tickets with no board are covered.
- The expanded card adds progress by task status, copy actions (ID, URL, `KEY: title`), open in Jira, and every
  skill that fits: plan or re-plan, implement a task, review, or implement directly (a small bug or change with no board).
- The expanded card has a MOVE IN JIRA section: Move to In Progress / In Review / Done, so a ticket you reviewed outside
  Claude can be closed without leaving CapCom. It runs `scripts/capcom-jira-move KEY STATUS` (Haiku plus the Atlassian
  connector, which picks the matching workflow transition and fails loudly if there is none), then refetches.
- Data comes from `scripts/capcom-jira-me`, installed to `~/.local/bin`. It runs `claude -p` (Haiku) with the Atlassian
  connector and writes `~/.cache/capcom/jira-me.json` (override with `CAPCOM_JIRA_FILE`; set `CAPCOM_JIRA_MODEL` for
  another model). One run takes about 15 seconds and costs under a cent.
- It fetches when the CapCom panel opens if the file is over 5 minutes old, then every 5 minutes while the panel is open, and
  on `↻`. Nothing is fetched while the panel is hidden, or after 3 minutes without a click on Jira (the next click fetches again if the file is stale). A second fetch never starts while one is running.

## Session identity: which agent am I typing into?

So a prompt does not land in the wrong session, every agent says what it is about in three places, and every live
session has its own colour (with or without a Jira ticket).

- **Colour**: each session's colour is its Pokemon's type colour, lighter for the first of an evolution line, plain
  for the middle (or a Pokemon that does not evolve) and darker for the last (two-stage lines go light then dark). The ticket key (`ABC-123`, found in the
  note's task, the branch, or the tab and space names) is shown as text and does not decide the colour.
- **Agents list** (`capcom-agents`): the row leads with the task from `capcom note --task` (else the tab or title as
  before), with the persona, ticket key and branch under it, and a bar in the session colour on the left.
- **Pane header** (`capcom-pane`): a 34px header under the prompt (Herdr allows the top or bottom of a pane) that
  starts with a solid name plate in the session colour (the persona's portrait and name), then the ticket key, task and branch, with a
  line in the colour. Panes that are not agents keep Herdr's normal header.
- **Pane frame**: Herdr's focus border is one colour for every pane, so `capcom-agents` rewrites it (`layout.set`)
  whenever the focus moves: the focused agent's pane gets a 3px frame in its session colour, anything else gets
  the layout's normal one back. This rewrites `layouts/capcom.json` in the app; `install-herdr-mod.sh` resets it.
- **Tabs** (`capcom-tabs`): a dot in the session colour, and the active tab's border takes it too.

`capcom-agents` reads each agent's note every 10 seconds and shares it as `capcom.notes` (terminal to note), and
shares `capcom.persona` (terminal to name, colour and badge number); the pane and tab mods read those.

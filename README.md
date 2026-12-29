<div align="center">

<img src="src/web/logo.svg" alt="Age of Agents logo" width="96" height="96">

# AOA - Age of Agents

</div>

Age of Agents draws your live coding-agent sessions as a village: each project is a workshop, and
each agent is a villager working at it, waiting on you, or stalled. Beside the village, a board
gathers everything that waits on you, and you answer it from the page. It is a local web app for
one person running many agents at once, and it reads its sessions from the
[Tenaza](https://github.com/matiinchauspe/tenaza) daemon.

The repo is the whole app: a Bun server and a React page whose village is drawn with PixiJS.
Its internal name is still `aldea`.

<div align="center">

<img src="docs/images/village.jpg" alt="The whole village by day: seven workshops with their flags and agents around the Town Square, and marks on the ones waiting on you" width="900">

</div>

## Stack

- [Bun](https://bun.sh) serves the page, bundles it, and runs the tests.
- React 19 for the panels; the village itself is drawn with [PixiJS](https://pixijs.com) v8 on WebGL, so the browser needs it: without WebGL the village stays empty.
- xterm.js for the in-page terminal, attached to tmux windows.
- The `gh` CLI for commit counts, issues and pull requests.

## Run it locally

1. Clone the repo and install the dependencies:

   ```sh
   git clone https://github.com/matiinchauspe/aldea.git
   cd aldea
   bun install
   ```

2. Start the Tenaza daemon. Age of Agents reads it at `TENAZA_URL`, default
   `http://127.0.0.1:4747`. Without it the page says Tenaza is not running.

3. Have tmux 3.7 or later, for the in-page terminal. An older one can crash, with every agent in
   it, while a terminal is open, so the page refuses to open one there. After upgrading, let the
   agents finish and start tmux again: the running server's version is the one that counts.

4. Set `ALDEA_PROJECTS` to the folder that holds your clones, one per project, such as `~/code`.
   Batons, artifact tickets and ideas come from [Yunque](https://github.com/matiinchauspe/yunque)'s
   home, `~/.yun` unless `YUN_HOME` says otherwise. Most workshops need nothing else; the
   exceptions go in `workshops.toml`, as [Configuring the village](#configuring-the-village)
   says. When either folder is missing, the app prints a line at startup naming what that disables.

5. Start the app:

   ```sh
   bun run dev
   ```

   It serves on `http://127.0.0.1:4790`.

### Environment

| Variable | Default | What it sets |
| -------- | ------- | ------------ |
| `ALDEA_PORT` | `4790` | The port the app serves on. |
| `ALDEA_HOME` | `~/.aldea` | Where `workshops.toml` lives, with what the village remembers: each workshop's plot (`plots.json`), and path use, last activity and the runs that ended with their ticket open (`memory.json`). |
| `TENAZA_URL` | `http://127.0.0.1:4747` | The Tenaza daemon to read sessions from, and to answer the actions it holds. |
| `TENAZA_HOME` | `~/.tenaza` | Tenaza's own folder, where the server reads the token that answering a held action needs. |
| `ALDEA_PROJECTS` | unset | The folder with one clone per project. Without it a project's folder is found only through `path` or an agent running inside it, and the foreman cannot open an agent for something that has no project yet. |
| `YUN_HOME` | `~/.yun` | Yunque's home. Where it is missing the workshop panel has no batons or artifact tickets, there are no ideas, and no run is shown stopping to ask. |
| `LINEAR_API_KEY` | unset | Your Linear API key, for workshops whose tickets are `linear:<team>`. |
| `ALDEA_COMMITS` | unset | A JSON file of `{ "owner/repo": count }` used instead of asking GitHub through `gh`. Useful for previews. |
| `ALDEA_CLAUDE` | `claude` | The command that opens every new agent: Delegate, Resume, Train and the foreman. |
| `ALDEA_TALKS` | `~/.claude/projects` | The folder with Claude Code's transcripts, where the queue reads each talk. |
| `ALDEA_TMUX_SESSION` | `aldea` | The tmux session whose windows the terminal opens. |
| `ALDEA_TMUX_SOCKET` | unset | A separate tmux socket, so a preview never touches your own tmux server. |

## Configuring the village

Each Tenaza project is a workshop. A workshop stands while an agent of that project is live, or
while `workshops.toml` (inside `ALDEA_HOME`) has a table for it — so a project you want standing
with nobody working there needs its table, even an empty one:

```toml
[reservee]
```

To see only the projects that have a table, put this line above the first one:

```toml
only_listed = true
```

Agents anywhere else, such as in an Orca worktree of its own name, then get no workshop, villager or
channel. What waits on you there stays in the queue and in `# general`, under no project. While the
sheet has an error, every project shows again.

### What works with no configuration

Each workshop's panel lists, with no table at all:

- **Artifact tickets** from `artifacts/<project>/` in Yunque's home.
- **Batons** from `handoffs/` in Yunque's home, under "Where you left off".
- **GitHub issues and pull requests** of the repo its `origin` remote points to. Issues read as
  `GH-<number>`. A git worktree of `yunque` outside Yunque's home, such as an Orca workspace, shares
  `yunque`'s `origin` and so gets no deduced repo; set `repo` to give it one. A separate clone keeps
  its own.

GitHub, the workshop's terminal and the agents you open need the project's folder. The village takes
its `path`; then the clone an agent with no project label runs in, or the one its worktree was cut
from; and then `ALDEA_PROJECTS/<project>/`. A worktree of another project's clone is never taken for
it. A folder in `ALDEA_PROJECTS` that is not a git repo is no project; a repo inside it goes by its
own name, and gives way to a clone of that name right in `ALDEA_PROJECTS`.

Each row is marked with its source, and a source that fails says why without hiding the others.

### The exceptions

Set a key on the project's table only when the default above is wrong for it:

| Key | Set it when |
| --- | ----------- |
| `linear = "RES"` | The project's tickets live in Linear. A team cannot be deduced, so Linear is read only when declared, and it needs `LINEAR_API_KEY`. |
| `repo = "owner/name"` | The GitHub repo is not the `origin`, such as a fork, or the `origin` is not on GitHub. It wins over the deduced one. Its commit count, like the deduced repo's, grows the building from Cabin to House to Hall. |
| `path = "~/code/app"` | The repo is not at `ALDEA_PROJECTS/<project>/`, as when the clone's folder has another name. `yunque` needs it then too, so that its worktrees are not taken for other projects' repos. Absolute, or starting with `~/`. An agent labelled with the project, as Delegate's are, does not tell the village where its repo is. |
| `artifacts = "<folder>"` | The folder under `artifacts/` in Yunque's home is named differently from the project. |
| `color = "#3366cc"` | You want the tribe in a colour of your own. |
| `building = "tower"` | You want a building style of your own: `house`, `mill`, `tower`, `barn`, `hall` or `forge`. |
| `district = "forge"` | The workshop stands inside The Forge. |

`tickets = "linear:<TEAM>"` and `tickets = "artifacts:<folder>"` are the older form of `linear`
and `artifacts`, still read; a table may not declare the same source both ways. Any other key,
or a malformed value, is reported on the page with its line, and the village ignores the whole
sheet until it is fixed.

A sheet from before these names is called `talleres.toml`, with `edificio` for `building` and
`barrio = "herreria"` for `district = "forge"`. It is no longer read: rename the file and the keys. The
page says which one is left.

When the village cannot find a project's folder, its tickets and PRs say so, and no agent opens for
it: *Can't find this project's folder: put its clone in ALDEA_PROJECTS, or set `path` on its table in
workshops.toml*. `repo` is enough when you only need GitHub.

### Delegate, Open and Resume

- **Delegate**, on a ticket nobody holds, hands it to a new agent: a claude window opens in the
  project's folder, shown in the rail, labelled with the project and the ticket, and the agent
  reads the ticket through the harness.
- **Open** replaces Delegate on a ticket an agent already holds, next to that agent's state. It
  opens the agent's conversation. A ticket is held when a live session's project is the workshop's and
  its `ticket` label is the ticket's id.
- **Resume**, on a baton, opens a new agent that reads it, checks it against git, reports where
  the work was left, and waits for you. Batons in the Outskirts have no project, so they offer no
  Resume.

## The board

<div align="center">

<img src="docs/images/foreman.jpg" alt="The foreman in the rail beside the village: how many wait and work, the first three to see to, and the ticket he would start with" width="900">

</div>

One queue holds what waits on you:

- agents that asked you something, need a permission, or finished their turn;
- pull requests that are not drafts, once their checks end and until yours is the last word on them;
- runs, which are agents on a ticket, that stopped to ask you, or ended with the ticket still open.

"Next waiting", the Foreman tab and the numbers at the top of the rail count the same queue. What
has not moved in three days goes to "forgotten", outside that count.

| To | It needs |
| -- | -------- |
| Read an agent's conversation | Claude Code's transcripts, in `ALDEA_TALKS` |
| Answer an agent | The agent running in aldea's own tmux session. Any other can be read, but is answered where you opened it |
| Answer an action Tenaza holds | Tenaza's token, in `TENAZA_HOME`. It works wherever the agent runs |
| Open an agent | Its project's folder, in `ALDEA_PROJECTS` or named by `path`; tmux and `claude` |
| Keep ideas | Yunque's home |
| Read pull requests and GitHub issues, and answer or merge a pull request | `gh`, logged in |
| Read Linear tickets | `LINEAR_API_KEY`, and the team in `workshops.toml` |

### The foreman

The rail opens on the foreman, a chat that greets you with how many wait, how many work, the first
three to see to, and the ticket he would start with. He matches your words, in English or Spanish,
with no model behind him, and when they are not clear he asks what to do with them.

| Ask him | What he does |
| ------- | ------------ |
| "What is waiting on me?", "How is bakery going?" | Sums up the queue, or one project |
| "Go ahead" | Opens an agent on the ticket he recommended, if it is still free |
| "Tell Elena to sum up where things stand" | Passes the message to that agent |
| "Fix the cut off titles in bakery" | Opens an agent on that piece of work |
| "I want to build something new: …" | Opens an agent that thinks it through with you before it builds |
| "I have an idea for bakery: …" | Notes it in `ideas/bakery.md`, in Yunque's home. From its card you start it, undo it, or see it in its channel, where you can also discard it |
| "Approve them" | Lists the permissions that wait. Deciding each one is yours |
| "Take me to bakery" | Opens that project's channel |

From a project's channel, "What is waiting on me?" and "Approve them" cover only that project.

A message to an agent, or a new agent, waits five seconds, with buttons to stop it or send it now.
When an agent you wrote to or opened through him is back, he says so. His chat lives in the page:
reloading starts it over.

### The channels

"See the channels" (`V`) covers the village with the same threads as a chat. `# general` holds the
foreman, the queue, the agents you answered, the threads with no project, and one line with the
tickets closed or moved in the last 24 hours. Each project's channel holds all of its threads, with
its ready and blocked tickets folded in a line above them: a ready one can be delegated, and one kept
in a file takes a note in its log. A thread opens beside its channel and is answered as in the rail.

### Keys

| Key | What it does |
| --- | ------------ |
| `N`, `J` / `K` | Next waiting / the one before |
| `R` | Goes to the answer box, or to the foreman's with no thread open. With the rail closed, it takes the roofs off |
| `Enter` / `Shift+Enter` | Sends / adds a line |
| `V` | From the rail to the channels, and back |
| `Esc` | Leaves the box, then closes what is on top: the channels, the thread, the rail |
| `?` | Lists every shortcut, the village's included |

### What happens to an answer

An answer goes to where the work lives, and aldea keeps no copy of it
([why](docs/adr/0003-an-answer-goes-to-where-the-work-lives.md)):

- **To an agent**, it is pasted into its own terminal as one message. You stay in the conversation, which says whether the agent took it, has it queued, or, after 15 seconds with no sign of it, did not get it; then your text is back in the box. A `/` command that starts no turn, such as `/context`, reads "Sent, look at the terminal" instead.
- **To a permission or a question with options**, its buttons answer the prompt in the terminal. Rejecting with the button stops the agent, which then waits on you until you write to it. Writing to a permission rejects it and sends your message: it never approves. A question with several parts is answered in the terminal. If the prompt changed meanwhile, nothing is sent.
- **To an action one of your Tenaza rules holds**, the same buttons answer through Tenaza, until it lapses.
- **To a pull request**, it is a comment.
- **To a run that stopped to ask**, it is an entry in its ticket's log. It does not resume the run.

Approving, rejecting or merging with a button, or answering a run, brings the next one waiting.

## Features

- Every live session is a villager at its project's workshop, wearing that project's colour, so each project's agents read as one tribe. Zoomed out, an agent carries a banner in that colour and each workshop flies a flag in it.
- An agent is named by its `ticket` label, or by a given name its session id always maps to when it has none (two sharing one add their id's head), and shows when it started, how long it has waited on you, or, while working, what it last did.
- A workshop's plate shows its name, and marks only while it needs you: agents waiting, with their count, a ready PR, failing checks. A Forge station's marks ride its pill on The Forge's plaque. A waiting agent's "!" and a marked plate show at every zoom. Tooltips and the workshop panel name the workshop's tribe and its size.
- One rail on the right holds the foreman, the conversation you open, a workshop's panel or the terminal, its width dragged and remembered. An agent opens on its conversation at once, wherever you pick it: everything since your last request, or its name while it loads. One click goes back to the first message, the work between two messages is one line of counted steps, and new messages arrive as the agent writes them. Under it you answer, as [What happens to an answer](#what-happens-to-an-answer) says.
- The Terminal tab runs the rail's full height, through tmux, under a strip of the workshop's agents, each of which opens on its conversation; from a shell, "← workshop" returns to the workshop. What you type goes to that agent's pane, even in a split window, so tmux's own keys (`C-b`) reach the program and not tmux.
- The workshop panel puts first what needs you: agents (longest wait first), pull requests (ready, failing, running) with their checks, tickets, then where you left off, with older batons folded. Its actions are Resume, Delegate, Open and merge. Merge appears only on a pull request GitHub would take now; any other says what it lacks, such as an approving review, there and in the queue. When the approval is all it lacks and GitHub lets you skip the rule, "Merge anyway" merges it, once confirmed.
- "Send to Fragua" appears only on pull requests of repos whose default branch has `.fragua/lock`. The check is cached for ten minutes, and a failed check keeps the last answer for a minute before asking again; the panel's Refresh repeats it. Sending a pull request checks the lock again and refuses where there is none.
- Clicking The Forge lists its stations by urgency; a station, or a pill on The Forge's plate, opens that station, and "← The Forge" goes back to the list.
- The top-bar counters are buttons that cycle through what is in their state: Next waiting (`N`), PRs ready, failing (shown only while some checks fail) and working.
- Each control's tooltip names its shortcut, and `?` lists them all. On the first visit a hint line shows for a few seconds and fades.
- Activity lines fade in at the bottom left and leave; 📜 opens the full history.
- Workshops grow from cabin to house to hall with their repo's commit count, whether the repo is declared or deduced. Counts are read again every fifteen minutes, or at once when a workshop's repo changes.
- The village shows how a project is doing without text: a chimney smokes more when several agents work inside, at night only workshops with an agent have lit windows, paths wear where agents walk most, and a workshop idle for two weeks starts to grow weeds.
- A day and night cycle follows the local hour, and now and then it rains or turns foggy.
- English and Spanish.

## Development

```sh
bun test
bun run typecheck
bun scripts/one-change.ts --port <port>
```

The last one drives a running aldea in Chrome, one with invented agents, and fails if picking an agent changes
the rail more than once or shows someone else on the way. `--late 400` holds every answer back 400 ms, `--only
strip` runs one place's cases, `--shots <dir>` saves what each ends on, and `--headed` shows the browser.

# Glossary

## Village

**Village**:
The whole map of your agent sessions: one workshop per project, its agents as villagers working, waiting or stalled.
_Avoid_: map, world

**Rail**:
The resizable side column that overlays the village and holds the workshop panel, the Forge panel, the foreman's chat, the open thread or the terminal panel, one at a time.
_Avoid_: sidebar, drawer

## Drawing

**Information**:
What the village draws to tell you something: agents, plates, alerts, workshop colours and lights that show an agent's state. It is never turned off.
_Avoid_: content, essentials

**Decoration**:
What the village draws only for atmosphere: particles, moving water, clouds, the vignette, ambient lights and shadows. It may be turned off, in that order, to keep frames on a slower machine.
_Avoid_: effects, eye candy

## River

**River**:
The water that crosses the whole island beside the workshops, from one edge to the other. Its course depends only on how large the village is.
_Avoid_: stream, creek, channel

**Reach**:
One short step along the river's course, with its own width.
_Avoid_: segment, section

**Bank**:
The strip of ground along each side of the river, wet sand and reeds, where nothing else stands.
_Avoid_: shore, margin

**Current**:
The streaks, foam and ripples that run downstream on the river, seen only from close up. Decoration.
_Avoid_: flow, glints

**Crossing**:
Where a road or a trail goes over the river. It is always a bridge or a ford.
_Avoid_: pass

**Bridge**:
The plank crossing that carries a road over the river.
_Avoid_: pier, deck (its surface only)

**Ford**:
The crossing of stones where a trail goes through the river.
_Avoid_: stepping stones, bridge

**Pier**:
The planks agents fish from. It ends over the water and never reaches the far bank.
_Avoid_: dock, bridge

**Served site**:
A fishing site on a bend of the river, whose pier stands in the river instead of in a pond of its own.
_Avoid_: river lake

## Terminals

**Agent window**:
The tmux window an agent runs in, shown in the terminal panel.
_Avoid_: shell, agent terminal

**Shell**:
The human's own console for a workshop: one persistent tmux window named `sh:<project>`, never an agent.
_Avoid_: console, terminal

**Terminal panel**:
The village's xterm panel, which shows one agent window or one shell at a time.
_Avoid_: terminal, console

## Waiting on you

**Queue**:
What waits on the human, one item per session, per pull request and per ticket whose run stopped: first an answer that did not arrive, then what asks something, then the rest, each oldest first. A subagent's wait belongs to its parent's item. A pull request waits once it is not a draft and its checks have finished, until the human acts on it.
_Avoid_: inbox, list, backlog

**Run**:
An agent's work on one ticket, which waits on the human in two cases while the ticket is open. It parked: it stopped to ask, and the question waits in the ticket's log until an answer is written after it. Or its session ended: it waits until the ticket closes, another agent takes it or the log ends in an answer, notes aside. An answer to a parked run is added to that log and resumes nothing.
_Avoid_: job, execution

**Forgotten**:
What waits on the human and has not moved for three days, kept outside the queue and its number until it moves again, or until the human answers it and it still waits. The human's own comment on a pull request does not move it. A parked run moves when its ticket's log gains an entry.
_Avoid_: stale, archived, expired

**Permission**:
An agent's request to use one tool, which stands until the human approves it this once or rejects it. A text from that agent's thread rejects it and is then sent; only the button approves. aldea answers it while the agent's screen shows that same request, and otherwise only shows it. A question with options and a plan the agent presents are not permissions; nor is a hold.
_Avoid_: prompt, approval

**Hold**:
An action of an agent that one of the human's Tenaza rules stopped, while its agent waits for the human's answer. It is answered like a permission, but through Tenaza and never in the terminal, so also when the agent runs outside aldea's tmux session. In the queue it counts as something asked, ahead of whatever else its session waits for. It lapses when the wait set in Tenaza runs out: the agent goes on without the action, and the hold leaves the queue although Tenaza still lists it.
_Avoid_: Inbox item, block

**Question with options**:
A question that keeps the agent waiting until the human picks one of its options, or several where it allows them, or writes something else. A text written where several are allowed goes along with the ones picked. aldea answers it while the agent's screen shows that same question, and otherwise only shows it; one with several parts is always answered in the terminal. A question the agent writes in a message is not one, even with a list of options in it.
_Avoid_: prompt, menu, poll

**Arrival**:
What became of an answer to an agent. A waiting agent takes it, or it is returned after 15 seconds without a sign; a text that starts with `/` is then left as sent, since a command that starts no turn shows only in the terminal, and the agent waits on. The sign for a permission or a question with options is that it left the agent's screen: an approved tool can run long after it, and an agent rejected with no message stops and waits on the human, who has to write to it. The sign for a hold is that Tenaza no longer lists it. A working agent leaves it queued, in Claude Code's own queue and not in this one, for as long as it needs. aldea never sends it again. The browser tab, not aldea's server, keeps the last answer to each agent.
_Avoid_: delivery, receipt

**Conversation**:
Everything the human and an agent said to each other, opened with its thread, at its end: everything since the human's last request, then the permission, the question with options or the hold that waits. It grows while the agent works. Any live agent has one, waiting or not.
_Avoid_: chat, transcript, thread

**Thread**:
A session, a pull request, a run, an open idea or an open ticket that the human can open, in the rail or beside its channel, to read it and answer it, to start or discard it when it is an idea, or to delegate it or leave a note on it when it is a ticket. Every live session is one, waiting or not; so is an agent the foreman trained or delegated a ticket to, only to read until its session appears and the thread becomes that session's; so is a run that waits, and a pull request that is not a draft, while its checks run and then until the human acts on it; so is an open ticket, while no agent has it and no run of it waits. A session whose project its label and folder do not tell belongs to the one whose files it touched most, marked as deduced, or to none.
_Avoid_: conversation

**Channel**:
A project's threads, or `# general`, read as a chat in the view that covers the village: one post per thread, in the order the threads began, but for a project's tickets, folded in one line above the posts. A project's channel holds all of its threads, the forgotten ones marked and outside its number. `# general` holds the foreman's chat, the queue, the sessions the human answered from aldea or opened through the foreman since its server started, and the threads with no project. Its only ticket to start is the one the foreman recommends, in his message; above the posts, one folded line lists the tickets of every project that closed in the last 24 hours, or moved: an entry in the log, or a session on it that ended. A Linear or GitHub ticket is in that line only if an agent worked on it. Every git repo in `ALDEA_PROJECTS` and every table of the sheet has a channel, with or without a workshop, and so does any project with a thread other than a ticket. With `only_listed` on the sheet, only its tables have one, and every other thread has no project.
_Avoid_: full view

**Foreman**:
The one the human talks to about all the agents. He says who waits and who works, and recommends one ready ticket to start: of those an agent can do alone, the one that unblocks the most. He opens a channel, passes a message to the agent the human names, trains an agent for what the human wants done, delegates the ticket he recommends when told to go ahead, notes an idea, and reports when an agent the human wrote to or he delegated to waits again, one that thinks something through has its first question, or an answer did not arrive. A message, a training or a delegation waits 5 seconds before it goes, for the human to stop it; an idea is noted at once. When a delegation's wait ends he reads the ticket again, and opens nothing unless it is still ready. A message is then the same as an answer from that agent's thread. An agent stopped at a permission, a question with options or a hold gets none, since a text would reject or answer it: he shows what it asks instead. Told to approve or reject, he only shows the permissions and holds that wait. What is written to him in a project's channel is about that project, unless it names another; for work or an idea with no project he asks which. An agent has one live card in his chat, the newest: an older one keeps what the agent asked then, and opens nothing. He has one chat, shown in the rail while no thread is open and in `# general`, with a box at the foot of every channel. The page keeps it, not aldea's server, so loading it again starts a new one and drops what still waits to go.
_Avoid_: assistant, bot, orchestrator

**Idea**:
Something the human keeps for later, told to the foreman or written by hand in its project's file, `ideas/<project>.md` in Yunque's home. It is open, taken or discarded, and only an open one is a thread, outside the queue and every number. Starting it trains an agent that thinks it through with the human: it is taken once that agent's session appears, and stays open if none does. Discarding it leaves it in the file; undoing it, on the foreman's answer that noted it, takes it out.
_Avoid_: ticket, note, task

**Steps**:
What an agent did between two messages, folded in the conversation into one line of counts: files edited, commands run, files read.
_Avoid_: actions, tool calls, activity

## Alerts

**Alert**:
A short sound, distinct per event, that the village plays when something needs the human: an agent starts waiting, a PR's checks fail, or a PR becomes ready.
_Avoid_: notification, ping

**Ready PR**:
An open pull request that is not a draft, whose checks all pass and that GitHub would merge now, so the village lets you merge it. Any other shows what it lacks in place of the merge button. One that lacks only the approval is still not ready when the human may merge it anyway.
_Avoid_: green PR, mergeable PR

## Work

**Ticket**:
A unit of work from a tracker: a Linear issue, an artifact ticket (a file under `artifacts/` in Yunque's home) or a GitHub issue. An agent takes it. In a channel an open one is ready, or blocked until every ticket it waits for closes; aldea reads no blockers from Linear or GitHub, so theirs are always ready. It is never in the queue, though its run can be. A note the human leaves on an artifact ticket is added to its log and answers nothing; the others are read and commented on in their tracker.
_Avoid_: task, issue (for the general concept)

**Baton**:
The saved state of an unfinished session, a file under `handoffs/` in Yunque's home, shown under "Where you left off". An agent resumes it; it is never a ticket.
_Avoid_: handoff, effort

**Delegate**:
To hand one ticket to a new agent: a claude window opens in the project's folder, labelled with the project and the ticket, and the harness takes the ticket from there. The workshop panel offers it on any open ticket that no agent has; a channel, and the foreman's recommendation, only on a ready one, and there the project needs no workshop. Its button shows the window in the terminal panel; the foreman, told to go ahead, opens it without showing it.
_Avoid_: dispatch, create agent

**Train**:
To open a new agent without choosing its ticket. From a workshop, it takes the first free one or, with none free, waits for the human to direct it. Through the foreman, it carries the human's words as its first message and takes no ticket, even with one free: it acts on a piece of work at once, and thinks an idea, or something big or new, through with the human before it builds anything. That way needs no workshop, and something new needs no project.
_Avoid_: create agent, spawn

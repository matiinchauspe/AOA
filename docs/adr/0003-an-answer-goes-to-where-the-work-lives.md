# An answer goes to where the work lives

The queue is a view, not an inbox: aldea stores no messages. What an agent said is read from its own transcript each time, and an answer is pasted into the terminal that agent already runs in, so its transcript is the only record of both sides. The same holds for whatever else the board comes to answer: a pull request gets a comment, a ticket an entry in its own log, an action held by Tenaza its answer through Tenaza. Anyone who opens the terminal, the pull request or the ticket finds the whole exchange there, with aldea closed or gone, and an answer given there needs no syncing back.

## Considered Options

- A message store in aldea, delivered to agents from there. It would give receipts and history across agents, but it would be a second copy of every talk, wrong as soon as the human answers in the terminal, and agents would need to learn to read it.

## Consequences

- aldea can only answer where it can write. A session outside its own tmux still counts and can be read, but the human has to answer it where they opened it.
- Sending proves that the text was typed, not that the agent took it. aldea remembers which waits were answered, and when, but never the words, and forgets them when it restarts.

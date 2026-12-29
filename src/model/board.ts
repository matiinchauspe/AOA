export interface TmuxPane {
  pane: string;
  /** The server's socket path: pane ids are only unique within one server. */
  socket: string;
}

/** Tenaza's `GET /events` board payload, as far as aldea reads it. */
export interface BoardSession {
  id: string;
  parentId?: string;
  /** The `project` label, or Tenaza's default of the session's git root path. */
  project: string;
  /** Set by aldea, never by Tenaza: the folder an unlabelled session reported, once `project` is the project that owns it. */
  dir?: string;
  ticket?: string;
  role?: string;
  endedAt?: string;
  lastEventTs?: string;
  contextTokens?: number;
  startedAt?: string;
  /** With `idle`, Claude Code's reminder took the place of the wait it speaks of, so `since` is the reminder's. */
  turnWait?: { since: string; idle?: true };
  nativeWait?: { since: string };
  /** Set by any tool's `PostToolUse`, so it sees Read and Edit, which `lastSignal` never does. */
  lastTool?: { name: string; ts: string };
  /** The last shell or MCP action: the only place a Bash command is visible. */
  lastSignal?: { kind: "shell" | "mcp"; tool: string; command?: string };
  /** A subagent's is its parent's. */
  tmux?: TmuxPane;
  /** Tenaza knows the terminal it runs in, and it is not tmux. */
  outsideTmux?: true;
}

/** The board carries no state, so these two numbers are what turn its timestamps into one. */
export interface Policy {
  stallMinutes: number;
  contextThresholdTokens: number;
}

/** Tenaza still lists a hold after `until`, when its agent has gone on without it. */
export interface Hold {
  id: string;
  sessionId: string;
  tool: string;
  command?: string;
  since: string;
  until: number;
}

export interface Board {
  sessions: BoardSession[];
  policy?: Policy;
  holds?: Hold[];
}

function wait(value: unknown): { since: string } | undefined {
  const since = (value as { since?: unknown } | null | undefined)?.since;
  return typeof since === "string" ? { since } : undefined;
}

/** Claude Code's reminder that a turn ended reaches Tenaza as the same kind of wait as a prompt. */
const isIdle = (value: unknown) => (value as { kind?: unknown } | null | undefined)?.kind === "idle_prompt";

function idleWait(value: unknown): BoardSession["turnWait"] {
  const idle = isIdle(value) ? wait(value) : undefined;
  return idle && { ...idle, idle: true };
}

function parsePolicy(value: unknown): Policy | undefined {
  const { stallMinutes, contextThresholdTokens } = (value ?? {}) as Record<string, unknown>;
  if (typeof stallMinutes !== "number" || typeof contextThresholdTokens !== "number") return undefined;
  return { stallMinutes, contextThresholdTokens };
}

function parseHolds(inbox: unknown, policy: unknown): Hold[] {
  const { waitSeconds } = (policy ?? {}) as Record<string, unknown>;
  if (!Array.isArray(inbox) || typeof waitSeconds !== "number") return [];
  return inbox.flatMap((raw): Hold[] => {
    const { id, sessionId, ts, decision, action } = (raw ?? {}) as Record<string, unknown>;
    const { tool, command } = (action ?? {}) as Record<string, unknown>;
    if (decision !== "held" || typeof id !== "string" || typeof sessionId !== "string" || typeof ts !== "string" || typeof tool !== "string") return [];
    const until = Date.parse(ts) + waitSeconds * 1000;
    return Number.isNaN(until) ? [] : [{ id, sessionId, tool, command: typeof command === "string" ? command : undefined, since: ts, until }];
  });
}

function parseLastTool(value: unknown): BoardSession["lastTool"] {
  const { name, ts } = (value ?? {}) as Record<string, unknown>;
  return typeof name === "string" && typeof ts === "string" ? { name, ts } : undefined;
}

function parseLastSignal(value: unknown): BoardSession["lastSignal"] {
  const { kind, tool, command } = (value ?? {}) as Record<string, unknown>;
  if ((kind !== "shell" && kind !== "mcp") || typeof tool !== "string") return undefined;
  return { kind, tool, command: typeof command === "string" ? command : undefined };
}

function parseTmux(value: unknown): TmuxPane | undefined {
  const { pane, socket } = (value ?? {}) as Record<string, unknown>;
  return typeof pane === "string" && typeof socket === "string" ? { pane, socket } : undefined;
}

function parseOutsideTmux({ tmux, terminalReach, terminalAppLabel }: Record<string, unknown>): true | undefined {
  if (parseTmux(tmux) || terminalAppLabel === "tmux") return undefined;
  return terminalReach === "exact" || terminalReach === "app" ? true : undefined;
}

export function parseBoard(value: unknown): Board | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const sessions = (value as { sessions?: unknown }).sessions;
  if (!Array.isArray(sessions)) return undefined;
  const kept: BoardSession[] = [];
  for (const raw of sessions) {
    if (typeof raw !== "object" || raw === null) continue;
    const s = raw as Record<string, unknown>;
    if (typeof s.id !== "string" || typeof s.project !== "string") continue;
    kept.push({
      id: s.id,
      project: s.project,
      parentId: typeof s.parentId === "string" ? s.parentId : undefined,
      ticket: typeof s.ticket === "string" ? s.ticket : undefined,
      role: typeof s.role === "string" ? s.role : undefined,
      endedAt: typeof s.endedAt === "string" ? s.endedAt : undefined,
      lastEventTs: typeof s.lastEventTs === "string" ? s.lastEventTs : undefined,
      contextTokens: typeof s.contextTokens === "number" ? s.contextTokens : undefined,
      startedAt: typeof s.startedAt === "string" ? s.startedAt : undefined,
      turnWait: wait(s.turnWait) ?? idleWait(s.nativeWait),
      nativeWait: isIdle(s.nativeWait) ? undefined : wait(s.nativeWait),
      lastTool: parseLastTool(s.lastTool),
      lastSignal: parseLastSignal(s.lastSignal),
      tmux: parseTmux(s.tmux),
      outsideTmux: parseOutsideTmux(s),
    });
  }
  const { policy, inbox } = value as { policy?: unknown; inbox?: unknown };
  return { sessions: kept, policy: parsePolicy(policy), holds: parseHolds(inbox, policy) };
}

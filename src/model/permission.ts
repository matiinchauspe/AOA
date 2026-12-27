import type { Call } from "./talk";

export interface Permission {
  /** The call it is for, so an answer can never reach another one. */
  call: string;
  tool: string;
  command?: string;
  /** Everything else the call carries: he must not approve what he did not see. */
  details: readonly { name: string; text: string }[];
}

const QUESTIONS = ["AskUserQuestion", "ExitPlanMode"];

export function permissionOf({ id, tool, input }: Call): Permission | undefined {
  if (QUESTIONS.includes(tool)) return undefined;
  const { command, ...rest } = input;
  const shell = tool === "Bash" && typeof command === "string";
  const details = Object.entries(shell ? rest : input).map(([name, value]) => ({
    name,
    text: typeof value === "string" ? value : JSON.stringify(value, null, 2),
  }));
  return { call: id, tool, ...(shell && { command }), details };
}

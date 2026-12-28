import type { Call } from "./talk";

export interface Option {
  label: string;
  description?: string;
}

export interface Part {
  question: string;
  header: string;
  many: boolean;
  options: readonly Option[];
}

export interface Question {
  call: Call["id"];
  parts: readonly Part[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function optionOf(value: unknown): Option | undefined {
  if (!isRecord(value) || typeof value.label !== "string") return undefined;
  return { label: value.label, ...(typeof value.description === "string" && { description: value.description }) };
}

function partOf(value: unknown): Part | undefined {
  if (!isRecord(value) || typeof value.question !== "string" || typeof value.header !== "string" || !Array.isArray(value.options)) return undefined;
  const options = value.options.map(optionOf).filter((option) => option !== undefined);
  if (options.length !== value.options.length) return undefined;
  return { question: value.question, header: value.header, many: value.multiSelect === true, options };
}

export function questionOf({ id, tool, input }: Call): Question | undefined {
  if (tool !== "AskUserQuestion" || !Array.isArray(input.questions) || input.questions.length === 0) return undefined;
  const parts = input.questions.map(partOf).filter((part) => part !== undefined);
  return parts.length === input.questions.length ? { call: id, parts } : undefined;
}

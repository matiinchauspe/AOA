import type { NotOpened } from "../../model/foreman";
import type { Work } from "../../model/work";

export type Opened = { thread: string } | { why: NotOpened; detail?: string };

export async function openWork({ text, think }: Work, project: string | undefined): Promise<Opened> {
  try {
    const order = crypto.randomUUID();
    const response = await fetch("/api/work", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order, text, think, project }) });
    const { thread, error } = (await response.json().catch(() => ({}))) as { thread?: string; error?: string };
    if (thread !== undefined) return { thread };
    return error === "long" || error === "workspace" ? { why: error } : { why: "failed", detail: error };
  } catch {
    return { why: "failed" };
  }
}

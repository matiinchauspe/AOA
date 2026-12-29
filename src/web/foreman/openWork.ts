import type { NotOpened, Working } from "../../model/foreman";

export type Opened = { thread: string } | { why: NotOpened; detail?: string };

export async function openWork({ text, think, project, idea }: Working): Promise<Opened> {
  try {
    const order = crypto.randomUUID();
    const response = await fetch("/api/work", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order, text, think, project, idea }) });
    const { thread, error } = (await response.json().catch(() => ({}))) as { thread?: string; error?: string };
    if (thread !== undefined) return { thread };
    return error === "long" || error === "projects" || error === "no-repo" || error === "changed" ? { why: error } : { why: "failed", detail: error };
  } catch {
    return { why: "failed" };
  }
}

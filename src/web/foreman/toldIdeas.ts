export interface IdeaRefusal {
  why: "changed" | "workspace" | "failed";
  /** Begins with ": ", ready to end a sentence. */
  detail?: string;
}

type Order = { action: "note"; text: string } | { action: "undo" | "discard"; id: string };

export async function tellIdea(project: string, order: Order): Promise<{ id: string } | IdeaRefusal> {
  try {
    const response = await fetch("/api/idea", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project, ...order }) });
    const { id, error } = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
    if (response.ok && id !== undefined) return { id };
    return error === "changed" || error === "workspace" ? { why: error } : { why: "failed", ...(error !== undefined && { detail: `: ${error}` }) };
  } catch {
    return { why: "failed" };
  }
}

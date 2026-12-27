import type { PullAction } from "../../model/pulls";

type Order = { project: string; number: number } & ({ action: PullAction } | { action: "comment"; text: string });

/** Resolves to why it was refused, or to nothing once GitHub did it. */
export async function actOnPull(order: Order): Promise<string | undefined> {
  try {
    const response = await fetch("/api/pull", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(order) });
    if (response.ok) return undefined;
    const body = (await response.json().catch(() => undefined)) as { error?: string } | undefined;
    return body?.error ?? String(response.status);
  } catch (failure) {
    return failure instanceof Error ? failure.message : String(failure);
  }
}

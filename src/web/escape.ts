export function escapeStep(open: { overlay?: boolean; full?: boolean; queue?: boolean; terminal: boolean; panel: boolean; back?: boolean }): "overlay" | "full" | "queue" | "terminal" | "back" | "panel" | undefined {
  if (open.overlay) return "overlay";
  if (open.full) return "full";
  if (open.queue) return "queue";
  if (open.terminal) return "terminal";
  if (open.panel && open.back) return "back";
  return open.panel ? "panel" : undefined;
}

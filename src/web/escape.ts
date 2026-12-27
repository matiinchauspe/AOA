export function escapeStep(open: { overlay?: boolean; queue?: boolean; terminal: boolean; panel: boolean; back?: boolean }): "overlay" | "queue" | "terminal" | "back" | "panel" | undefined {
  if (open.overlay) return "overlay";
  if (open.queue) return "queue";
  if (open.terminal) return "terminal";
  if (open.panel && open.back) return "back";
  return open.panel ? "panel" : undefined;
}

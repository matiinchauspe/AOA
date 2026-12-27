import { useState } from "react";
import type { Selection } from "./workshop/useWorkshop";

/** `onChoose` runs on every choice, clearing it included. */
export function useSelection(onChoose: () => void) {
  const [selection, setSelection] = useState<Selection | undefined>();
  const [forgeOpen, setForgeOpen] = useState(false);
  const [fromForge, setFromForge] = useState(false);
  const select = (next: Selection | undefined, via?: "forge") => {
    onChoose();
    setForgeOpen(false);
    setFromForge(via === "forge" && next?.project !== undefined);
    setSelection(next);
  };
  const openForge = () => {
    select(undefined);
    setForgeOpen(true);
  };
  return { selection, forgeOpen, fromForge, select, openForge };
}

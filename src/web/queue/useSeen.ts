import { useEffect, useState } from "react";

const SEEN_MS = 700;

/** What comes next takes this place at once, where a double click would answer it unread. */
export function useSeen(what: string): boolean {
  const [seen, setSeen] = useState<string>();
  useEffect(() => {
    const timer = setTimeout(() => setSeen(what), SEEN_MS);
    return () => clearTimeout(timer);
  }, [what]);
  return seen === what;
}

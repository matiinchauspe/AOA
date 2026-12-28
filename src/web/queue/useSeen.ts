import { useEffect, useState } from "react";

const SEEN_MS = 700;

/** Mount its caller once per request. The next one takes this place at once, where a double click would answer it unread. */
export function useSeen(): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSeen(true), SEEN_MS);
    return () => clearTimeout(timer);
  }, []);
  return seen;
}

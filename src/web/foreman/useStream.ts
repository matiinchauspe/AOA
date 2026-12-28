import { useLayoutEffect, useRef } from "react";
import type { Message } from "./useForeman";

const NEAR_PX = 40;

/** Follows what is said at the foot, but takes him there from further up only for an answer to him. */
export function useStream(place: string | undefined, lines: number, messages: readonly Message[]) {
  const ref = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const answered = messages.at(-2)?.who === "you";
  useLayoutEffect(() => {
    atEnd.current = true;
  }, [place]);
  useLayoutEffect(() => {
    if (answered) atEnd.current = true;
  }, [messages.length]);
  useLayoutEffect(() => {
    const box = ref.current!;
    if (!atEnd.current) return;
    box.scrollTop = box.scrollHeight;
    const last = box.querySelector<HTMLElement>(".post:last-child");
    const above = last ? box.getBoundingClientRect().top - last.getBoundingClientRect().top : 0;
    // A line taller than the view is read from its start.
    if (above > 0) box.scrollTop -= above + Number.parseFloat(getComputedStyle(box).paddingTop || "0");
  }, [place, lines, messages]);
  return {
    ref,
    onScroll({ currentTarget: box }: { currentTarget: HTMLDivElement }) {
      atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_PX;
    },
  };
}

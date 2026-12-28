import { describe, expect, test } from "bun:test";
import type { SessionItem } from "../../model/queue";
import { headingOf } from "../queue/words";
import { lastAsked } from "./titles";

const elena = (more: Partial<SessionItem>): SessionItem => ({ kind: "session", id: "elena", state: "waiting", asks: false, runs: "here", helpers: [], ...more }) as SessionItem;
const asks = (question: string) => elena({ why: "question", talk: { ok: true, question } as SessionItem["talk"] });
const heading = (...reads: SessionItem[]) => {
  const held = reads.reduce((held, item) => lastAsked(held, [item]), {});
  return headingOf(lastAsked(held, []).elena ?? reads.at(-1)!, "Elena", "en");
};

describe("the title of a card the foreman already showed", () => {
  test("stays when its agent goes to work and its talk is no longer read", () => {
    expect(heading(asks("Only what is in stock?"), elena({ state: "working" }))).toBe("Only what is in stock?");
  });

  test("stays the same when the talk is read, as in the channels", () => {
    const working = elena({ state: "working", talk: { ok: true, request: { text: "Yes, only that" } } as SessionItem["talk"] });
    expect(heading(asks("Only what is in stock?"), working)).toBe("Only what is in stock?");
  });

  test("follows what the agent asks next", () => {
    expect(heading(asks("Only what is in stock?"), elena({ state: "working" }), asks("Sorted by price?"))).toBe("Sorted by price?");
  });
});

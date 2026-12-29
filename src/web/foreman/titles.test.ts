import { describe, expect, test } from "bun:test";
import type { SessionItem } from "../../model/queue";
import { headingOf } from "../queue/words";
import { lastAsked, withOlder } from "./titles";
import type { Message } from "./useForeman";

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

  test("keeps what he rejected", () => {
    const permission = { call: "t1", tool: "Bash", command: "rm -r out", details: [], answerable: true };
    expect(heading(elena({ why: "prompt", permission }), elena({ why: "done", sent: { at: 1, state: "stopped" } }))).toBe("rm -r out");
  });
});

describe("the cards of an agent that has a newer one", () => {
  const said = (id: number, ...first: string[]): Message => ({ id, at: "", who: "foreman", move: { does: "brief", waiting: first.length, working: 0, first } });
  const back = (id: number, item: string): Message => ({ id, at: "", who: "foreman", report: { does: "back", item }, name: item });
  const first = asks("Only what is in stock?");
  const second = asks("Sorted by price?");

  test("are older, each with what it asked when the newer one came", () => {
    const one = withOlder([said(0, "elena", "nati"), back(1, "elena")], { elena: first });
    expect(one.map(({ older }) => older)).toEqual([{ elena: first }, undefined]);
    const two = withOlder([...one, back(2, "elena")], { elena: second });
    expect(two.map(({ older }) => older)).toEqual([{ elena: first }, { elena: second }, undefined]);
  });

  test("are older though nothing is known of what they asked", () => {
    expect(withOlder([said(0, "elena"), back(1, "elena")], {})[0]!.older).toHaveProperty("elena");
  });

  test("are none when each agent has one", () => {
    const messages = [said(0, "elena"), back(1, "nati")];
    expect(withOlder(messages, { elena: first })).toEqual(messages);
  });
});

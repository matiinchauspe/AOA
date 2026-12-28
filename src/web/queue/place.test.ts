import { describe, expect, test } from "bun:test";
import type { QueueItem } from "../../model/queue";
import { besides, frontOf } from "./place";

const item = (id: string, state: QueueItem["state"] = "waiting", helpers: string[] = []) => ({ kind: "session", id, state, helpers }) as QueueItem;
const items = [item("a"), item("b"), item("c"), item("busy", "working", ["helper"])];

describe("frontOf", () => {
  test("is nobody until one is chosen, whoever waits", () => {
    expect(frontOf(items, {})).toBeUndefined();
    expect(frontOf(items, { id: "b" })?.id).toBe("b");
  });

  test("one that left the queue gives its place to the first, unless he picked it to look at", () => {
    expect(frontOf(items, { id: "busy" })?.id).toBe("a");
    expect(frontOf(items, { id: "busy", picked: true })?.id).toBe("busy");
    expect(frontOf(items, { id: "gone" })?.id).toBe("a");
  });

  test("nobody takes the place of one he picked that is not there", () => {
    expect(frontOf(items, { id: "gone", picked: true })).toBeUndefined();
  });

  test("one forgotten is shown only when he picks it, and is no step of the queue", () => {
    const some = [item("a"), { ...item("old"), forgotten: true as const }];
    expect(frontOf(some, { id: "old" })?.id).toBe("a");
    expect(frontOf(some, { id: "old", picked: true })?.id).toBe("old");
    expect(besides(some, some[1], 1)).toBe("a");
    expect(frontOf(some.slice(1), { id: "a" })).toBeUndefined();
  });

  test("a subagent is looked at through its parent", () => {
    expect(frontOf(items, { id: "helper", picked: true })?.id).toBe("busy");
    expect(frontOf(items, { id: "ended helper", owner: "busy", picked: true })?.id).toBe("busy");
  });

  test("is nothing when nobody waits", () => {
    expect(frontOf([item("busy", "working")], { id: "a" })).toBeUndefined();
  });
});

describe("besides", () => {
  test("moves along the queue and around its ends, past whoever is not waiting", () => {
    expect(besides(items, items[0], 1)).toBe("b");
    expect(besides(items, items[2], 1)).toBe("a");
    expect(besides(items, items[0], -1)).toBe("c");
  });

  test("from an agent outside the queue goes in at its near end", () => {
    expect(besides(items, items[3], 1)).toBe("a");
    expect(besides(items, items[3], -1)).toBe("c");
  });

  test("an empty queue has nowhere to go", () => {
    expect(besides([], undefined, 1)).toBeUndefined();
  });
});

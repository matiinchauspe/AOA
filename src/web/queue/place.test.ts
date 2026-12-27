import { describe, expect, test } from "bun:test";
import type { QueueItem } from "../../model/queue";
import { besides, frontOf } from "./place";

const item = (id: string, state: QueueItem["state"] = "waiting", helpers: string[] = []) => ({ id, state, helpers }) as QueueItem;
const items = [item("a"), item("b"), item("c"), item("busy", "working", ["helper"])];

describe("frontOf", () => {
  test("is the first of the queue until one is chosen", () => {
    expect(frontOf(items, {})?.id).toBe("a");
    expect(frontOf(items, { id: "b" })?.id).toBe("b");
  });

  test("one that left the queue gives its place to the first, unless he picked it to look at", () => {
    expect(frontOf(items, { id: "busy" })?.id).toBe("a");
    expect(frontOf(items, { id: "busy", picked: true })?.id).toBe("busy");
    expect(frontOf(items, { id: "gone", picked: true })?.id).toBe("a");
  });

  test("a subagent is looked at through its parent", () => {
    expect(frontOf(items, { id: "helper", picked: true })?.id).toBe("busy");
  });

  test("is nothing when nobody waits", () => {
    expect(frontOf([item("busy", "working")], {})).toBeUndefined();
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

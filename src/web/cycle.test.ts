import { describe, expect, test } from "bun:test";
import type { PlateFacts } from "../model/plates";
import type { SessionItem } from "../model/queue";
import { buildVillage } from "../model/village";
import { cycleTarget, type Counter } from "./cycle";

const at = "2026-12-14T12:00:00.000Z";
const village = buildVillage({ sessions: ["alpha", "beta", "gamma"].map((project) => ({ id: project, project, lastEventTs: at })) });

const item = (id: string, state: SessionItem["state"]): SessionItem => ({ kind: "session", id, project: "alpha", state, asks: false, runs: "here", helpers: [] });
const items = [item("held", "waiting"), item("f", "working"), item("b", "working"), item("quiet", "stalled"), item("e", "working")];

const pull = (checks: "pass" | "fail" | "pending", draft = false) => ({ number: 1, checks, draft });
const plates: Record<string, PlateFacts> = {
  alpha: { pulls: [pull("pass")] },
  beta: { pulls: [pull("fail"), pull("pending")] },
  gamma: { pulls: [pull("pass"), pull("pass", true)] },
};
const all = { village, plates, items };

const placeOf = (target: ReturnType<typeof cycleTarget>) => (target?.kind === "agent" ? target.id : target?.project);
function walk(counter: Counter, times: number) {
  const seen: (string | undefined)[] = [];
  for (let i = 0; i < times; i++) seen.push(placeOf(cycleTarget(counter, all, seen.at(-1))));
  return seen;
}

describe("each top-bar counter's next target", () => {
  test("working goes through the agents that work, in id order, and wraps", () => {
    expect(walk("working", 4)).toEqual(["b", "e", "f", "b"]);
  });

  test("working goes on from an agent that no longer works, or is gone", () => {
    expect(cycleTarget("working", all, "held")).toEqual({ kind: "agent", id: "b" });
    expect(cycleTarget("working", all, "c-gone")).toEqual({ kind: "agent", id: "e" });
  });

  test("ready cycles through the workshops holding a ready PR and wraps", () => {
    expect(walk("ready", 3)).toEqual(["alpha", "gamma", "alpha"]);
  });

  test("failing cycles through the workshops whose checks fail", () => {
    expect(walk("failing", 2)).toEqual(["beta", "beta"]);
  });

  test("is undefined with nothing in that state", () => {
    expect(cycleTarget("working", { ...all, items: [item("held", "waiting")] })).toBeUndefined();
    expect(cycleTarget("failing", { ...all, plates: { alpha: { pulls: [pull("pass")] } } })).toBeUndefined();
    expect(cycleTarget("ready", { ...all, plates: undefined })).toBeUndefined();
  });
});

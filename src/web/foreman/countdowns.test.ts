import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { createCountdowns } from "./countdowns";

describe("what waits before it goes", () => {
  let went: string[];
  const goes = (what: string) => () => void went.push(what);
  beforeEach(() => {
    went = [];
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  test("goes once, when its wait ends", () => {
    const countdowns = createCountdowns();
    countdowns.start(1, 5000, goes("one"));
    jest.advanceTimersByTime(4999);
    expect(went).toEqual([]);
    jest.advanceTimersByTime(1);
    jest.advanceTimersByTime(60_000);
    expect(went).toEqual(["one"]);
  });

  test("goes at once when he hurries it, and not again when the wait ends", () => {
    const countdowns = createCountdowns();
    countdowns.start(1, 5000, goes("one"));
    countdowns.hurry(1);
    countdowns.hurry(1);
    expect(went).toEqual(["one"]);
    jest.advanceTimersByTime(60_000);
    expect(went).toEqual(["one"]);
  });

  test("goes once when he hurries it as the wait ends, from either side", () => {
    const countdowns = createCountdowns();
    countdowns.start(1, 5000, goes("late"));
    jest.advanceTimersByTime(5000);
    countdowns.hurry(1);
    expect(went).toEqual(["late"]);

    countdowns.start(2, 5000, () => {
      went.push("inside");
      countdowns.hurry(2);
    });
    setTimeout(() => countdowns.hurry(2), 5000);
    jest.advanceTimersByTime(5000);
    expect(went).toEqual(["late", "inside"]);
  });

  test("never goes once stopped, and says when it was too late to stop", () => {
    const countdowns = createCountdowns();
    countdowns.start(1, 5000, goes("one"));
    expect(countdowns.stop(1)).toBe(true);
    countdowns.hurry(1);
    jest.advanceTimersByTime(60_000);
    expect(went).toEqual([]);

    countdowns.start(2, 5000, goes("two"));
    jest.advanceTimersByTime(5000);
    expect(countdowns.stop(2)).toBe(false);
    expect(went).toEqual(["two"]);
  });

  test("each has its own wait", () => {
    const countdowns = createCountdowns();
    countdowns.start(1, 5000, goes("one"));
    jest.advanceTimersByTime(3000);
    countdowns.start(2, 5000, goes("two"));
    countdowns.stop(1);
    jest.advanceTimersByTime(4999);
    expect(went).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(went).toEqual(["two"]);
  });

  test("nothing goes after the page closes", () => {
    const countdowns = createCountdowns();
    countdowns.start(1, 5000, goes("one"));
    countdowns.start(2, 5000, goes("two"));
    countdowns.stopAll();
    jest.advanceTimersByTime(60_000);
    expect(went).toEqual([]);
  });
});

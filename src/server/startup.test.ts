import { describe, expect, test } from "bun:test";
import { startupNotes } from "./startup";

const PLACES = { yunque: "/home/me/.yun", projects: "/code" };
const all = () => true;

describe("startupNotes", () => {
  test("prints nothing when everything is there", () => {
    expect(startupNotes({}, PLACES, all)).toEqual([]);
  });

  test("names what a missing projects folder disables, in one line", () => {
    const notes = startupNotes({}, { yunque: PLACES.yunque }, all);
    expect(notes).toHaveLength(1);
    for (const word of ["ALDEA_PROJECTS is not set", "terminal", "GitHub", "agent"]) expect(notes[0]).toContain(word);
    expect(startupNotes({}, PLACES, (path) => path !== "/code")).toEqual([expect.stringContaining("/code")]);
  });

  test("names what a missing Yunque home disables, with the folder it looked in", () => {
    const notes = startupNotes({}, PLACES, (path) => path !== PLACES.yunque);
    expect(notes).toHaveLength(1);
    for (const word of [PLACES.yunque, "YUN_HOME", "tickets", "batons", "ideas"]) expect(notes[0]).toContain(word);
  });

  test("says what replaced ALDEA_WORKSPACE when it is still set", () => {
    expect(startupNotes({ ALDEA_WORKSPACE: "/ws" }, PLACES, all)).toEqual([expect.stringMatching(/ALDEA_WORKSPACE.*ALDEA_PROJECTS.*YUN_HOME/)]);
  });
});

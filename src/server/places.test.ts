import { describe, expect, test } from "bun:test";
import { placesFrom } from "./places";

describe("where things live", () => {
  test("Yunque's home is ~/.yun unless YUN_HOME names another, and the projects folder has no default", () => {
    expect(placesFrom({}, "/home/me")).toEqual({ yunque: "/home/me/.yun" });
    expect(placesFrom({ YUN_HOME: "", ALDEA_PROJECTS: "" }, "/home/me")).toEqual({ yunque: "/home/me/.yun" });
    expect(placesFrom({ YUN_HOME: "/state", ALDEA_PROJECTS: "/code/" }, "/home/me")).toEqual({ yunque: "/state", projects: "/code" });
  });

  test("a leading ~/ is the home folder, since nothing expands it inside quotes", () => {
    expect(placesFrom({ YUN_HOME: "~/y", ALDEA_PROJECTS: "~/code" }, "/home/me")).toEqual({ yunque: "/home/me/y", projects: "/home/me/code" });
  });
});

import { describe, expect, test } from "bun:test";
import { parseSheet } from "./sheet";

describe("parseSheet", () => {
  test("reads each table's ticket sources, repo, drawing and district", () => {
    const result = parseSheet(`[yunque]
artifacts = "aldea-v1"
linear = "YQ"
repo = "me/yunque"
building = "forge"
color = "#3a7bd5"
district = "forge"

[reservee]
linear = "RES"
`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...result.sheet.keys()]).toEqual(["yunque", "reservee"]);
    expect(result.sheet.get("yunque")).toEqual({
      artifacts: "aldea-v1",
      linear: "YQ",
      repo: "me/yunque",
      building: "forge",
      color: "#3a7bd5",
      forge: true,
    });
    expect(result.sheet.get("reservee")).toEqual({ linear: "RES", forge: false });
  });

  test("the older one-source `tickets` key still parses, as the source it names", () => {
    const result = parseSheet(`[a]\ntickets = "linear:RES"\n\n[b]\ntickets = "artifacts:aldea-v1"\n`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sheet.get("a")).toEqual({ linear: "RES", forge: false });
    expect(result.sheet.get("b")).toEqual({ artifacts: "aldea-v1", forge: false });
  });

  test("a source the older key and its own key both declare is reported on the second line", () => {
    const result = parseSheet(`[a]\ntickets = "linear:RES"\nlinear = "DZS"\n`);
    expect(result).toMatchObject({ ok: false, error: { line: 3 } });
    if (!result.ok) expect(result.error.message).toContain("linear");
  });

  test("a workshop may say where its repo lives, as an absolute or home-relative path", () => {
    const result = parseSheet(`[aldea]\npath = "/code/aldea"\n\n[tenaza]\npath = "~/code/tenaza"\n\n[rudy]\nrepo = "me/rudy"\n`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sheet.get("aldea")).toEqual({ path: "/code/aldea", forge: false });
    expect(result.sheet.get("tenaza")).toEqual({ path: "~/code/tenaza", forge: false });
    expect(result.sheet.get("rudy")).toEqual({ repo: "me/rudy", forge: false });
  });

  test("an empty sheet is a valid sheet with no projects", () => {
    expect(parseSheet("")).toEqual({ ok: true, sheet: new Map() });
  });

  test("a syntax error names the bad line", () => {
    const result = parseSheet(`[a]
tickets = "linear:A"

[b
repo = "x/y"
`);
    expect(result).toMatchObject({ ok: false, error: { line: 4 } });
  });

  test("a missing value names its line", () => {
    const result = parseSheet(`[a]
tickets = "linear:A"
repo =
`);
    expect(result).toMatchObject({ ok: false, error: { line: 3 } });
  });

  test.each([
    ['tickets = "jira:X"', 2, "tickets"],
    ['linear = "R S"', 2, "linear"],
    ['artifacts = ""', 2, "artifacts"],
    ['repo = "not a repo"', 2, "repo"],
    ['color = "blue"', 2, "color"],
    ['district = "norte"', 2, "district"],
    ["building = 3", 2, "building"],
    ['path = "code/aldea"', 2, "path"],
    ['path = ""', 2, "path"],
    ['colour = "#fff"', 2, "unknown key"],
  ])("a bad value (%s) is reported on its own line", (line, at, word) => {
    const result = parseSheet(`[a]\n${line}\n`);
    expect(result).toMatchObject({ ok: false, error: { line: at } });
    if (!result.ok) expect(result.error.message).toContain(word);
  });

  test("a key outside any table is reported on its line", () => {
    const result = parseSheet(`# sheet\ntickets = "linear:A"\n`);
    expect(result).toMatchObject({ ok: false, error: { line: 2 } });
  });

  test("`only_listed`, above every table, keeps the map to the sheet's projects", () => {
    expect(parseSheet("only_listed = true\n\n[a]\n")).toEqual({ ok: true, sheet: new Map([["a", { forge: false }]]), onlyListed: true });
    expect(parseSheet("only_listed = false\n[a]\n")).toEqual({ ok: true, sheet: new Map([["a", { forge: false }]]), onlyListed: false });
  });

  test("`only_listed` with another value, or inside a table, is reported on its line", () => {
    expect(parseSheet(`# sheet\nonly_listed = "yes"\n`)).toMatchObject({ ok: false, error: { line: 2, message: "only_listed must be true or false" } });
    const inside = parseSheet("[a]\nonly_listed = true\n");
    expect(inside).toMatchObject({ ok: false, error: { line: 2 } });
    if (!inside.ok) expect(inside.error.message).toContain("above the first table");
  });

  test("a key by its older Spanish name says its new one, on its line", () => {
    expect(parseSheet('[a]\nbarrio = "herreria"\n')).toEqual({ ok: false, error: { line: 2, message: '[a] barrio is now district = "forge"' } });
    expect(parseSheet('[a]\nedificio = "mill"\n')).toEqual({ ok: false, error: { line: 2, message: "[a] edificio is now building" } });
  });

  test("finds the bad key's line in a later table", () => {
    const result = parseSheet(`[a]\ncolor = "#fff"\n\n[b]\ntickets = "linear:B"\ncolor = "red"\n`);
    expect(result).toMatchObject({ ok: false, error: { line: 6 } });
  });
});

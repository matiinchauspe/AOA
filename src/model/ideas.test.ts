import { describe, expect, test } from "bun:test";
import { ideasIn, withIdea, withoutIdea, withState } from "./ideas";

const NOTED = "2026-12-28";
const byHand = `# Ideas: horno

Lo que se me fue ocurriendo, sin orden.

- 2026-12-20 · taken · Un timer que avise
- 2026-12-21 · open · Recetas con fotos
  una por paso

  - y que se puedan imprimir
- Que el horno hable

## Cosas para leer

El manual del horno, página 12.
`;

describe("the ideas of a project's file", () => {
  test("each entry has its date, its state and all its lines", () => {
    expect(ideasIn(byHand).map(({ id, ...idea }) => idea)).toEqual([
      { at: "2026-12-20", state: "taken", text: "Un timer que avise" },
      { at: "2026-12-21", state: "open", text: "Recetas con fotos\nuna por paso\n\n- y que se puedan imprimir" },
      { state: "open", text: "Que el horno hable" },
    ]);
  });

  test.each([
    ["* 2026-12-28 - discarded - Con guiones", { at: NOTED, state: "discarded", text: "Con guiones" }],
    ["- 2026-12-28: Sin estado", { at: NOTED, state: "open", text: "Sin estado" }],
    ["- 2026-12-28 · Tomada · En castellano", { at: NOTED, state: "taken", text: "En castellano" }],
    ["-   Cortada a mano\nen dos renglones", { state: "open", text: "Cortada a mano\nen dos renglones" }],
    ["- open source para el horno", { state: "open", text: "open source para el horno" }],
    ["- 2026-12-28 · open · Con CRLF\r\n  y otra línea\r\n", { at: NOTED, state: "open", text: "Con CRLF\ny otra línea" }],
  ] as const)("written by hand as %j, it is read", (file, idea) => {
    expect(ideasIn(file).map(({ id, ...one }) => one)).toEqual([idea]);
  });

  test("an entry with no text is no idea", () => {
    expect(ideasIn("- \n-\n- 2026-12-28 · open ·\n")).toEqual([]);
  });

  test("the first idea starts the file", () => {
    expect(withIdea("", "horno", "Un timer", NOTED).file).toBe("# Ideas: horno\n\n- 2026-12-28 · open · Un timer\n");
  });

  test("a new one goes after the last, and nothing around it moves", () => {
    const { file, id } = withIdea(byHand, "horno", "Un timer\n\n# con título\n- y lista", NOTED);
    expect(file).toBe(byHand.replace("- Que el horno hable\n", "- Que el horno hable\n- 2026-12-28 · open · Un timer\n\n  # con título\n  - y lista\n"));
    expect(ideasIn(file).at(-1)).toEqual({ id, at: NOTED, state: "open", text: "Un timer\n\n# con título\n- y lista" });
    expect(withoutIdea(file, id)).toBe(byHand);
  });

  test("a file with no entry and no last line break keeps what it says", () => {
    expect(withIdea("Notas sueltas", "horno", "Un timer", NOTED).file).toBe("Notas sueltas\n\n- 2026-12-28 · open · Un timer\n");
  });

  test.each(['"comillas" y \'simples\'', "$(touch x) `touch y` $HOME ${HOME}", "2026-01-01 · taken · con forma de entrada", "a\n    sangrado\n\tcon tab\n\n\nb"])("%j comes back whole", (text) => {
    expect(ideasIn(withIdea(byHand, "horno", text, NOTED).file).at(-1)).toMatchObject({ at: NOTED, state: "open", text });
  });

  test("marking one changes its state and nothing else", () => {
    const [, recipes, talks] = ideasIn(byHand);
    expect(withState(byHand, recipes!.id, "discarded")).toBe(byHand.replace("2026-12-21 · open", "2026-12-21 · discarded"));
    expect(withState(byHand, talks!.id, "taken")).toBe(byHand.replace("- Que el horno", "- taken · Que el horno"));
    expect(ideasIn(withState(byHand, talks!.id, "taken")!)[2]).toEqual({ ...talks!, state: "taken" });
  });

  test("writing keeps the line breaks of the file", () => {
    const file = "- 2026-12-28 · open · Uno\r\n- 2026-12-28 · open · Dos\r\n";
    expect(withState(file, ideasIn(file)[0]!.id, "taken")).toBe(file.replace("open", "taken"));
    expect(withIdea(file, "horno", "Tres", NOTED).file).toBe(`${file}- 2026-12-28 · open · Tres\r\n`);
  });

  test("two with the same words are two", () => {
    const { file, id } = withIdea(withIdea("", "horno", "Un timer", NOTED).file, "horno", "Un timer", NOTED);
    const ids = ideasIn(file).map((idea) => idea.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids[1]).toBe(id);
  });

  test("one whose words changed by hand is no longer the one he saw", () => {
    const { file, id } = withIdea("", "horno", "Un timer", NOTED);
    const edited = file.replace("Un timer", "Dos timers");
    expect(withoutIdea(edited, id)).toBeUndefined();
    expect(withState(edited, id, "taken")).toBeUndefined();
  });
});

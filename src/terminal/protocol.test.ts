import { describe, expect, test } from "bun:test";
import { paneMessage, parsePane, parseResize, parseScroll, resizeMessage, scrollMessage } from "./protocol";

describe("terminal protocol", () => {
  test("a scroll message round-trips in both directions and is not a resize", () => {
    expect(parseScroll(scrollMessage(-4))).toBe(-4);
    expect(parseScroll(scrollMessage(7))).toBe(7);
    expect(parseResize(scrollMessage(7))).toBeUndefined();
    expect(parseScroll(resizeMessage(80, 24))).toBeUndefined();
  });

  test("a pane message round-trips, and only a pane's id is one", () => {
    expect(parsePane(paneMessage("%12"))).toBe("%12");
    for (const text of ["%12", "\u0000pane:%12 and more", paneMessage("@1"), paneMessage("%1; kill-server"), scrollMessage(3)]) expect(parsePane(text)).toBeUndefined();
  });

  test("typed text is never read as a scroll", () => {
    expect(parseScroll("scroll:3")).toBeUndefined();
    expect(parseScroll("\u0000scroll:3 and more")).toBeUndefined();
  });
});

/**
 * What the rail shows on every frame after an agent is picked, from each place it can be picked.
 *
 *   bun scripts/one-change.ts --port 4790 [--late 400] [--only strip] [--shots <dir>] [--headed]
 *
 * It drives a running aldea and only reads: point it at one with invented agents, some waiting and
 * some working, at least one of these in a workshop. It exits 1 when the rail changes more than
 * once, shows another agent, or waits for an answer before it changes.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Page } from "playwright-core";

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1]! : fallback;
};
const PORT = option("port", process.env.ALDEA_PORT ?? "4790");
const LATE = Number(option("late", "0"));
const ONLY = option("only", "");
const SHOTS = option("shots", "");
const WATCH_MS = 1_500 + 3 * LATE;

interface Seen {
  at: number;
  /** `thread`, `terminal`, `panel`, `blank` or `closed`. */
  view: string;
  who: string;
  loading: boolean;
  box: boolean;
}

function record() {
  const words = (root: Element | null | undefined, selector: string) => root?.querySelector<HTMLElement>(selector)?.innerText.trim();
  const look = () => {
    const rail = document.querySelector(".rail");
    const view = [...(rail?.querySelectorAll<HTMLElement>(".rail-view") ?? [])].find((node) => !node.hidden);
    const box = view?.querySelector("textarea.reply-text, .reply textarea") != null;
    const loading = view?.querySelector(".queue-head [role=status]") != null;
    const head = view?.querySelector(".queue-head");
    if (head) return { view: "thread", who: words(head, "small") ?? words(head, "h2") ?? "", loading, box };
    if (view?.querySelector(".agent-head")) return { view: "terminal", who: words(view, ".agent-tab[aria-current]") ?? "", loading, box };
    if (view?.querySelector(".workshop-panel")) return { view: "panel", who: view.querySelector(".workshop-panel")!.getAttribute("aria-label")!, loading, box };
    return { view: rail ? "blank" : "closed", who: "", loading, box };
  };
  const page = window as unknown as { seen: Seen[]; watch(): void };
  page.seen = [];
  let round = 0;
  page.watch = () => {
    const mine = ++round;
    page.seen = [];
    let from = performance.now();
    let last = "";
    window.addEventListener("click", () => (from = performance.now()), { capture: true, once: true });
    const frame = () => {
      if (mine !== round) return;
      const now = look();
      const said = JSON.stringify(now);
      if (said !== last) page.seen.push({ at: Math.round(performance.now() - from), ...now });
      last = said;
      requestAnimationFrame(frame);
    };
    frame();
  };
}

type Start = "open" | "closed" | "workshop" | "terminal";
interface Case {
  from: string;
  start: Start;
  /** Picks and says who, where the place names them. */
  pick(page: Page): Promise<string | undefined>;
  /** Keeps working agents out of the queue's answers for a while. */
  unloaded?: boolean;
}

const waiting = (page: Page) => page.locator(".numbers-row button:not([aria-current])").nth(2);

async function onMap(page: Page): Promise<string> {
  const shown = await page.evaluate(() => document.querySelector(".rail > .rail-view:not([hidden]) .queue-head")?.textContent ?? "");
  const world = (await page.locator(".world").boundingBox())!;
  for (let y = world.y + 60; y < world.y + world.height - 60; y += 9)
    for (let x = world.x + 60; x < world.x + world.width - 60; x += 13) {
      await page.mouse.move(x, y);
      const name = await page.evaluate(() => {
        const tip = document.querySelector<HTMLElement>("[data-agent-tip]");
        return tip?.dataset.agentTip;
      });
      if (name === undefined || shown.includes(name)) continue;
      await page.mouse.down();
      await page.mouse.up();
      return name;
    }
  throw new Error("no agent found on the map");
}

const chip = async (page: Page) => void (await page.locator(".chips .chip").first().click());

async function inStrip(page: Page) {
  const button = waiting(page);
  const name = (await button.getAttribute("title"))!.split(" · ")[0]!;
  await button.click();
  return name;
}

async function inPanel(page: Page) {
  const row = page.locator(".wp-apprentice").first();
  const name = (await row.locator("b").first().innerText()).trim();
  await row.click();
  return name;
}

const CASES: Case[] = [
  ...(["open", "closed", "workshop", "terminal"] as const).flatMap((start): Case[] => [
    { from: "map", start, pick: onMap },
    { from: "top bar", start, pick: async (page) => void (await chip(page)) },
  ]),
  { from: "strip", start: "open", pick: inStrip },
  { from: "strip", start: "terminal", pick: inStrip },
  { from: "panel list", start: "workshop", pick: inPanel },
  { from: "top bar", start: "open", pick: async (page) => void (await chip(page)), unloaded: true },
  { from: "top bar", start: "closed", pick: async (page) => void (await chip(page)), unloaded: true },
];

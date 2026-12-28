/**
 * What the rail shows on every frame after an agent is picked, from each place it can be picked.
 *
 *   bun scripts/one-change.ts --port 4790 [--late 400] [--only strip] [--shots <dir>] [--headed]
 *
 * It drives a running aldea and only reads: point it at one with invented agents, some waiting and
 * some working, and a pull request ready to merge in a workshop with agents. It exits 1 when the rail
 * does not change exactly once, shows another agent, offers a box while it loads, or, with `--late`,
 * waits for an answer before it changes.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { nameOf } from "../src/model/plates";
import { ownerOf, type QueueItem } from "../src/model/queue";
import { stateOf } from "../src/model/states";
import type { Village } from "../src/model/village";

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1]! : fallback;
};
const PORT = option("port", process.env.ALDEA_PORT ?? "4790");
const LATE = Number(option("late", "0"));
const ONLY = option("only", "");
const SHOTS = option("shots", "");
const URL_BASE = `http://127.0.0.1:${PORT}`;
/** An unloaded agent comes with the first answer after this, and the page asks every four seconds. */
const UNLOADED_MS = 1_000;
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
    if (view?.querySelector(".agent-head")) return { view: "terminal", who: words(view, ".agent-tab[aria-current]") ?? words(view, ".agent-head-workshop") ?? "", loading, box };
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
    // The map picks on pointerup, before any click.
    const picked = () => {
      from = performance.now();
      page.seen = [{ at: 0, ...look() }];
    };
    window.addEventListener("pointerdown", picked, { capture: true, once: true });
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
  /** Picks and says who, or nothing where the place names nobody. */
  pick(page: Page, people: People): Promise<string | undefined>;
  /** Keeps whoever works on the map out of the queue's answers until a while after the pick. */
  unloaded?: boolean;
}

interface People {
  names: Set<string>;
  /** A subagent's pick opens the thread of whoever started it. */
  threadOf: Map<string, string>;
  working: Set<string>;
  workingIds: Set<string>;
}

async function readPeople(): Promise<People> {
  const response = await fetch(`${URL_BASE}/api/village`);
  let text = "";
  for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
    text += chunk;
    if (text.includes("\n\n")) break;
  }
  const { village } = JSON.parse(text.split("\n\n")[0]!.replace(/^data: /, "")) as { village: Village };
  const live = new Map(village.apprentices.map((agent) => [agent.id, agent]));
  const name = (agent: Village["apprentices"][number]) => nameOf(agent, village.apprentices);
  const working = village.apprentices.filter((agent) => stateOf(agent, village, new Date()) === "working");
  return {
    names: new Set(village.apprentices.map(name)),
    threadOf: new Map(village.apprentices.map((agent) => [name(agent), name(ownerOf(agent, live))])),
    working: new Set(working.map(name)),
    workingIds: new Set(working.map(({ id }) => id)),
  };
}

const shownIn = (page: Page) => page.evaluate(() => document.querySelector(".rail > .rail-view:not([hidden])")?.textContent ?? "");
const tipIn = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>(".hover-tip .ht-title")?.innerText.trim());

async function onMap(page: Page, { names, threadOf }: People): Promise<string> {
  const shown = await shownIn(page);
  const world = (await page.locator(".world").boundingBox())!;
  for (let y = world.y + 60; y < world.y + world.height - 60; y += 14)
    for (let x = world.x + 60; x < world.x + world.width - 60; x += 14) {
      await page.mouse.move(x, y);
      const name = await tipIn(page);
      if (name === undefined || !names.has(name) || shown.includes(threadOf.get(name)!)) continue;
      await page.mouse.down();
      await page.mouse.up();
      return name;
    }
  throw new Error("no agent found on the map");
}

const inTopBar = async (page: Page) => {
  await page.locator(".chips .chip").first().click();
  return undefined;
};

async function inStrip(page: Page) {
  const button = page.locator(".numbers-row button:not([aria-current])").nth(2);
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
    { from: "top bar", start, pick: inTopBar },
  ]),
  { from: "strip", start: "open", pick: inStrip },
  { from: "strip", start: "terminal", pick: inStrip },
  { from: "panel list", start: "workshop", pick: inPanel },
  ...(["open", "closed", "workshop"] as const).map((start): Case => ({ from: "top bar", start, pick: inTopBar, unloaded: true })),
];

async function putIn(page: Page, start: Start) {
  if (start === "closed") {
    await page.keyboard.press("Escape");
    await page.locator(".rail").waitFor({ state: "detached" });
  }
  if (start === "workshop") {
    await page.locator(".chips .chip").nth(1).click();
    await page.locator(".wp-apprentice").first().waitFor();
  }
  if (start === "terminal") {
    // Whoever waits first may be a pull request or a run, which have no terminal.
    await inStrip(page);
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    await page.locator(".rail .agent-head").waitFor();
  }
}

async function run(browser: Browser, { from, start, pick, unloaded }: Case, people: People): Promise<boolean> {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, locale: "en-US" });
  const page = await context.newPage();
  let holding = unloaded === true;
  await page.route("**/api/**", async (route) => {
    await Bun.sleep(LATE);
    if (!holding || new URL(route.request().url()).pathname !== "/api/queue") return route.continue().catch(() => {});
    const response = await route.fetch();
    const queue = (await response.json()) as { items: QueueItem[] };
    await route.fulfill({ response, json: { ...queue, items: queue.items.filter((item) => !people.workingIds.has(item.id)) } }).catch(() => {});
  });
  await page.addInitScript(record);
  await page.goto(URL_BASE);
  await page.locator(".queue-head").waitFor();
  await putIn(page, start);
  await page.waitForTimeout(500 + 2 * LATE);

  await page.evaluate(() => (window as unknown as { watch(): void }).watch());
  const named = await pick(page, people);
  if (unloaded) {
    await page.waitForTimeout(UNLOADED_MS);
    holding = false;
    await page.waitForTimeout(4_000);
  }
  await page.waitForTimeout(WATCH_MS);
  const seen = await page.evaluate(() => (window as unknown as { seen: Seen[] }).seen);
  const title = `${from}, ${start}${unloaded ? ", not loaded" : ""}`;
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${title.replaceAll(/[ ,]+/g, "-")}${LATE ? `-late${LATE}` : ""}.png`) });
  await context.close();

  const changes = seen.filter((now, i) => i > 0 && (now.view !== seen[i - 1]!.view || now.who !== seen[i - 1]!.who));
  const end = seen.at(-1)!;
  const expected = named === undefined ? undefined : (people.threadOf.get(named) ?? named);
  const wrong = [
    changes.length !== 1 && `${changes.length} changes`,
    end.view !== "thread" && `ends on ${end.view}`,
    expected === undefined ? !people.working.has(end.who) && `${end.who} is not working` : end.who !== expected && `ends on ${end.who}, not ${expected}`,
    seen.some((now) => now.loading && now.box) && "a box while it loads",
    unloaded && !seen.some((now) => now.loading) && "never says it is loading",
    end.loading && "still loading at the end",
    LATE > 0 && (changes[0]?.at ?? 0) >= LATE && `waits ${changes[0]!.at} ms`,
  ].filter((fault) => fault !== false && fault !== undefined);
  console.log(`${wrong.length ? "✗" : "✓"} ${title}${wrong.length ? `: ${wrong.join("; ")}` : ""}`);
  for (const { at, view, who, loading, box } of seen) console.log(`    ${String(at).padStart(5)} ms  ${[view, who, loading && "loading", box && "box"].filter(Boolean).join(" · ")}`);
  return wrong.length === 0;
}

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const people = await readPeople();
const browser = await chromium.launch({ channel: "chrome", headless: !args.includes("--headed") });
let failed = 0;
try {
  for (const each of CASES.filter(({ from }) => !ONLY || from === ONLY)) {
    const passed = await run(browser, each, people).catch((error: Error) => {
      console.log(`✗ ${each.from}, ${each.start}: ${error.message.split("\n")[0]}`);
      return false;
    });
    if (!passed) failed++;
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);

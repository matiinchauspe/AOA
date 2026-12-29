/**
 * Chrome rasterizes WebGL and 2D on the CPU (SwiftShader) so a rerun gives the same pixels; `--gpu`
 * uses the real GPU, for looking rather than gating.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string, fallback: string) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1]! : fallback;
};
// "all" shoots the whole scene, with no layer asked for.
const LAYER = option("layer", "ground");
const PORT = Number(option("port", "5194"));
const URL_BASE = option("url", `http://127.0.0.1:${PORT}`);
const AGAINST = option("against", "");
if (!AGAINST) {
  console.error("parity needs --against <dir>: a checkout whose village this one is diffed against, on the same board and clock. --against-query adds to its URL, e.g. engine=pixi.");
  process.exit(2);
}
const AGAINST_PORT = Number(option("against-port", String(PORT + 1)));
const AGAINST_BASE = `http://127.0.0.1:${AGAINST_PORT}`;
const AGAINST_QUERY = option("against-query", "");
// Set against a Canvas reference, whose exact edges Pixi's 4-sample MSAA gives in quarters: an edge pixel
// differs by up to an eighth of the contrast, a hairline by two. Each value is the smallest that leaves
// its layer well under F, and a shape fainter than T can go missing unseen.
const TOLERANCES: Record<string, number> = { ground: 24, agents: 24, buildings: 40, props: 64, village: 64, labels: 40, sky: 24, all: 40 };
const TOLERANCE = Number(option("tolerance", String(TOLERANCES[LAYER] ?? 24)));
const FRACTION = Number(option("fraction", "0.001"));
// A frame list like "0,600,1500" lets the page's own clock run, so a walking or swinging dwarf is
// shot at the same instant on both apps; without it motion is reduced and the clock stands still.
const FRAMES = option("frames", "").split(",").filter(Boolean).map(Number);
// The "needs you" badge only shows while a session waits on a turn, so --waiting gives two workshops one.
const WAITING = flag("waiting");
const LANG = option("lang", "en");
// The camera's floor keeps fit zoom at 0.356 in 1600x1000; 1100x690 reaches 0.245.
const [vw, vh] = option("viewport", "1600x1000").split("x").map(Number);
const VIEWPORT = { width: vw!, height: vh! };
const root = realpathSync(mkdtempSync(join(tmpdir(), "aldea-parity-")));
const OUT = resolve(option("out", join(root, "out")));
mkdirSync(OUT, { recursive: true });

/** Pinned so every run sees the same village. */
const CLOCK = Math.floor(Date.now() / 60_000) * 60_000;
const PROJECTS = ["forja", "molino", "telar", "horno", "yunque", "fuelle", "tenaza", "crisol", "buril", "martillo"];

const sessions = PROJECTS.flatMap((project, i) =>
  Array.from({ length: 1 + (i % 2) }, (_, k) => ({
    id: `parity-${i}-${k}`,
    project,
    lastEventTs: new Date(CLOCK - 2000).toISOString(),
    contextTokens: 40_000 + i * 7_000,
    lastTool: { name: "Edit", ts: new Date(CLOCK - 2000).toISOString() },
    ...(WAITING && i < 2 ? { turnWait: { since: new Date(CLOCK - 7 * 60_000).toISOString() } } : {}),
  })),
);
const frameOf = (list: typeof sessions) => `data: ${JSON.stringify({ sessions: list, policy: { stallMinutes: 30, contextThresholdTokens: 150_000 } })}\n\n`;
const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
const push = (list: typeof sessions) => streams.forEach((stream) => stream.enqueue(new TextEncoder().encode(frameOf(list))));
// With --walk a second frame drops one session and adds another, so one dwarf walks out of the gate
// and one walks in, which a village at rest never shows.
const walkers = [...sessions.slice(1), { ...sessions[0]!, id: "parity-new-0", project: "molino" }];
const tenaza = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  idleTimeout: 0,
  fetch(request) {
    if (new URL(request.url).pathname !== "/events") return new Response("Not found", { status: 404 });
    let mine: ReadableStreamDefaultController<Uint8Array>;
    return new Response(
      new ReadableStream({
        start(controller) {
          mine = controller;
          streams.add(controller);
          controller.enqueue(new TextEncoder().encode(frameOf(sessions)));
        },
        cancel() {
          streams.delete(mine);
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  },
});

// Cabin below 200 commits, House below 1000, Hall from there: every tier stands in the village.
const TIERS = flag("tiers");
const STEPS = [50, 400, 1500];
function writeCommits(all?: number) {
  const counts = Object.fromEntries(PROJECTS.map((p, i) => [`me/${p}`, all ?? STEPS[i % 3]!]));
  writeFileSync(join(root, "commits.json"), JSON.stringify(counts));
}

const socket = `aldea-parity-${process.pid}`;
const tmux = (...rest: string[]) => Bun.spawnSync(["tmux", "-L", socket, ...rest], { env: { ...process.env, TMUX: undefined } });
const apps: ReturnType<typeof Bun.spawn>[] = [];
let browser: Browser | undefined;

async function stop() {
  await browser?.close().catch(() => {});
  for (const app of apps) app.kill();
  await Promise.all(apps.map((app) => app.exited));
  tenaza.stop(true);
  // kill-server leaves the socket file behind in tmux's temp dir.
  const socketPath = tmux("display-message", "-p", "#{socket_path}").stdout.toString().trim();
  tmux("kill-server");
  if (socketPath) rmSync(socketPath, { force: true });
  for (const home of ["home", "home-against"]) rmSync(join(root, home), { recursive: true, force: true });
}
process.on("SIGINT", () => void stop().then(() => process.exit(130)));

/**
 * Pixi makes a throwaway probe context to read GPU limits and loses it on purpose, so only the live
 * count speaks for the village.
 */
function countContexts() {
  const made: { gl: WebGLRenderingContext; stack: string }[] = [];
  (window as unknown as { __contexts: () => { made: number; live: number; stacks: string[] } }).__contexts = () => ({
    made: made.length,
    live: made.filter(({ gl }) => !gl.isContextLost()).length,
    stacks: made.map(({ gl, stack }) => `${gl.isContextLost() ? "lost" : "live"} ${stack}`),
  });
  const native = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    const gl = (native as (this: HTMLCanvasElement, ...a: unknown[]) => unknown).call(this, type, ...rest);
    if (gl && (type === "webgl" || type === "webgl2") && !made.some((m) => m.gl === gl)) {
      made.push({ gl: gl as WebGLRenderingContext, stack: new Error().stack ?? "" });
    }
    return gl;
  } as typeof native;
}

interface Shot {
  png: string;
  contexts: { made: number; live: number; stacks: string[] };
}

const settle = (ms: number) => Bun.sleep(ms);

interface Side {
  name: "reference" | "this";
  base: string;
  query: string;
}

async function shoot(side: Side, time: string, views: string[]): Promise<Map<string, Shot>> {
  if (flag("grow")) {
    writeCommits(150);
    await settle(1500);
  }
  const context = await browser!.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, reducedMotion: FRAMES.length ? "no-preference" : "reduce" });
  await context.addInitScript(() => localStorage.setItem("aldea.hintsSeen", "1"));
  await context.addInitScript((lang) => localStorage.setItem("aldea.lang", lang), LANG);
  await context.addInitScript(countContexts);
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log(`page error (${side.name}): ${error.message}`));
  if (FRAMES.length) await page.clock.install({ time: CLOCK });
  else await page.clock.setFixedTime(CLOCK);
  await page.goto(`${side.base}/?time=${time}${LAYER === "all" ? "" : `&layer=${LAYER}`}${side.query ? `&${side.query}` : ""}`);
  await page.waitForSelector(".stage canvas");
  await settle(3000);
  // An installed clock keeps ticking in real time until paused, which would put the apps a few
  // frames apart.
  if (FRAMES.length) await page.clock.pauseAt(CLOCK + 60_000);
  if (flag("grow")) {
    // The server re-reads the counts every pollMs; the entry given by --entry polls fast.
    writeCommits();
    await settle(1500);
    await page.clock.runFor(50);
  }
  if (flag("walk")) {
    push(walkers);
    await settle(800);
    // The page applies the frame on a timer the paused clock holds back; one flush before the first
    // shot keeps that from landing in it on one app and not the other.
    await page.clock.runFor(50);
  }
  const shots = new Map<string, Shot>();
  const grab = async (page: Page) => {
    await page.mouse.move(5, 5);
    await settle(1200);
    return page.evaluate(() => ({
      png: (document.querySelector(".stage canvas") as HTMLCanvasElement).toDataURL("image/png"),
      contexts: (window as unknown as { __contexts: () => Shot["contexts"] }).__contexts(),
    }));
  };
  const box = (await page.locator(".stage canvas").boundingBox())!;
  const wheel = async (times: number) => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < times; i++) {
      await page.mouse.wheel(0, -120);
      await settle(60);
    }
  };
  let ran = 0;
  for (const shown of views) {
    const [view, at] = shown.split("@");
    if (at) {
      await page.clock.runFor(Number(at) - ran);
      ran = Number(at);
    }
    if (view === "fit") await page.keyboard.press("0");
    // Eight steps lands near the close zoom a person uses; thirty more hits the camera's ceiling of 3.
    if (view === "close") await wheel(8);
    if (view === "mid") await wheel(3);
    if (view === "zoom3") await wheel(30);
    // wheelN is N wheel steps from fit, on a page that has no zoom control a script can set.
    if (view?.startsWith("wheel")) {
      await page.keyboard.press("0");
      await wheel(Number(view.slice(5)));
    }
    shots.set(shown, await grab(page));
  }
  await context.close();
  return shots;
}

interface Compared {
  width: number;
  height: number;
  over: number;
  max: number;
  mask: string;
}

async function compare(page: Page, a: string, b: string, tolerance: number): Promise<Compared> {
  return page.evaluate(
    async ([a, b, tolerance]) => {
      const load = (src: string) =>
        new Promise<HTMLImageElement>((ok, fail) => {
          const img = new Image();
          img.onload = () => ok(img);
          img.onerror = fail;
          img.src = src;
        });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      const pixels = (img: HTMLImageElement) => {
        const c = new OffscreenCanvas(img.width, img.height);
        const g = c.getContext("2d")!;
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, img.width, img.height).data;
      };
      const [da, db] = [pixels(ia), pixels(ib)];
      const { width, height } = ia;
      const mask = new OffscreenCanvas(width, height);
      const mg = mask.getContext("2d")!;
      const out = mg.createImageData(width, height);
      let over = 0;
      let max = 0;
      for (let i = 0; i < da.length; i += 4) {
        // A layer sits on transparency, where the canvas stores colour un-premultiplied: at an alpha of
        // 2 a one-step rounding moves a channel by 100 and shows nothing. Colour is weighed by its alpha.
        const [wa, wb] = [da[i + 3]! / 255, db[i + 3]! / 255];
        let d = Math.abs(da[i + 3]! - db[i + 3]!);
        for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(da[i + k]! * wa - db[i + k]! * wb));
        max = Math.max(max, d);
        if (d > tolerance) {
          over++;
          out.data.set([255, 0, 0, 255], i);
        } else {
          const v = Math.min(255, d * 4);
          out.data.set([v, v, v, 255], i);
        }
      }
      mg.putImageData(out, 0, 0);
      const blob = await mask.convertToBlob({ type: "image/png" });
      const mask64 = await new Promise<string>((ok) => {
        const reader = new FileReader();
        reader.onload = () => ok(reader.result as string);
        reader.readAsDataURL(blob);
      });
      return { width, height, over, max, mask: mask64 };
    },
    [a, b, tolerance] as const,
  );
}

const save = (name: string, dataUrl: string) => writeFileSync(join(OUT, name), Buffer.from(dataUrl.split(",")[1]!, "base64"));

function start(cwd: string, port: number, home: string) {
  return Bun.spawn(["bun", option("entry", "src/server/main.ts")], {
    cwd,
    env: {
      ...process.env,
      NODE_ENV: "production",
      ALDEA_PORT: String(port),
      ALDEA_HOME: join(root, home),
      TENAZA_URL: `http://127.0.0.1:${tenaza.port}`,
      ALDEA_TMUX_SOCKET: socket,
      ALDEA_TMUX_SESSION: "aldea",
      ALDEA_COMMITS: join(root, "commits.json"),
    },
    stdout: "ignore",
    stderr: "inherit",
  });
}

let failed = false;
try {
  for (const home of ["home", "home-against"]) {
    mkdirSync(join(root, home));
    if (TIERS || flag("grow")) writeFileSync(join(root, home, "workshops.toml"), PROJECTS.map((p) => `[${p}]\nrepo = "me/${p}"\n`).join("\n"));
  }
  if (TIERS || flag("grow")) writeCommits(flag("grow") ? 150 : undefined);
  else writeFileSync(join(root, "commits.json"), "{}");
  if (!flag("url")) {
    tmux("-f", "/dev/null", "new-session", "-d", "-s", "aldea", "-n", "idle");
    apps.push(start(join(import.meta.dir, ".."), PORT, "home"));
  }
  apps.push(start(resolve(AGAINST), AGAINST_PORT, "home-against"));
  for (const base of [URL_BASE, AGAINST_BASE]) {
    for (let tries = 0; ; tries++) {
      if (await fetch(`${base}/`).then((r) => r.ok, () => false)) break;
      if (tries > 100) throw new Error(`the app never answered at ${base}`);
      await Bun.sleep(100);
    }
  }

  const software = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing", "--disable-accelerated-2d-canvas"];
  browser = await chromium.launch({ channel: "chrome", headless: !flag("headed"), args: flag("gpu") ? [] : software });
  const blank = await (await browser.newContext()).newPage();
  const named = option("views", "").split(",").filter(Boolean);
  const zoomed = named.length ? named : ["fit", "close", ...(flag("zoom3") ? ["zoom3"] : [])];
  const views = FRAMES.length ? FRAMES.map((at) => `fit@${at}`) : zoomed;
  console.log(`layer ${LAYER} · tolerance ${TOLERANCE} per channel · fail above ${(FRACTION * 100).toFixed(2)}% of pixels · ${flag("gpu") ? "GPU" : "SwiftShader"} · ${OUT}`);
  const reference: Side = { name: "reference", base: AGAINST_BASE, query: AGAINST_QUERY };
  const mine: Side = { name: "this", base: URL_BASE, query: "" };
  // The first page after a server starts sees the village while it is still settling, so each app
  // is loaded once and thrown away: two runs of it differ by 0.1% on their own.
  await shoot(reference, "14:00", []);
  await shoot(mine, "14:00", []);
  for (const time of option("times", "14:00,22:00").split(",")) {
    const a = await shoot(reference, time, views);
    const b = await shoot(mine, time, views);
    for (const view of views) {
      const name = `${time.replace(":", "")}-${view}`;
      const ra = a.get(view)!;
      const rb = b.get(view)!;
      const r = await compare(blank, ra.png, rb.png, TOLERANCE);
      save(`${name}-reference.png`, ra.png);
      save(`${name}-this.png`, rb.png);
      save(`${name}-diff.png`, r.mask);
      const fraction = r.over / (r.width * r.height);
      const bad = fraction > FRACTION || rb.contexts.live !== 1;
      failed ||= bad;
      console.log(
        `${bad ? "FAIL" : "ok  "} ${name.padEnd(11)} ${(fraction * 100).toFixed(3)}% over (${r.over} px, max delta ${r.max}) · WebGL contexts ${rb.contexts.live} live of ${rb.contexts.made}`,
      );
      if (flag("stacks")) for (const stack of rb.contexts.stacks) console.log(stack);
    }
  }
} finally {
  await stop();
}
process.exit(failed ? 1 : 0);

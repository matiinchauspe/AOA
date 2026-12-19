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
const LAYER = option("layer", "ground");
const PORT = Number(option("port", "5194"));
const URL_BASE = option("url", `http://127.0.0.1:${PORT}`);
// On the ground the engines' anti-aliasing differs by up to ~24 per channel; past that only the
// island's silhouette edge is left, at most 0.044% of pixels. A shape fainter than 24, like the
// dashed trails, can go missing unseen; dropping the Square and the clearing scores 0.55%.
const TOLERANCE = Number(option("tolerance", "24"));
const FRACTION = Number(option("fraction", "0.001"));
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
  })),
);
const tenaza = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  idleTimeout: 0,
  fetch(request) {
    if (new URL(request.url).pathname !== "/events") return new Response("Not found", { status: 404 });
    const frame = `data: ${JSON.stringify({ sessions, policy: { stallMinutes: 30, contextThresholdTokens: 150_000 } })}\n\n`;
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(frame));
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  },
});

const socket = `aldea-parity-${process.pid}`;
const tmux = (...rest: string[]) => Bun.spawnSync(["tmux", "-L", socket, ...rest], { env: { ...process.env, TMUX: undefined } });
let app: ReturnType<typeof Bun.spawn> | undefined;
let browser: Browser | undefined;

async function stop() {
  await browser?.close().catch(() => {});
  app?.kill();
  await app?.exited;
  tenaza.stop(true);
  // kill-server leaves the socket file behind in tmux's temp dir.
  const socketPath = tmux("display-message", "-p", "#{socket_path}").stdout.toString().trim();
  tmux("kill-server");
  if (socketPath) rmSync(socketPath, { force: true });
  rmSync(join(root, "home"), { recursive: true, force: true });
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

async function shoot(engine: "canvas" | "pixi", time: string, views: string[]): Promise<Map<string, Shot>> {
  const context = await browser!.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await context.addInitScript(() => localStorage.setItem("aldea.hintsSeen", "1"));
  await context.addInitScript(countContexts);
  const page = await context.newPage();
  await page.clock.setFixedTime(CLOCK);
  await page.goto(`${URL_BASE}/?time=${time}&layer=${LAYER}${engine === "pixi" ? "&engine=pixi" : ""}`);
  await page.waitForSelector(".stage canvas");
  await settle(3000);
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
  for (const view of views) {
    if (view === "fit") await page.keyboard.press("0");
    // Eight steps lands near the close zoom a person uses; thirty more hits the camera's ceiling of 3.
    if (view === "close") await wheel(8);
    if (view === "zoom3") await wheel(30);
    shots.set(view, await grab(page));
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
        let d = 0;
        for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs(da[i + k]! - db[i + k]!));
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

let failed = false;
try {
  if (!flag("url")) {
    mkdirSync(join(root, "home"));
    writeFileSync(join(root, "commits.json"), "{}");
    tmux("-f", "/dev/null", "new-session", "-d", "-s", "aldea", "-n", "idle");
    app = Bun.spawn(["bun", "src/server/main.ts"], {
      cwd: join(import.meta.dir, ".."),
      env: {
        ...process.env,
        NODE_ENV: "production",
        ALDEA_PORT: String(PORT),
        ALDEA_HOME: join(root, "home"),
        TENAZA_URL: `http://127.0.0.1:${tenaza.port}`,
        ALDEA_TMUX_SOCKET: socket,
        ALDEA_TMUX_SESSION: "aldea",
        ALDEA_COMMITS: join(root, "commits.json"),
      },
      stdout: "ignore",
      stderr: "inherit",
    });
    for (let tries = 0; ; tries++) {
      if (await fetch(`${URL_BASE}/`).then((r) => r.ok, () => false)) break;
      if (tries > 100) throw new Error(`the app never answered on ${PORT}`);
      await Bun.sleep(100);
    }
  }

  const software = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-gpu-compositing", "--disable-accelerated-2d-canvas"];
  browser = await chromium.launch({ channel: "chrome", headless: !flag("headed"), args: flag("gpu") ? [] : software });
  const blank = await (await browser.newContext()).newPage();
  const views = ["fit", "close", ...(flag("zoom3") ? ["zoom3"] : [])];
  console.log(`layer ${LAYER} · tolerance ${TOLERANCE} per channel · fail above ${(FRACTION * 100).toFixed(2)}% of pixels · ${flag("gpu") ? "GPU" : "SwiftShader"} · ${OUT}`);
  for (const time of ["14:00", "22:00"]) {
    const canvas = await shoot("canvas", time, views);
    const pixi = await shoot("pixi", time, views);
    for (const view of views) {
      const name = `${time.replace(":", "")}-${view}`;
      const a = canvas.get(view)!;
      const b = pixi.get(view)!;
      const r = await compare(blank, a.png, b.png, TOLERANCE);
      save(`${name}-canvas.png`, a.png);
      save(`${name}-pixi.png`, b.png);
      save(`${name}-diff.png`, r.mask);
      const fraction = r.over / (r.width * r.height);
      const bad = fraction > FRACTION || b.contexts.live !== 1 || a.contexts.made !== 0;
      failed ||= bad;
      console.log(
        `${bad ? "FAIL" : "ok  "} ${name.padEnd(11)} ${(fraction * 100).toFixed(3)}% over (${r.over} px, max delta ${r.max}) · WebGL contexts canvas ${a.contexts.made}, pixi ${b.contexts.live} live of ${b.contexts.made}`,
      );
      if (flag("stacks")) for (const stack of b.contexts.stacks) console.log(stack);
    }
  }
} finally {
  await stop();
}
process.exit(failed ? 1 : 0);

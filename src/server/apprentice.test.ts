import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { issueId } from "../model/issues";
import { apprenticePrompt, createApprentices, freePrompt, launchCommand, resumePrompt, workPrompt } from "./apprentice";
import { createTmuxHost } from "./terminal/tmux";

setDefaultTimeout(20_000);

const YUNQUE = "/home/me/.yun";
const at = (project: string, cwd: string | undefined = "/w") => ({ project, folder: project, cwd });

const never = { windows: async () => [], elsewhere: async () => [], open: async () => Promise.reject(new Error("opened")), attach: async () => Promise.reject(new Error("no")), send: async () => {}, press: async () => {}, screen: async () => "" };

// Its own tmux server and a stub in place of claude: no real session starts and the human's tmux is untouched.
const socket = `aldea-apprentice-${process.pid}`;
const dir = realpathSync(mkdtempSync(join(tmpdir(), "aldea-apprentice-")));
afterAll(() => {
  const path = Bun.spawnSync(["tmux", "-L", socket, "display-message", "-p", "#{socket_path}"]).stdout.toString().trim();
  Bun.spawnSync(["tmux", "-L", socket, "kill-server"]);
  if (path) rmSync(path, { force: true });
  rmSync(dir, { recursive: true, force: true });
});

describe("the prompt", () => {
  test("asks for the label first, then the ticket, and carries no ticket text or go/wait instruction", () => {
    const prompt = apprenticePrompt(at("yunque"), "aldea-v1/10", YUNQUE);
    expect(prompt.startsWith("Your first shell command must be exactly: tenaza label project=yunque ticket=aldea-v1/10.")).toBe(true);
    expect(prompt).toContain("read ticket aldea-v1/10 of project yunque through the harness");
    expect(prompt).not.toMatch(/\b(wait|go ahead|proceed|confirm)\b/i);
  });
});

describe("a path-named workshop", () => {
  const path = "/Users/me/code/estudio";
  const where = { project: path, folder: "estudio", cwd: path };
  const prompts = {
    delegate: apprenticePrompt(where, "v1/03", YUNQUE),
    train: freePrompt(where, YUNQUE),
    resume: resumePrompt(where, "handoff-estudio-x.md", YUNQUE),
  };

  test("keeps the path as the label, the one the workshop recognises", () => {
    expect(prompts.delegate).toStartWith(`Your first shell command must be exactly: tenaza label project=${path} ticket=v1/03.`);
    expect(prompts.train).toStartWith(`Your first shell command must be exactly: tenaza label project=${path}.`);
    expect(prompts.resume).toStartWith(`Your first shell command must be exactly: tenaza label project=${path}.`);
  });

  test("names the artifacts folder the harness reads, and the path nowhere past the label", () => {
    for (const prompt of Object.values(prompts)) {
      expect(prompt).toContain("In the harness this is project estudio, whose artifacts are in /home/me/.yun/artifacts/estudio/.");
      expect(prompt.split(path)).toHaveLength(2);
    }
    expect(prompts.delegate).toContain("read ticket v1/03 of project estudio through the harness");
  });
});

describe("a free agent's prompt", () => {
  test("labels the project alone and waits for instructions", () => {
    const prompt = freePrompt(at("yunque"), YUNQUE);
    expect(prompt.startsWith("Your first shell command must be exactly: tenaza label project=yunque.")).toBe(true);
    expect(prompt).not.toContain("ticket=");
    expect(prompt).toMatch(/wait/i);
  });
});

describe("a resume prompt", () => {
  test("labels the project alone, names the baton file, and has the agent check it against git, report and wait", () => {
    const prompt = resumePrompt(at("yunque"), "handoff-yunque-x.md", YUNQUE);
    expect(prompt.startsWith("Your first shell command must be exactly: tenaza label project=yunque.")).toBe(true);
    expect(prompt).not.toContain("ticket=");
    expect(prompt).toContain("the baton /home/me/.yun/handoffs/handoff-yunque-x.md");
    expect(prompt).toMatch(/against git/);
    expect(prompt).toMatch(/report/i);
    expect(prompt).toMatch(/wait for instructions/);
  });
});

describe("resuming a baton", () => {
  function withBaton() {
    const yunque = join(dir, `resume-${Math.random().toString(36).slice(2)}`);
    mkdirSync(join(yunque, "handoffs"), { recursive: true });
    writeFileSync(join(yunque, "handoffs", "handoff-yunque-x.md"), "# Handoff\n");
    writeFileSync(join(yunque, "secret.md"), "not a baton\n");
    const opened: { name: string; cwd: string; command: string }[] = [];
    const host = { ...never, open: async (w: { name: string; cwd: string; command: string }) => (opened.push(w), { id: "@4", name: w.name, command: "claude", path: w.cwd }) };
    return { apprentices: createApprentices(host, { places: { yunque }, claude: "/c" }), opened, yunque };
  }

  test("opens a window in the project's folder with the resume prompt, and its spawn carries no ticket", async () => {
    const { apprentices, opened, yunque } = withBaton();
    const result = await apprentices.resume(at("yunque"), "handoff-yunque-x.md", ["old"]);
    expect(result).toMatchObject({ ok: true, spawn: { dir: "/w", project: "yunque", before: ["old"] } });
    expect(result.ok && "ticket" in result.spawn).toBe(false);
    expect(opened).toEqual([{ name: "yunque", cwd: "/w", command: launchCommand("/c", resumePrompt(at("yunque"), "handoff-yunque-x.md", yunque)) }]);
  });

  test("refuses a file outside the real listing of the handoffs before anything opens", async () => {
    const { apprentices, opened } = withBaton();
    for (const file of ["handoff-missing.md", "../secret.md", "../../etc/passwd", "secret.md", "handoff-yunque-x.md; rm -rf ~", ""]) {
      expect(await apprentices.resume(at("yunque"), file, [])).toMatchObject({ ok: false, status: 404 });
    }
    expect(opened).toEqual([]);
  });

  test("refuses an unsafe project word, and a project with no folder", async () => {
    const { apprentices } = withBaton();
    expect(await apprentices.resume(at("a b"), "handoff-yunque-x.md", [])).toMatchObject({ ok: false, status: 400 });
    expect(await apprentices.resume({ project: "yunque", folder: "yunque" }, "handoff-yunque-x.md", [])).toMatchObject({ ok: false, status: 409, error: "no-repo" });
  });
});

describe("the launched command", () => {
  test("opens a tmux window in the project's folder running the stub with the prompt as its one argument", async () => {
    const out = join(dir, "record");
    const stub = join(dir, "claude-stub");
    writeFileSync(stub, `#!/bin/sh\n{ pwd; printf '%s\\n' "$#"; printf '%s' "$1"; } > '${out}'\nsleep 30\n`);
    chmodSync(stub, 0o755);
    const repo = join(dir, "repo");
    mkdirSync(repo);

    const host = createTmuxHost({ session: "aldea", socket });
    const result = await createApprentices(host, { places: { yunque: YUNQUE }, claude: stub }).create(at("yunque", repo), "aldea-v1/10", ["old"]);
    expect(result).toMatchObject({ ok: true, spawn: { dir: repo, project: "yunque", ticket: "aldea-v1/10", before: ["old"] } });

    for (let i = 0; i < 100 && !Bun.file(out).size; i++) await Bun.sleep(50);
    const [cwd, argc, ...prompt] = readFileSync(out, "utf8").split("\n");
    expect(cwd).toBe(repo);
    expect(argc).toBe("1");
    expect(prompt.join("\n")).toBe(apprenticePrompt(at("yunque"), "aldea-v1/10", YUNQUE));
    expect(await host.windows()).toHaveLength(1);
  });

  test("a free agent's window is named for its project and its spawn carries no ticket", async () => {
    const opened: { name: string; command: string }[] = [];
    const host = { ...never, open: async (w: { name: string; cwd: string; command: string }) => (opened.push(w), { id: "@3", name: w.name, command: "claude", path: w.cwd }) };
    const result = await createApprentices(host, { places: { yunque: YUNQUE }, claude: "/c" }).create(at("yunque"), undefined, ["old"]);
    expect(result).toMatchObject({ ok: true, spawn: { dir: "/w", project: "yunque", before: ["old"] } });
    expect(result.ok && "ticket" in result.spawn).toBe(false);
    expect(opened).toEqual([{ name: "yunque", cwd: "/w", command: launchCommand("/c", freePrompt(at("yunque"), YUNQUE)) } as never]);
  });

  test("quotes a path with a single quote so the shell sees one word", () => {
    expect(launchCommand("/a b/it's", "p q")).toBe(`'/a b/it'\\''s' 'p q'`);
  });
});

describe("an agent that starts with his message", () => {
  const HOSTILE = [
    `-n arreglá "los títulos" de 'telar'`,
    "mañana $HOME ${HOME} $(touch pwned) `touch pwned` \\",
    "",
    "  ; touch pwned; && touch pwned | touch pwned #{pane_id} %h !! *",
    `it's 'done' \\' ; touch pwned ;`,
  ].join("\n");

  test("hands the message over whole, as one argument no shell reads", async () => {
    const repo = join(dir, "work");
    mkdirSync(repo);
    const out = join(dir, "work-record");
    const stub = join(dir, "work-stub");
    writeFileSync(stub, `#!/bin/sh\n{ printf '%s\\n' "$#"; printf '%s' "$1"; } > '${out}.part'\nmv '${out}.part' '${out}'\nsleep 30\n`);
    chmodSync(stub, 0o755);
    const host = createTmuxHost({ session: "aldea", socket });
    for (const text of [HOSTILE, "-rf"]) {
      rmSync(out, { force: true });
      const result = await createApprentices(host, { claude: stub }).work({ text, where: at("telar", repo) });
      expect(result).toMatchObject({ ok: true, window: { tmux: { panes: [expect.stringMatching(/^%\d+$/)] } } });
      for (let i = 0; i < 100 && !existsSync(out); i++) await Bun.sleep(50);
      const [argc, ...prompt] = readFileSync(out, "utf8").split("\n");
      expect(argc).toBe("1");
      expect(prompt.join("\n")).toBe(workPrompt({ text, where: at("telar") }));
      expect(prompt.join("\n")).toEndWith(`\n\n${text}`);
    }
    expect(readdirSync(repo)).toEqual([]);
  });

  test("one too long for tmux opens nothing and says so", async () => {
    const host = createTmuxHost({ session: "aldea", socket });
    const before = (await host.windows()).length;
    const result = await createApprentices(host, { claude: "/bin/true" }).work({ text: "ñ".repeat(9_000), where: at("telar", dir) });
    expect(result).toEqual({ ok: false, status: 413, error: "long" });
    expect(await host.windows()).toHaveLength(before);
  });

  test("is told to act on it at once, without a ticket", () => {
    const prompt = workPrompt({ text: "arreglá los títulos", where: at("telar") });
    expect(prompt).toStartWith("Your first shell command must be exactly: tenaza label project=telar.");
    expect(prompt).toMatch(/Act on it now/);
    expect(prompt).toMatch(/take no ticket/);
  });

  test("for something big, is told to think it through one question at a time and to build nothing", () => {
    const prompt = workPrompt({ text: "un generador de juegos", where: at("telar"), think: true });
    expect(prompt).toMatch(/one question at a time/);
    expect(prompt).toMatch(/build nothing/);
    expect(prompt).not.toMatch(/Act on it now/);
  });

  test("with no project, carries no label", () => {
    expect(workPrompt({ text: "algo", think: true })).not.toMatch(/tenaza label|project=/);
  });
});

describe("where the window opens", () => {
  const host = (opened: string[]) => ({ ...never, open: async ({ name, cwd }: { name: string; cwd: string }) => (opened.push(cwd), { id: "@1", name, command: "", path: cwd }) });

  test("work of no project opens in the projects folder, and nowhere when there is none", async () => {
    const opened: string[] = [];
    expect(await createApprentices(host(opened), { places: { projects: dir } }).work({ text: "algo" })).toMatchObject({ ok: true, spawn: { dir } });
    expect(await createApprentices(host(opened), { places: { projects: join(dir, "typo") } }).work({ text: "algo" })).toEqual({ ok: false, status: 503, error: "projects" });
    expect(await createApprentices(host(opened), {}).work({ text: "algo" })).toEqual({ ok: false, status: 503, error: "projects" });
    expect(opened).toEqual([dir]);
  });

  test("inside a bigger repo, the spawn carries the repo's root, which is what an unlabelled session reports", async () => {
    const repo = join(dir, "mono");
    mkdirSync(join(repo, "app"), { recursive: true });
    Bun.spawnSync(["git", "init", "-q", repo]);
    const opened: string[] = [];
    expect(await createApprentices(host(opened), {}).create(at("app", join(repo, "app")), undefined, [])).toMatchObject({ ok: true, spawn: { dir: repo } });
    expect(opened).toEqual([join(repo, "app")]);
  });
});

describe("refusals", () => {
  test("a project with no folder opens nothing", async () => {
    const lost = { project: "p", folder: "p" };
    expect(await createApprentices(never, {}).create(lost, "t", [])).toEqual({ ok: false, status: 409, error: "no-repo" });
    expect(await createApprentices(never, { places: { projects: "/code" } }).work({ text: "algo", where: lost })).toEqual({ ok: false, status: 409, error: "no-repo" });
  });

  test("a value with a space or quote would split the label, so it is refused before anything opens", async () => {
    const apprentices = createApprentices(never, {});
    for (const [project, ticket] of [["a b", "t"], ["p", "it's"], ["p", ""]] as const) {
      expect(await apprentices.create(at(project), ticket, [])).toMatchObject({ ok: false, status: 400 });
    }
  });

  test("a GitHub issue's id passes the one-word check, and a bare #42 does not", async () => {
    const opened: string[] = [];
    const host = { ...never, open: async ({ name }: { name: string }) => (opened.push(name), { id: "@1", name, command: "", path: "/w" }) };
    const apprentices = createApprentices(host, {});
    expect(await apprentices.create(at("aldea"), issueId(42), [])).toMatchObject({ ok: true, spawn: { ticket: "GH-42" } });
    expect(opened).toEqual(["GH-42"]);
    expect(await apprentices.create(at("aldea"), "#42", [])).toMatchObject({ ok: false, status: 400 });
  });

  test("a host that cannot open the window is reported as a bad gateway", async () => {
    expect(await createApprentices(never, {}).create(at("p"), "t", [])).toMatchObject({ ok: false, status: 502 });
  });
});

describe("readiness", () => {
  test("says it cannot train without tmux", async () => {
    expect(await createApprentices({ ...never, available: async () => false }, {}).readiness()).toEqual({ ready: false, reason: "tmux" });
    expect(await createApprentices({ ...never, available: async () => true }, {}).readiness()).toEqual({ ready: true });
    expect(await createApprentices(never, {}).readiness()).toEqual({ ready: true });
  });
});

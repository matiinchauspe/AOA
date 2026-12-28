import { describe, expect, test } from "bun:test";
import { foremanBrief, foremanHears, reportsOf, type Followed, type Report, type Village } from "./foreman";
import type { PullItem, SessionItem } from "./queue";

const session = (id: string, more: Partial<SessionItem> = {}): SessionItem => ({ kind: "session", id, project: "x", state: "waiting", asks: false, runs: "here", helpers: [], ...more });
const permission = { tool: "Bash", details: [], answerable: true } as unknown as SessionItem["permission"];
const question = { answerable: true } as unknown as SessionItem["question"];
const pull: PullItem = {
  kind: "pull",
  id: "pull:forja#7",
  project: "forja",
  state: "working",
  asks: false,
  hasFragua: true,
  pull: { number: 7, title: "Seven", url: "u", draft: false, checks: "pass", fragua: "none", labels: [], running: true, body: "", remarks: [] },
};

const VILLAGE: Village = {
  items: [
    session("held", { why: "hold", asks: true }),
    session("asked", { why: "prompt", asks: true, permission }),
    session("options", { why: "prompt", asks: true, question }),
    session("done", { why: "done" }),
    session("old", { why: "prompt", permission, forgotten: true }),
    session("busy", { state: "working" }),
    session("busier", { state: "working" }),
    session("still", { state: "stalled" }),
    pull,
  ],
  homes: {
    held: { project: "aldea" },
    asked: { project: "aldea-chat" },
    options: { project: "aldea" },
    done: { project: "forja" },
    old: { project: "aldea" },
    busy: { project: "aldea" },
    busier: { project: "legal-liquidations" },
    still: { project: "aldea" },
    [pull.id]: { project: "forja" },
  },
  projects: ["aldea", "aldea-chat", "forja", "legal-liquidations", "diseño"],
};
const hears = (said: string, channel?: string) => foremanHears(said, channel, VILLAGE);
const ALL = { does: "brief", waiting: 4, working: 2, first: ["held", "asked", "options"] };

describe("the brief", () => {
  test("says how many wait and work, with the first three that wait in the queue's order", () => {
    expect(foremanBrief(VILLAGE)).toEqual({ does: "brief", waiting: 4, working: 2, first: ["held", "asked", "options"] });
  });

  test("of a project counts only what is that project's", () => {
    expect(foremanBrief(VILLAGE, "aldea")).toEqual({ does: "brief", project: "aldea", waiting: 2, working: 1, first: ["held", "options"] });
    expect(foremanBrief(VILLAGE, "diseño")).toEqual({ does: "brief", project: "diseño", waiting: 0, working: 0, first: [] });
  });
});

describe("asking how things are", () => {
  test.each([
    "¿Qué me espera?",
    "que me espera",
    "¿Quién me espera?",
    "¿Quiénes me esperan?",
    "Hola, ¿cómo viene todo?",
    "como va",
    "¿Cómo están las cosas?",
    "¿Qué hay?",
    "¿Qué falta?",
    "¿Alguna novedad?",
    "Dame un resumen",
    "What's waiting for me?",
    "what’s waiting",
    "Who is waiting?",
    "How's everything going?",
    "how are things",
    "What's new?",
    "Give me a summary",
    "status",
  ])("%s", (said) => expect(hears(said)).toEqual(ALL as never));

  test.each(["¿Cómo viene aldea?", "como viene ALDEA", "Che, ¿y aldea cómo viene?", "¿Qué me espera en aldea?", "How is aldea doing?", "What's waiting for me in aldea?", "mostrame cómo viene aldea"])("%s, for that project", (said) =>
    expect(hears(said)).toEqual(foremanBrief(VILLAGE, "aldea")),
  );

  test("in a channel its project is understood, unless he names another", () => {
    expect(hears("¿Cómo viene?", "forja")).toEqual(foremanBrief(VILLAGE, "forja"));
    expect(hears("¿Cómo viene aldea?", "forja")).toEqual(foremanBrief(VILLAGE, "aldea"));
  });
});

describe("the project he names", () => {
  test.each([
    ["¿Cómo viene aldea-chat?", "aldea-chat"],
    ["how is aldea chat going", "aldea-chat"],
    ["¿Cómo viene aldea?", "aldea"],
    ["¿Cómo viene legal liquidations?", "legal-liquidations"],
    ["¿Cómo viene legal?", "legal-liquidations"],
    ["¿Cómo viene diseno?", "diseño"],
    ["¿Cómo viene DISEÑO?", "diseño"],
  ])("%s", (said, project) => expect(hears(said)).toMatchObject({ does: "brief", project }));

  test("is never guessed", () => {
    expect(hears("¿Cómo viene aldeano?")).toEqual({ does: "unclear" });
    expect(hears("¿Cómo viene horno?", "aldea")).toEqual({ does: "unclear" });
    expect(hears("¿Cómo vienen aldea y forja?")).toEqual({ does: "unclear" });
    expect(foremanHears("¿Cómo viene legal?", undefined, { ...VILLAGE, projects: [...VILLAGE.projects, "legal-forms"] })).toEqual({ does: "unclear" });
  });
});

describe("taking him somewhere", () => {
  test.each(["Llevame a aldea", "llévame al canal de aldea", "Abrime # aldea", "abrí aldea", "Mostrame aldea", "Vamos a aldea", "Take me to aldea", "open the aldea channel", "Go to aldea", "show me aldea, please"])("%s", (said) =>
    expect(hears(said, "forja")).toEqual({ does: "go", channel: "aldea" }),
  );

  test("goes to the longer of two names that contain each other when he says it whole", () => {
    expect(hears("Llevame a aldea-chat")).toEqual({ does: "go", channel: "aldea-chat" });
  });

  test("general is a channel too", () => {
    expect(hears("Llevame a general", "aldea")).toEqual({ does: "go" });
    expect(hears("take me to # general", "aldea")).toEqual({ does: "go" });
  });

  test.each(["Llevame", "Llevame a horno", "Take me to horno", "Abrí un agente en aldea", "Open an agent in aldea"])("%s, which names no channel to open", (said) => expect(hears(said, "forja")).toEqual({ does: "unclear" }));
});

describe("permissions", () => {
  test.each(["Aprobá todo", "aproba el permiso", "Aprobalo", "Dale, aprobá eso", "Rechazá el de Nati", "rechazalo", "¿Podés aprobar los permisos?", "Approve it", "approve everything", "Please reject that one", "Deny it"])("%s: he shows the ones that wait and answers none", (said) =>
    expect(hears(said)).toEqual({ does: "permissions", items: ["held", "asked"] }),
  );

  test("of the project he names, or of the channel's", () => {
    expect(hears("Aprobá lo de aldea-chat")).toEqual({ does: "permissions", project: "aldea-chat", items: ["asked"] });
    expect(hears("Reject it", "aldea")).toEqual({ does: "permissions", project: "aldea", items: ["held"] });
    expect(hears("Aprobá", "forja")).toEqual({ does: "permissions", project: "forja", items: [] });
  });
});

describe("anything else is not clear", () => {
  test.each([
    "Agregá un botón para aprobar permisos en aldea",
    "Arreglá el estado de aldea",
    "Tengo una idea",
    "Decile a Nati que me espere",
    "Quiero crear algo nuevo",
    "dale",
    "No apruebes nada",
    "Fix the status bar in aldea",
    "How do I reject a permission?",
    "¿Cómo está hecho el login de aldea?",
    "aldea",
    "?",
  ])("%s", (said) => expect(hears(said, "aldea")).toEqual({ does: "unclear" }));
});

describe("what he reports", () => {
  const told = (state: SessionItem["state"], sent?: SessionItem["sent"], id = "nati") => session(id, { state, wrote: true, ...(sent && { sent }) });
  const reads = (...frames: SessionItem[][]) => {
    let followed: Followed | undefined;
    return frames.map((items) => {
      const { followed: next, reports } = reportsOf(followed, items);
      followed = next;
      return reports;
    });
  };
  const back: Report[] = [{ does: "back", item: "nati" }];
  const lost: Report[] = [{ does: "lost", item: "nati" }];

  test("an agent he wrote to that comes back, once for each message", () => {
    expect(reads([session("nati")], [told("working", { at: 1, state: "sent" })], [told("working", { at: 1, state: "taken" })], [told("waiting", { at: 1, state: "taken" })], [told("waiting", { at: 1, state: "taken" })])).toEqual([[], [], [], back, []]);
    expect(reads([told("working", { at: 1, state: "taken" })], [told("waiting", { at: 1, state: "taken" })], [told("working", { at: 1, state: "taken" })], [told("waiting", { at: 1, state: "taken" })])).toEqual([[], back, [], []]);
    expect(reads([told("working", { at: 1, state: "taken" })], [told("waiting", { at: 1, state: "taken" })], [told("working", { at: 2, state: "taken" })], [told("waiting", { at: 2, state: "taken" })])).toEqual([[], back, [], back]);
  });

  test("one that came back between two reads", () => {
    expect(reads([session("nati")], [told("waiting", { at: 1, state: "taken" })])).toEqual([[], back]);
  });

  test("not before his message arrives, nor one he did not write to", () => {
    expect(reads([session("nati")], [told("waiting", { at: 1, state: "sent" })])).toEqual([[], []]);
    expect(reads([session("nati", { state: "working" })], [session("nati")])).toEqual([[], []]);
  });

  test("a message that did not arrive, once, and the agent's return if it arrived late", () => {
    const missed = told("waiting", { at: 1, state: "returned" });
    expect(reads([session("nati")], [missed], [missed], [told("working", { at: 1, state: "taken" })], [told("waiting", { at: 1, state: "taken" })])).toEqual([[], lost, [], [], back]);
  });

  test("nothing of what had already happened when the page opened", () => {
    expect(reads([told("waiting", { at: 1, state: "taken" })], [told("waiting", { at: 1, state: "taken" })])).toEqual([[], []]);
    expect(reads([told("waiting", { at: 1, state: "returned" })], [told("waiting", { at: 1, state: "returned" })])).toEqual([[], []]);
  });

  test("an agent missing from one read is still followed", () => {
    expect(reads([told("working", { at: 1, state: "taken" })], [], [told("waiting", { at: 1, state: "taken" })])).toEqual([[], [], back]);
  });
});

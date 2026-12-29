import { describe, expect, test } from "bun:test";
import { anyoneToTell, asksFirst, foremanBrief, foremanHears, foremanIsTold, foremanPasses, foremanStarts, foremanWorks, reportsOf, type Followed, type Report, type Village } from "./foreman";
import type { Backlog, TicketItem } from "./backlog";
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
  names: {},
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

const ticket = (id: string, more: Partial<TicketItem> = {}): TicketItem => {
  const home = more.home ?? "aldea";
  return { kind: "ticket", id: `ticket:${home}/${id}`, state: "ready", project: home, home, ticket: id, title: id, source: "artifacts", afk: true, unblocks: 0, waitsFor: [], ...more };
};

describe("the ticket he would start", () => {
  const one = ticket("v8/01", { unblocks: 1 });
  const two = ticket("web/02", { unblocks: 2, home: "forja" });
  const starts = (tickets: TicketItem[], project?: string) => foremanBrief({ ...VILLAGE, tickets }, project).start?.ticket;

  test("is the ready one that unblocks the most", () => {
    expect(starts([one, two])).toBe("web/02");
  });

  test("is one an agent can do alone", () => {
    expect(starts([ticket("v8/09", { unblocks: 5, afk: false }), ticket("LIN-9", { unblocks: 5, afk: undefined }), one])).toBe("v8/01");
  });

  test("is not one that waits for another", () => {
    expect(starts([ticket("v8/09", { unblocks: 5, state: "blocked" }), one])).toBe("v8/01");
  });

  test("is none when none is ready", () => {
    expect(starts([ticket("v8/09", { state: "blocked" })])).toBeUndefined();
    expect(starts([])).toBeUndefined();
  });

  test("of a project is one of that project's", () => {
    expect(starts([one, two], "aldea")).toBe("v8/01");
    expect(starts([one, two], "diseño")).toBeUndefined();
    const heard = foremanHears("¿Cómo viene aldea?", undefined, { ...VILLAGE, tickets: [one, two] });
    expect(heard).toMatchObject({ does: "brief", project: "aldea", start: { ticket: "v8/01" } });
  });
});

describe("taking his recommendation", () => {
  const advised = ticket("web/02", { home: "forja" });
  const answer = (said: string, village: Partial<Village> = { advised }, channel?: string) => foremanHears(said, channel, { ...VILLAGE, ...village });

  test.each([
    "dale",
    "Dale!",
    "Sí, dale",
    "dale, arrancá",
    "Dale con eso",
    "Arrancalo",
    "Arrancá ese ticket",
    "Arrancá lo que recomendás",
    "Che, arrancá lo que me recomendaste",
    "Hacé lo que recomendás",
    "Arrancá el que recomendás",
    "Arrancá el ticket que recomendás",
    "Arrancá lo que recomendás en forja",
    "Go ahead",
    "Yes, start it",
    "Start what you recommend",
    "Start the ticket you recommended",
    "Do what you recommend",
  ])("%s", (said) => expect(answer(said)).toEqual({ does: "start", ticket: advised }));

  test("starts the one he named last, whatever channel is open", () => {
    expect(answer("dale", { advised }, "aldea")).toEqual({ does: "start", ticket: advised });
  });

  test("with nothing recommended he says so", () => {
    for (const said of ["dale", "Arrancá lo que recomendás", "Start it"]) expect(answer(said, {})).toEqual({ does: "unadvised" });
  });

  test("naming another project gets that project's recommendation, and starts nothing", () => {
    const other = ticket("v8/01");
    expect(answer("Arrancá lo que recomendás en aldea", { advised, tickets: [other, advised] })).toMatchObject({ does: "brief", project: "aldea", start: other });
  });

  test.each(["No arranques lo que recomendás", "¿Qué es lo que recomendás?", "Dale, seguí mañana", "No, dale", "dale una vuelta al menú"])("not %s", (said) => {
    expect(["start", "unadvised"]).not.toContain(answer(said).does);
  });

  test("while he waits for an idea, a bare dale is neither the idea nor an order", () => {
    expect(foremanIsTold("dale", "aldea", { ...VILLAGE, advised })).toEqual({ does: "tellIdea", project: "aldea" });
  });

  test("when the wait ends only one still ready starts", () => {
    const read = (items: TicketItem[], unavailable: Backlog["unavailable"] = []) => foremanStarts(advised, { items, unavailable });
    const fresh = { ...advised, title: "Renamed" };
    expect(read([fresh])).toEqual({ does: "start", ticket: fresh });
    expect(read([])).toEqual({ does: "unstarted", ticket: advised, why: "left" });
    expect(read([{ ...advised, state: "blocked" }])).toMatchObject({ does: "unstarted", why: "blocked" });
    expect(read([], [{ home: "forja", source: "artifacts", reason: "locked" }])).toEqual({ does: "unstarted", ticket: advised, why: "unread", detail: "locked" });
    expect(read([], [{ home: "forja", source: "linear", reason: "down" }])).toMatchObject({ why: "left" });
  });
});

describe("asking how things are", () => {
  test.each([
    "¿Qué me espera?",
    "Fijate cómo viene todo",
    "Check the status",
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
    expect(hears("¿Cómo viene horno?", "aldea")).toEqual({ does: "unclear", project: "aldea" });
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

  test.each(["Llevame", "Llevame a horno", "Take me to horno"])("%s, which names no channel to open", (said) => expect(hears(said, "forja")).toEqual({ does: "unclear", project: "forja" }));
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

describe("a message for an agent", () => {
  const TEAM: Village = {
    items: [
      session("lola", { why: "done" }),
      session("nati-1", { state: "working" }),
      session("nati-2", { why: "question" }),
      session("gina-1", { state: "working" }),
      session("gina-2", { state: "working" }),
      session("run", { state: "working" }),
      session("held", { why: "hold", asks: true }),
      session("asked", { why: "prompt", asks: true, permission }),
      session("options", { why: "prompt", asks: true, question }),
      session("old", { why: "prompt", permission, forgotten: true }),
      session("away", { runs: "outside" }),
      session("lost", { runs: "unknown", why: "prompt" }),
      session("mother", { state: "working", helpers: ["tito"] }),
      pull,
    ],
    homes: { lola: { project: "aldea" }, "nati-1": { project: "aldea" }, "nati-2": { project: "forja" }, "gina-1": { project: "forja" }, "gina-2": { project: "forja" } },
    projects: VILLAGE.projects,
    names: {
      lola: "Lola",
      "nati-1": "Nati",
      "nati-2": "Nati",
      "gina-1": "Gina · 3f2a",
      "gina-2": "Gina · 90bc",
      run: "aldea-v8/21",
      held: "Rosa",
      asked: "Darío",
      options: "Vera",
      old: "Irma",
      away: "Yuri",
      lost: "Rufo",
      mother: "Sven",
      tito: "Tito",
    },
  };
  const tells = (said: string, channel?: string) => foremanHears(said, channel, TEAM);
  const lola = { agent: "lola", name: "Lola", project: "aldea" };

  test.each([
    ["Decile a Lola que pare", "pare"],
    ["decile a lola: pará", "pará"],
    ["decíle a Lola, pará", "pará"],
    ["Decile a Lola que me resuma dónde está", "me resuma dónde está"],
    ["Che, decile a Lola que pare", "pare"],
    ["¿Podés decirle a Lola que pare?", "pare"],
    ["Dile a Lola que pare", "pare"],
    ["Avisale a Lola que ya mergeé", "ya mergeé"],
    ["avisale a Lola de la reunión", "de la reunión"],
    ["Preguntale a Lola cómo viene aldea", "cómo viene aldea"],
    ["Preguntale a Lola si terminó", "si terminó"],
    ["Contale a Lola que forja y diseño ya están", "forja y diseño ya están"],
    ["Preguntale a Lola qué falta", "qué falta"],
    ["Preguntale a Lola que falta", "que falta"],
    ["Pedile a Lola que apruebe el PR", "apruebe el PR"],
    ["Quiero que le digas a Lola que pare", "pare"],
    ["Pasale esto a Lola: seguí", "seguí"],
    ["Mandale un mensaje a Lola: seguí", "seguí"],
    ["Respondele a Lola que sí", "sí"],
    ["A Lola decile que pare", "pare"],
    ["Decile a Lola de aldea que pare", "pare"],
    ["Decile a Lola en aldea falla el test", "en aldea falla el test"],
    ["Tell Lola to stop", "stop"],
    ["tell Lola that I merged it", "I merged it"],
    ["Please tell Lola: stop", "stop"],
    ["Can you ask Lola to run the tests?", "run the tests"],
    ["Ask Lola if she is done", "if she is done"],
    ["Let Lola know that I merged it", "I merged it"],
    ["Let Lola know I merged it", "I merged it"],
    ["Send Lola a message: go on", "go on"],
    ["Send a message to Lola: go on", "go on"],
    ["Message Lola: go on", "go on"],
    ["Tell Lola in aldea to stop", "stop"],
  ])("%s", (said, text) => expect(tells(said, "forja")).toEqual({ does: "pass", ...lola, text }));

  test("keeps the text as he wrote it", () => {
    const text = "corré \"ñandú\" en `src`:\n\n  echo $HOME && echo 'año'\n  - y que siga";
    expect(tells(`Decile a Lola que ${text}`)).toMatchObject({ text });
    expect(tells(`Decile a Lola:\n  if x:\n    y()`)).toMatchObject({ text: "  if x:\n    y()" });
    expect(tells("Decile a Lola que `ls` falla")).toMatchObject({ text: "`ls` falla" });
    expect(tells("Decile a Lola ./run falla")).toMatchObject({ text: "./run falla" });
  });

  test("an agent on a ticket goes by its ticket, and one with a twin by its whole name", () => {
    expect(tells("Decile a aldea-v8/21 que pare")).toMatchObject({ does: "pass", agent: "run", text: "pare" });
    expect(tells("Decile a Gina · 90bc que pare")).toMatchObject({ does: "pass", agent: "gina-2", text: "pare" });
  });

  test("a name two agents share is asked about, unless he says the project", () => {
    expect(tells("Decile a Nati que pare", "forja")).toEqual({
      does: "which",
      name: "Nati",
      agents: [
        { agent: "nati-1", name: "Nati", project: "aldea" },
        { agent: "nati-2", name: "Nati", project: "forja" },
      ],
      text: "pare",
    });
    expect(tells("Decile a Gina que pare")).toMatchObject({ does: "which", agents: [{ agent: "gina-1" }, { agent: "gina-2" }] });
    expect(tells("Decile a Nati de forja que pare")).toMatchObject({ does: "pass", agent: "nati-2", text: "pare" });
  });

  test.each([
    ["Decile a Marta que pare", "Marta"],
    ["Preguntale a Marta: ¿terminaste?", "Marta"],
    ["Avisale a Lolita que pare", "Lolita"],
    ["Tell Marta to stop", "Marta"],
  ])("%s, whom nobody is called", (said, name) => expect(tells(said)).toEqual({ does: "nobody", name }));

  test("a name nobody has in the project he says", () => {
    expect(tells("Decile a Lola de forja que pare")).toEqual({ does: "nobody", name: "Lola", project: "forja" });
  });

  test("one stopped at a permission, a question with options or a hold gets nothing", () => {
    expect(tells("Decile a Rosa que pare")).toEqual({ does: "keeps", agent: "held", name: "Rosa", why: "asks" });
    expect(tells("Decile a Dario que pare")).toMatchObject({ does: "keeps", agent: "asked", why: "asks" });
    expect(tells("Tell Vera to stop")).toMatchObject({ does: "keeps", agent: "options", why: "asks" });
    expect(tells("Decile a Irma que pare")).toMatchObject({ does: "keeps", agent: "old", why: "asks" });
  });

  test("one out of reach gets nothing either", () => {
    expect(tells("Decile a Yuri que pare")).toMatchObject({ does: "keeps", agent: "away", why: "outside" });
    expect(tells("Decile a Rufo que pare")).toMatchObject({ does: "keeps", agent: "lost", why: "unknown" });
    expect(tells("Decile a Tito que pare")).toMatchObject({ does: "keeps", agent: "tito", why: "helper" });
  });

  test("is checked against what the agent is doing by then", () => {
    expect(foremanPasses(lola, "pare", TEAM)).toEqual({ does: "pass", ...lola, text: "pare" });
    expect(foremanPasses(lola, "pare", { ...TEAM, items: [session("lola", { why: "prompt", permission })] })).toEqual({ does: "keeps", ...lola, why: "asks" });
    expect(foremanPasses(lola, "pare", { ...TEAM, items: [] })).toEqual({ does: "keeps", ...lola, why: "gone" });
  });

  test("the example names someone who can get it, by a name only theirs, from the open channel first", () => {
    const only = (...ids: string[]) => ({ ...TEAM, items: TEAM.items.filter(({ id }) => ids.includes(id)) });
    expect(anyoneToTell(undefined, TEAM)).toBe("Lola");
    expect(anyoneToTell("forja", TEAM)).toBe("Gina · 3f2a");
    expect(anyoneToTell(undefined, only("run", "asked", "mother"))).toBe("Sven");
    expect(anyoneToTell(undefined, only("run", "asked"))).toBe("aldea-v8/21");
    expect(anyoneToTell(undefined, only("asked", "away", pull.id))).toBeUndefined();
  });

  test("with nothing to say, he asks what", () => {
    for (const said of ["Decile a Lola", "Decile a Lola que", "tell Lola:"]) expect(tells(said)).toEqual({ does: "what", ...lola });
  });

  test.each(["Decile que pare", "No le digas a Lola que pare", "Decile a Lola y a Nati que paren", "Tell Lola and Rosa to stop", "Tell me about Lola", "Tell the team to stop", "Lola", "A Lola le falta poco"])("%s, which he is not sure of", (said) =>
    expect(tells(said)).toEqual({ does: "unclear" }),
  );
});

const PROJECTS = ["aldea", "aldea-chat", "forja", "legal-liquidations", "diseño"];

describe("a piece of work", () => {
  test.each([
    "Arreglá los títulos cortados en forja",
    "arregla los titulos cortados de Forja",
    "En forja, arreglá los títulos",
    "Para forja: corregí el menú",
    "Che, ¿podés arreglar los títulos en forja?",
    "Quiero que arregles los títulos de forja",
    "Necesito que cambies el color en forja",
    "Hay que sacar el botón viejo de forja",
    "Hacé un botón para exportar en forja",
    "Haceme un informe de forja",
    "Fijate por qué falla el login en forja",
    "Revisá el PR 7 de forja",
    "Investigá por qué tarda forja",
    "Agregá un botón para aprobar permisos en forja",
    "Arreglá el estado de forja",
    "Arreglá el menú de la app nueva en forja",
    "Quiero arreglar el menú de forja",
    "Escribí un test para el login de forja",
    "Fix the status bar in forja",
    "Please add a button to forja",
    "Can you look into the login of forja?",
    "I need you to remove the old menu in forja",
    "Let's rename the menu in forja",
  ])("%s", (said) => expect(hears(said, "aldea")).toEqual({ does: "work", text: said, think: false, project: "forja" }));

  test("is for the open channel's project when he names none", () => {
    expect(hears("Arreglá los títulos cortados", "aldea")).toEqual({ does: "work", text: "Arreglá los títulos cortados", think: false, project: "aldea" });
  });

  test("keeps his words as he wrote them", () => {
    const said = 'Arreglá en forja el "ñandú":\n\n  echo $HOME && `ls`\n  - y que siga';
    expect(hears(said)).toMatchObject({ does: "work", text: said });
  });

  test("with no project he asks which, and with two he asks which of them", () => {
    expect(hears("Arreglá los títulos cortados")).toEqual({ does: "where", text: "Arreglá los títulos cortados", think: false, projects: PROJECTS });
    expect(hears("Pasá los títulos de forja a aldea", "diseño")).toMatchObject({ does: "unclear" });
    expect(hears("Copiá los títulos de forja a aldea", "diseño")).toMatchObject({ does: "where", think: false, projects: ["aldea", "forja"] });
  });

  test("offers an agent already there, by its own name, when a text can reach it", () => {
    const there = (...items: SessionItem[]): Village => ({
      ...VILLAGE,
      items,
      homes: Object.fromEntries(items.map(({ id }) => [id, { project: id === "away" ? "aldea" : "forja" }])),
      names: { run: "forja-v2/3", asks: "Vera", gina: "Gina", sven: "Sven", away: "Lola" },
    });
    const all = [session("run"), session("away"), session("asks", { why: "prompt", asks: true, permission }), session("gina", { state: "working" }), session("sven")];
    const near = (village: Village, said = "Arreglá los títulos en forja") => foremanHears(said, undefined, village);
    expect(near(there(...all))).toMatchObject({ does: "work", near: { agent: "gina", name: "Gina", project: "forja" } });
    expect(near(there(...all.slice(0, 3)))).not.toHaveProperty("near");
    expect(near(there(...all), "Quiero crear un tablero en forja")).not.toHaveProperty("near");
    expect(foremanWorks({ text: "Arreglá esto", think: false }, "forja", there(...all))).toMatchObject({ does: "work", near: { agent: "gina" } });
  });
});

describe("something big or new", () => {
  test.each([
    "Quiero crear un tablero de ventas en forja",
    "Me gustaría armar un tablero en forja",
    "Hacé un módulo de pagos desde cero en forja",
    "Creá algo nuevo en forja: turnos",
    "Se me ocurre algo grande para forja",
    "Tengo algo grande para forja",
    "Pensemos el menú de forja",
    "Algo grande para forja: turnos",
    "I want to build a sales board in forja",
    "Build a new app in forja",
    "Something big for forja: bookings",
    "Let's think through the menu of forja",
  ])("%s", (said) => expect(hears(said, "aldea")).toEqual({ does: "work", text: said, think: true, project: "forja" }));

  test("is for the open channel's project when he names none", () => {
    expect(hears("Quiero crear algo nuevo", "aldea")).toEqual({ does: "work", text: "Quiero crear algo nuevo", think: true, project: "aldea" });
  });

  test("with no project, something new belongs to none, and the rest he asks about", () => {
    expect(hears("Quiero crear algo nuevo: turnos para talleres mecánicos")).toEqual({ does: "work", text: "Quiero crear algo nuevo: turnos para talleres mecánicos", think: true });
    expect(hears("I want to build something new: bookings")).toMatchObject({ does: "work", think: true });
    expect(hears("Quiero crear un tablero de ventas")).toEqual({ does: "where", text: "Quiero crear un tablero de ventas", think: true, projects: PROJECTS });
  });
});

describe("an agent he asks for by that name", () => {
  test.each([
    ["Abrí un agente en forja que arregle los títulos", "arregle los títulos"],
    ["Abrí un agente en forja: arreglá los títulos", "arreglá los títulos"],
    ["Abrime otro agente para forja, para que arregle los títulos", "arregle los títulos"],
    ["Quiero que abras un agente que arregle los títulos en forja", "arregle los títulos en forja"],
    ["Open an agent in forja to fix the titles", "fix the titles"],
    ["Start a new agent on forja: fix the titles", "fix the titles"],
  ])("%s", (said, text) => expect(hears(said, "aldea")).toEqual({ does: "work", text, think: false, project: "forja" }));

  test("thinks it through first when he says so", () => {
    expect(hears("Abrí un hilo en forja para pensar los turnos")).toEqual({ does: "work", text: "pensar los turnos", think: true, project: "forja" });
  });

  test("with nothing to do, he asks what for", () => {
    expect(hears("Abrí un agente en aldea", "forja")).toEqual({ does: "whatFor", project: "aldea" });
    expect(hears("Open an agent in aldea:")).toEqual({ does: "whatFor", project: "aldea" });
    expect(hears("Abrí un agente")).toEqual({ does: "whatFor" });
  });

  test("in no channel he asks which project", () => {
    expect(hears("Abrí un agente que arregle los títulos")).toEqual({ does: "where", text: "arregle los títulos", think: false, projects: PROJECTS });
  });
});

describe("an idea", () => {
  test.each([
    ["Tengo una idea para forja: avisar por mail", "avisar por mail"],
    ["Tengo una idea para forja, avisar por mail", "avisar por mail"],
    ["Tengo una idea para el proyecto forja: avisar por mail", "avisar por mail"],
    ["Para forja, anotá que hay que avisar por mail", "hay que avisar por mail"],
    ["Mirá, se me ocurrió una idea para forja. Avisar por mail", "Avisar por mail"],
    ["Anotá para forja: avisar por mail", "avisar por mail"],
    ["¿Me anotás una idea para forja: avisar por mail?", "avisar por mail"],
    ["Tengo una idea para forja: ¿y si avisa por mail?", "¿y si avisa por mail?"],
    ["Tengo una idea para forja:\navisar por mail\n- a él\n- a mí", "avisar por mail\n- a él\n- a mí"],
    ["Tengo una idea para forja: `rm -rf $HOME` y \"comillas\"", "`rm -rf $HOME` y \"comillas\""],
    ["I have an idea for forja: tell him by mail", "tell him by mail"],
    ["Write down for forja that he wants mail", "he wants mail"],
  ])("%s", (said, text) => {
    expect(hears(said)).toEqual({ does: "idea", text, project: "forja" });
    expect(hears(said, "aldea")).toEqual({ does: "idea", text, project: "forja" });
  });

  test.each([
    ["idea: avisar por mail", "avisar por mail"],
    ["Una idea: avisar por mail", "avisar por mail"],
    ["Tengo una idea: una app nueva", "una app nueva"],
    ["Anotá que falta el menú", "falta el menú"],
  ])("with no project is of the channel he says it in: %s", (said, text) => {
    expect(hears(said, "aldea")).toEqual({ does: "idea", text, project: "aldea" });
    expect(hears(said)).toMatchObject({ does: "where", text, idea: true, projects: expect.arrayContaining(["aldea", "forja", "diseño"]) });
  });

  test("a project named inside it counts and stays in its words", () => {
    expect(hears("Tengo una idea: que forja avise por mail", "aldea")).toEqual({ does: "idea", text: "que forja avise por mail", project: "forja" });
  });

  test("with several projects inside he asks between them", () => {
    expect(hears("Tengo una idea: que forja y aldea avisen por mail")).toEqual({ does: "where", text: "que forja y aldea avisen por mail", think: false, projects: ["aldea", "forja"], idea: true });
  });

  test.each(["Tengo una idea", "Mirá, tengo una idea", "Tengo otra idea.", "I have an idea"])("alone he asks for it: %s", (said) => {
    expect(hears(said)).toEqual({ does: "tellIdea" });
    expect(hears(said, "aldea")).toEqual({ does: "tellIdea", project: "aldea" });
  });

  test("alone, with its project, he keeps the project", () => {
    expect(hears("Anotá una idea para aldea")).toEqual({ does: "tellIdea", project: "aldea" });
    expect(hears("Tengo una idea para forja", "aldea")).toEqual({ does: "tellIdea", project: "forja" });
  });

  test("something big that occurred to him is still work", () => {
    expect(hears("Se me ocurrió algo grande para aldea: un modo sin conexión")).toMatchObject({ does: "work", think: true, project: "aldea" });
  });

  describe("once he asked for it", () => {
    const told = (said: string, project?: string) => foremanIsTold(said, project, VILLAGE);

    test.each(["¿Qué me espera?", "arreglá el menú", "que `$HOME` diga \"casa\""])("it is what he says next, whatever it says: %s", (said) => {
      expect(told(said, "aldea")).toEqual({ does: "idea", text: said, project: "aldea" });
      expect(told(said)).toMatchObject({ does: "where", text: said, idea: true });
    });

    test("it loses its opener, and its project wins over the one he had said", () => {
      expect(told("Tengo una idea para forja: avisar por mail", "aldea")).toEqual({ does: "idea", text: "avisar por mail", project: "forja" });
      expect(told("idea: avisar por mail", "aldea")).toEqual({ does: "idea", text: "avisar por mail", project: "aldea" });
    });

    test("he asks again when it still says nothing", () => {
      expect(told("Tengo una idea", "aldea")).toEqual({ does: "tellIdea", project: "aldea" });
    });
  });
});

describe("anything else is not clear", () => {
  test.each([
    "¿Hay una idea en aldea?",
    "No apruebes nada",
    "No arregles los títulos",
    "Los turnos de aldea",
    "Hace cuánto que está aldea",
    "Hace dos días que falla aldea",
    "¿Cambió algo en aldea?",
    "¿Cambia algo si saco el menú?",
    "Arreglá",
    "Pasale el linter a aldea",
    "How do I reject a permission?",
    "Any update on the menu?",
    "¿Cómo está hecho el login de aldea?",
    "aldea",
    "?",
  ])("%s", (said) => expect(hears(said, "aldea")).toEqual({ does: "unclear", project: "aldea" }));

  test("and in no channel it has no project", () => {
    expect(hears("mmm")).toEqual({ does: "unclear" });
  });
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

  test("not an agent he stopped, nor one whose command he has to see in its terminal, until he writes again", () => {
    for (const state of ["stopped", "typed"] as const) {
      const still = told("waiting", { at: 1, state });
      expect(reads([session("nati")], [still], [still], [told("working", { at: 2, state: "taken" })], [told("waiting", { at: 2, state: "taken" })])).toEqual([[], [], [], [], back]);
    }
  });

  test("an agent he stopped is not asking its first question", () => {
    expect(asksFirst(session("nati", { why: "done" }))).toBe(true);
    expect(asksFirst(session("nati", { why: "done", sent: { at: 1, state: "stopped" } }))).toBe(false);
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

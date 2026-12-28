import { textAfter, wordsOf } from "./said";

export interface Work {
  text: string;
  /** An agent that thinks it through with him before it builds anything. */
  think: boolean;
}

const LEAD = String.raw`(?:(?:y|a ver|che|hola|buenas|bueno|dale|ok|listo|si|capataz|por favor|podes|podrias|puedes|me|nos|quiero que|quiero|necesito que|necesito|hay que|habria que|vamos a|ahora|tambien|en|para|el proyecto|proyecto|el canal|canal|and|so|hi|hey|hello|yes|foreman|please|can you|could you|would you|i need you to|i want you to|i want to|we need to|lets|now|also|in|for|on|the project|project) )*`;
const starts = (core: string) => new RegExp(`^${LEAD}(?:${core})(?= |$)`);

const ON = "(?:me|nos|le|les|lo|la|los|las)*";
const AR = `(?:a|as|ar|e|es|en|emos)${ON}`;
const ER = `(?:e|es|er|a|as|an|amos)${ON}`;
const IR = `(?:i|is|ir|a|as|an|amos)${ON}`;
const MAKE = [
  `(?:cre|arm|disen|mont|prepar)${AR}`,
  `(?:hac|hag)${ER}`,
  "construi(?:me|r|rme|s)?|construy(?:a|as|e|eme)",
  "make|create|build|design|develop|set up|write|start",
].join("|");
const FIX = [
  `(?:arregl|cambi|agreg|agregu|sac|saqu|revis|investig|averigu|prob|prueb|borr|actualiz|implement|mejor|quit|limpi|renombr|copi|refactoriz|document|analiz|termin|complet|ajust|simplific|simplifiqu|optimiz|verific|verifiqu|busc|busqu|explic|expliqu|instal|integr|public|publiqu|reemplaz|ordena?|traduzc|reescrib|baj|separ|junt|elimin|migr|us|cerr|cierr)${AR}`,
  `(?:mov|pon|pong|resolv|resuelv|corr|le)${ER}`,
  `(?:correg|corrig|corrij|escrib|anad|sub|traduc|reescrib|defin)${IR}`,
  "(?:mira|mirar|mires|fijate)(?! (?:tengo|se me|una idea|yo|vos))",
  "fix|add|remove|change|delete|rename|move|clean|refactor|improve|replace|implement|review|test|check|find|investigate|debug|run|install|translate|document|simplify|explain|correct|use|migrate|close",
  "update(?! (?:on|about))|(?:look|see)(?= (?:at|into|for|why|if|how))",
].join("|");
const NEW = "algo nuevo|(?:proyecto|app|aplicacion|herramienta) nuev[oa]|nuev[oa] (?:proyecto|app|aplicacion|herramienta)|something new|new (?:project|app|tool)";
const SCRATCH = "desde cero|from scratch";
const LARGE = "algo (?:bien |muy |mas )?grande|something (?:really |quite )?big";
const SMALL = "(?:un|una|unos|unas|a|an|some) (?:cambio|cambios|arreglo|arreglos|ajuste|ajustes|prueba|fix|fixes|change|changes|test)";
const WANTS = "(?:quiero|quisiera|me gustaria|vamos a|i want to|i wanna|id like to|i would like to)";

const ANEW = new RegExp(`(?:^| )(?:${NEW}|${SCRATCH})(?= |$)`);
const BIG = [
  new RegExp(String.raw`(?:^| )${WANTS} (?:${MAKE}) (?!(?:${SMALL})(?: |$))\S`),
  new RegExp(String.raw`${starts(MAKE).source} (?:.* )?(?:${NEW}|${SCRATCH}|${LARGE})(?= |$)`),
  starts(`(?:(?:se me ocurre|se me ocurrio|tengo|hay|i have|ive got) )?(?:una? |an? )?(?:${NEW}|${LARGE})`),
  starts(String.raw`(?:pensemos|pensar|pensa|pensalo|pensarlo|ayudame a pensar|(?:help me )?think|think it)(?= \S)`),
];
const DO = new RegExp(String.raw`${starts(`${MAKE}|${FIX}`).source} \S`);
const SINCE = /(?:^| )hace (?:cuanto|mucho|poco|rato|tiempo|(?:\S+ )?(?:minutos?|horas?|dias?|semanas?|mes|meses|anos?))(?= |$)/;
const ADVISED = /(?:^| )(?:lo que|la que|el que|what|the one) (?:(?:me|you|vos) )*recom/;
const ASKED_TO = /^(?:\S+ )*?(?:podes|podrias|puedes|me|can you|could you|would you|will you)(?= )/;

/** "¿Cambia algo si…?" starts like an order and asks. */
const onlyAsks = (said: string, words: string) => /^[^.!\n]*\?/.test(said) && !ASKED_TO.test(words);

const OPEN = "abri|abrir|abrime|abras|abris|abre|abreme|arranca|arrancame|arranques|lanza|pone|open|start|launch|spin up|begin";
const AGENT = "(?:(?:un|una|otro|otra|nuevo|nueva|an|a|another|new|the) )*(?:agente|hilo|sesion|agent|thread|session)(?: (?:nuevo|nueva|mas))?";

/** `rest` is what he said, folded, without the projects' names. */
export function workIn(said: string, rest: string, projects: readonly string[]): (Work & { anew: boolean }) | "nothing" | undefined {
  const words = wordsOf(said);
  const isBig = (of: string) => BIG.some((one) => one.test(of));
  const names = projects
    .map(wordsOf)
    .filter((name) => name !== "")
    .toSorted((a, b) => b.length - a.length)
    .join("|");
  const inPlace = names === "" ? "" : `(?: (?:en|para|de|in|for|on)(?: (?:el proyecto|the project))? (?:${names}))?`;
  const opened = new RegExp(`^${LEAD}(?:${OPEN}) ${AGENT}${inPlace}(?: (?:y|and))?(?: (?:para que|para|que|to|that|which))?(?= |$)`).exec(words);
  if (opened) {
    const text = textAfter(said, opened[0].split(" ").length);
    const asked = wordsOf(text);
    return asked === "" ? "nothing" : { text, think: isBig(asked), anew: ANEW.test(asked) };
  }
  if (ADVISED.test(rest) || SINCE.test(rest) || onlyAsks(said, words)) return undefined;
  if (isBig(rest)) return { text: said, think: true, anew: ANEW.test(rest) };
  return DO.test(rest) ? { text: said, think: false, anew: false } : undefined;
}

import { useEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { BRAND, loadLang, saveLang, t, type Key, type Lang } from "../i18n";
import { loadMuted, saveMuted } from "../model/alerts";
import { badgesOf, labelOf, nameOf, pullCount, waitingByProject } from "../model/plates";
import { contextBarOf, countStates, stateOf } from "../model/states";
import { nameFor } from "../model/names";
import { projectRows, type Channel } from "../model/channels";
import { homeOfTicket } from "../model/backlog";
import { ownerOf, type SessionItem, type ThreadItem } from "../model/queue";
import type { Apprentice } from "../model/village";
import { useAlerts } from "./alerts/useAlerts";
import { ActivityFeed, ActivityHistory } from "./chrome/ActivityLog";
import logo from "./logo.svg";
import { KeyHints } from "./chrome/KeyHints";
import { ScrubBar } from "./chrome/ScrubBar";
import { ShortcutSheet } from "./chrome/ShortcutSheet";
import { actionOf, withKey } from "./chrome/shortcuts";
import "./chrome/overlay.css";
import { useJournal } from "./chrome/useJournal";
import { colorOf } from "./skin/buildings";
import { typing, VillageCanvas } from "./skin/canvas";
import { ForgePanel } from "./workshop/ForgePanel";
import { WorkshopPanel } from "./workshop/WorkshopPanel";
import { trainTarget } from "./workshop/train";
import { useTrain } from "./workshop/useTrain";
import { Channels } from "./channels/Channels";
import type { CardWays } from "./foreman/ForemanLine";
import { ForemanTalk } from "./foreman/ForemanTalk";
import { useForeman } from "./foreman/useForeman";
import { Conversation } from "./queue/Conversation";
import type { Absent } from "./queue/Awaited";
import type { Who } from "./queue/OpenThread";
import { Numbers } from "./queue/Numbers";
import { RailTabs } from "./queue/RailTabs";
import { useQueue } from "./queue/useQueue";
import { useQueueKeys } from "./queue/useQueueKeys";
import { useReply } from "./queue/useReply";
import { hourOf, type Phase } from "./skin/daylight";
import { parseIdle, withIdle } from "./skin/devidle";
import { parseWeather } from "./skin/weather";
import { devHourReducer, parseTime, skyView } from "./skin/devhour";
import { AgentHead } from "./rail/AgentHead";
import { Rail } from "./rail/Rail";
import { railViews } from "./rail/views";
import { stripOf } from "./rail/strip";
import { useRailWidth } from "./rail/useRailWidth";
import { QUEUE_DEFAULT, QUEUE_STORAGE_KEY } from "./rail/width";
import { AgentCard } from "./terminal/AgentCard";
import { TerminalPanel } from "./terminal/TerminalPanel";
import { useTerminalPanel } from "./terminal/useTerminalPanel";
import { usePlates } from "./usePlates";
import { useSelection } from "./useSelection";
import { escapeStep } from "./escape";
import { cycleTarget, type Counter } from "./cycle";
import { useVillage } from "./useVillage";

/** Stalled is a matter of silence, which no board frame announces, so the bar re-reads the clock. */
const CLOCK_MS = 30_000;

const ORB: Record<Phase, string> = { dawn: "rise", day: "sun", golden: "gold", dusk: "dusk", night: "moon" };

const PHASE_KEY: Record<Phase, Key> = {
  dawn: "phaseDawn",
  day: "phaseDay",
  golden: "phaseGolden",
  dusk: "phaseDusk",
  night: "phaseNight",
};

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

type Starting = SessionItem & Required<Pick<SessionItem, "starting">>;
const isStarting = (item: ThreadItem): item is Starting => item.kind === "session" && item.starting !== undefined;

export function App() {
  const [lang, setLang] = useState<Lang>(() => loadLang(storage()));
  const state = useVillage();
  const terminal = useTerminalPanel();
  const panelRail = useRailWidth();
  const queueRail = useRailWidth(QUEUE_STORAGE_KEY, QUEUE_DEFAULT);
  const { selection, forgeOpen, fromForge, ...choice } = useSelection(terminal.cancel);
  const [now, setNow] = useState(() => Date.now());
  const [focus, setFocus] = useState<{ id: string; seq: number } | { project: string; seq: number } | undefined>();
  const [roofsOff, setRoofsOff] = useState(false);
  const [devHour, dev] = useReducer(devHourReducer, undefined, () => parseTime(window.location.search));
  const [weather] = useState(() => parseWeather(window.location.search));
  const [devIdle] = useState(() => parseIdle(window.location.search));
  const [scrubOpen, setScrubOpen] = useState(false);
  const [muted, setMuted] = useState(() => loadMuted(storage()));
  const [overlay, setOverlay] = useState<"sheet" | "history" | undefined>();

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const choose = (next: Lang) => {
    setLang(next);
    saveLang(storage(), next);
  };

  const village = state.status === "up" ? state.village : undefined;
  const overgrown = useMemo(() => (village === undefined ? undefined : withIdle(village, devIdle, Date.now())), [village, devIdle]);
  const plates = usePlates(state.status === "up");
  const queue = useQueue(village, plates !== undefined);
  const reply = useReply(queue);
  const select: typeof choice.select = (next, via) => {
    queue.close();
    choice.select(next, via);
  };
  const sky = skyView(devHour, new Date(now));
  const { phase } = sky;
  const counts = village ? countStates(village, new Date(now)) : undefined;
  const log = useJournal(village, now);
  const turned = queue.became[terminal.open?.apprenticeId ?? ""];
  const terminalOf = turned && "session" in turned ? turned.session : terminal.open?.apprenticeId;
  useAlerts(village, plates, terminalOf, muted);

  const toggleMuted = () => {
    setMuted(!muted);
    saveMuted(storage(), !muted);
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  const agentOf = (id: string | undefined) => (id === undefined ? undefined : village?.apprentices.find((a) => a.id === id));
  const pathOf = (project: Channel) => village?.workshops.find(({ name }) => name === project)?.project;
  const workshopOf = (item: ThreadItem) => {
    if (item.kind === "ticket") return pathOf(item.home);
    if (item.kind === "idea") return pathOf(item.project);
    if (item.kind !== "session") return item.project;
    const agent = agentOf(item.id);
    return agent?.place === "workshop" ? agent.project : undefined;
  };
  const showConversation = (id?: string) => {
    terminal.close();
    choice.select(undefined);
    const agent = agentOf(id);
    queue.show(id, agent && ownerOf(agent, new Map(village!.apprentices.map((a) => [a.id, a]))).id);
  };
  const openConversation = (apprentice: Apprentice) => showConversation(apprentice.id);
  const toggleFull = () => {
    if (queue.full) return queue.closeFull();
    terminal.close();
    choice.select(undefined);
    queue.openFull();
  };
  const showTerminal = (apprentice: Apprentice) => {
    if (!village) return;
    queue.show(apprentice.id);
    void terminal.select(apprentice, labelOf(apprentice, village), village.apprentices);
  };
  const showStarting = ({ id, starting, project }: Starting) => {
    queue.show(id);
    terminal.show({ window: starting, title: t(lang, "newAgent"), project, apprenticeId: id });
  };
  const nextInQueue = () => {
    queue.next();
    showConversation();
  };
  useQueueKeys(village !== undefined, queue.open, {
    next: nextInQueue,
    previous: () => {
      queue.previous();
      showConversation();
    },
    reply: () => {
      // The box has to be on the page before it can take the focus.
      if (terminal.open) flushSync(() => showConversation(terminalOf));
      (reply.box.current ?? foreman.box.current)?.focus();
    },
    toggleFull,
  });
  const frontId = queue.open && village !== undefined && terminal.open === undefined ? (queue.absent ?? queue.front?.id) : undefined;
  const goTo = (target: { id: string } | { project: string }) => setFocus((last) => ({ ...target, seq: (last?.seq ?? 0) + 1 }));
  const goToFront = () => {
    const project = queue.front && workshopOf(queue.front);
    if (project !== undefined) goTo({ project });
    else if (frontId !== undefined && agentOf(frontId) !== undefined) goTo({ id: frontId });
  };
  useEffect(() => {
    if (frontId !== undefined) goToFront();
  }, [frontId]);
  const openChannel = (channel: Channel) => {
    terminal.close();
    choice.select(undefined);
    queue.openChannel(channel);
    const project = pathOf(channel);
    if (project !== undefined) goTo({ project });
  };
  const seeInVillage = () => {
    queue.closeFull();
    goToFront();
  };
  const jump = useRef((_counter: Counter) => {});
  jump.current = (counter) => {
    if (!village) return;
    const clock = Date.now();
    setNow(clock);
    const agents = counter === "waiting" || counter === "working";
    const target = cycleTarget(counter, village, plates, new Date(clock), agents ? (terminalOf ?? queue.picked ?? frontId) : selection?.project);
    if (target?.kind === "agent") openConversation(target.apprentice);
    if (target?.kind === "workshop") {
      terminal.close();
      select(target.selection);
      goTo({ project: target.selection.project! });
    }
  };
  const escape = useRef(() => {});
  escape.current = () => {
    const step = escapeStep({ overlay: overlay !== undefined, full: fullShown, thread: terminal.open !== undefined || queue.front !== undefined || queue.absent !== undefined, queue: queue.open && village !== undefined, terminal: terminal.open !== undefined, panel: selection !== undefined || forgeOpen, back: fromForge && selection !== undefined });
    if (step === "overlay") setOverlay(undefined);
    if (step === "full") queue.closeFull();
    if (step === "thread") {
      terminal.close();
      queue.closeThread();
    }
    if (step === "queue") closeRail();
    if (step === "terminal") terminal.close();
    if (step === "back") openForge();
    if (step === "panel") closeRail();
  };
  const step = useRef(() => {});
  step.current = () => dev({ kind: "step", real: hourOf(new Date()) });
  const training = useTrain(selection?.project, terminal.begin);
  const trainKey = useRef((_event: KeyboardEvent) => {});
  trainKey.current = (event) => {
    const project = trainTarget({ key: event.key, repeat: event.repeat, typing: typing(event.target), selection, workshops: village?.workshops ?? [] });
    if (project !== undefined) training.train(project);
  };
  const openQueue = useRef(nextInQueue);
  openQueue.current = nextInQueue;
  const openFull = useRef(toggleFull);
  openFull.current = toggleFull;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return;
      trainKey.current(event);
      const action = actionOf(event.key);
      if (action === "hour") step.current();
      if (action === "timeBar") setScrubOpen((open) => !open);
      if (action === "next") openQueue.current();
      if (action === "fullView") openFull.current();
      if (action === "roofs") setRoofsOff((off) => !off);
      if (action === "sheet") setOverlay((open) => (open === "sheet" ? undefined : "sheet"));
      if (action === "close") escape.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const selected = selection && village ? village.workshops.find((w) => w.project === selection.project) : undefined;
  const panelTitle =
    selection?.project === undefined ? t(lang, "outskirtsPanel") : (selected?.name ?? selection.project);

  const working = counts?.working ?? 0;
  const ready = pullCount(plates, "ready");
  const failing = pullCount(plates, "failing");
  const { panelOpen, forgeShown, conversationShown, railOpen } = railViews({ village, selection, forgeOpen, terminalOpen: terminal.open !== undefined, queueOpen: queue.open });
  const fullShown = queue.full && conversationShown;
  const rail = conversationShown || terminalOf !== undefined ? queueRail : panelRail;
  const stations = village?.workshops.filter((w) => w.inForge) ?? [];
  const closeRail = () => {
    terminal.close();
    select(undefined);
  };
  function openForge() {
    terminal.close();
    queue.close();
    choice.openForge();
  }
  const waitingAt = village ? waitingByProject(village, new Date(now)) : new Map<string, number>();
  const openAgent = agentOf(terminalOf);
  const openThread = openAgent?.id ?? queue.items.filter(isStarting).find(({ id }) => id === terminalOf)?.id;
  const frontStarting = queue.front && isStarting(queue.front) ? queue.front : undefined;
  const frontAgent = conversationShown ? agentOf(queue.absent ?? queue.front?.id) : undefined;
  const railWorkshop = village?.workshops.find((w) => w.project === (openAgent === undefined ? terminal.open?.project : openAgent.place === "workshop" ? openAgent.project : undefined));
  const colorNamed = (name: string) => {
    const workshop = village?.workshops.find((w) => w.name === name);
    return workshop && colorOf(workshop);
  };
  const whoOf = (item: ThreadItem): Who => {
    const agent = agentOf(item.id);
    const name =
      item.kind === "pull" ? `#${item.pull.number} ${item.pull.title}` : item.kind === "run" ? `${item.ticket} ${item.title}` : item.kind === "idea" ? t(lang, "idea") : item.kind === "ticket" ? item.title : item.starting ? t(lang, "newAgent") : agent ? nameOf(agent, village?.apprentices ?? []) : nameFor(item.id);
    const { project, deduced } = queue.homes[item.id] ?? {};
    return { name, workshop: project ?? t(lang, "noProject"), project, color: project && colorNamed(project), ...(deduced && { deduced }) };
  };
  const whoWaited = (agent: Apprentice): Who => {
    const workshop = agent.place === "workshop" ? village?.workshops.find((w) => w.project === agent.project) : undefined;
    return { name: nameOf(agent, village?.apprentices ?? []), workshop: workshop?.name ?? t(lang, "noProject"), color: workshop && colorOf(workshop) };
  };
  const awaited = agentOf(queue.absent);
  // Whoever is gone took with it everything that named it.
  const lastShown = useRef<Absent & { id: string }>(undefined);
  if (awaited) lastShown.current = { id: awaited.id, who: whoWaited(awaited), why: "ended" };
  else if (queue.front && (queue.front.kind !== "session" || queue.front.starting || agentOf(queue.front.id)))
    lastShown.current = { id: queue.front.id, who: whoOf(queue.front), why: queue.front.kind === "session" ? "ended" : queue.front.kind === "ticket" ? "ticketLeft" : "left" };
  const absentOf = (id: string): Absent => {
    if (awaited) return { who: whoWaited(awaited), why: "loading" };
    if (lastShown.current?.id === id) return lastShown.current;
    const home = homeOfTicket(id);
    if (home !== undefined) return { who: { name: id.slice(`ticket:${home}/`.length), workshop: home, color: colorNamed(home) }, why: queue.ticketLeft ? "ticketLeft" : "loading" };
    return { who: { name: nameFor(id), workshop: t(lang, "noProject") }, why: "ended" };
  };
  const absent = queue.absent === undefined ? undefined : absentOf(queue.absent);
  const nameOfId = (id: string) => queue.items.some((item) => item.id === id && isStarting(item)) ? t(lang, "newAgent") : nameOf(agentOf(id) ?? ({ id } as Apprentice), village?.apprentices ?? []);
  const tribe = village && railWorkshop ? village.apprentices.filter((a) => a.place === "workshop" && a.project === railWorkshop.project) : [];
  const foreman = useForeman({
    ...queue,
    seen: fullShown ? queue.channel === undefined : conversationShown && queue.front === undefined && queue.absent === undefined,
    nameOf: nameOfId,
    pass: reply.pass,
    onGo: openChannel,
  });
  const example = projectRows(queue.items, queue.homes, queue.projects)[0]?.project;
  const cards: CardWays = { items: queue.threads, whoOf, colorOf: colorNamed, lang, onShow: showConversation, onSeeIdea: queue.openFull, onCreate: terminal.begin };
  const numbers = queue.ready && (
    <Numbers
      queue={queue.queue}
      forgotten={queue.forgotten}
      current={queue.front?.id}
      whoOf={whoOf}
      lang={lang}
      onOpen={showConversation}
      onForgotten={showConversation}
    />
  );

  return (
    <div className="app">
      <header className="top">
        <span className="brand">
          <img className="logo" src={logo} alt="" />
          <span className="brand-name">{BRAND}</span>
        </span>
        {village && (
          <div className="chips">
            <button className="chip" disabled={working === 0} title={t(lang, "tipNextWorking")} onClick={() => jump.current("working")}>
              <span aria-hidden="true">🔨</span>
              <b>{working}</b>
              {t(lang, "working")}
            </button>
            <button className="chip" disabled={ready === 0} title={t(lang, "tipNextReady")} onClick={() => jump.current("ready")}>
              <span aria-hidden="true">⇄</span>
              <b>{ready}</b>
              {t(lang, "readyPrs")}
            </button>
            {failing > 0 && (
              <button className="chip chip-fail" title={t(lang, "tipNextFailing")} onClick={() => jump.current("failing")}>
                <span aria-hidden="true">✕</span>
                <b>{failing}</b>
                {t(lang, "failing")}
              </button>
            )}
          </div>
        )}
        <span className="spacer" />
        <span className="chip clock" data-phase={phase} data-dev={sky.dev} title={`${t(lang, PHASE_KEY[phase])} · ${withKey(t(lang, "keyHour"), "hour")} · ${withKey(t(lang, "keyTimeBar"), "timeBar")}`}>
          <span className={`orb orb-${ORB[phase]}`} aria-hidden="true" />
          {sky.dev && <span className="dev-tag">{t(lang, "devTag")}</span>}
          <b>{sky.time}</b>
        </span>
        {village && (
          <button className="tool-button" title={t(lang, "outskirtsPanel")} onClick={() => select({})}>
            <span aria-hidden="true">⛺</span> <span className="tool-label">{t(lang, "outskirtsPanel")}</span>
          </button>
        )}
        <button className="tool-button" title={withKey(t(lang, roofsOff ? "roofsOn" : "roofsOff"), "roofs")} aria-pressed={roofsOff} onClick={() => setRoofsOff((off) => !off)}>
          <span aria-hidden="true">⌂</span> <span className="tool-label">{t(lang, roofsOff ? "roofsOn" : "roofsOff")}</span> <kbd>R</kbd>
        </button>
        <button className="tool-button" title={t(lang, muted ? "unmuteAlerts" : "muteAlerts")} aria-pressed={muted} onClick={toggleMuted}>
          <span aria-hidden="true">{muted ? "🔇" : "🔊"}</span> <span className="tool-label">{t(lang, muted ? "alertsMuted" : "alertsOn")}</span>
        </button>
        <button
          className="tool-button icon-button"
          title={t(lang, "activityTitle")}
          aria-label={t(lang, "activityTitle")}
          aria-pressed={overlay === "history"}
          onClick={() => setOverlay(overlay === "history" ? undefined : "history")}
        >
          <span aria-hidden="true">📜</span>
        </button>
        <button
          className="tool-button icon-button"
          title={withKey(t(lang, "shortcutsTitle"), "sheet")}
          aria-label={t(lang, "shortcutsTitle")}
          aria-pressed={overlay === "sheet"}
          onClick={() => setOverlay(overlay === "sheet" ? undefined : "sheet")}
        >
          ?
        </button>
        <div className="seg" role="group" aria-label={t(lang, "language")}>
          {(["en", "es"] as const).map((code) => (
            <button key={code} aria-pressed={lang === code} onClick={() => choose(code)}>
              {code.toUpperCase()}
            </button>
          ))}
        </div>
        {village && (
          <button className="primary" title={withKey(t(lang, "nextWaiting"), "next")} onClick={nextInQueue}>
            {t(lang, "nextWaiting")}
            <span className="count">{queue.waiting}</span>
            <kbd>N</kbd>
          </button>
        )}
      </header>
      <div className="stage" data-rail={railOpen} data-resizing={rail.dragging} style={{ "--rail-width": `${rail.width}px` } as CSSProperties}>
        <main className="world">
          <VillageCanvas
            village={overgrown}
            plates={plates}
            lang={lang}
            roofsOff={roofsOff}
            hour={devHour}
            weather={weather}
            selected={selected?.project}
            marked={conversationShown && queue.front ? workshopOf(queue.front) : undefined}
            selectedApprentice={terminalOf ?? frontAgent?.id}
            onSelect={openConversation}
            focus={focus}
            covered={fullShown}
            forgeOpen={forgeShown}
            onSelectWorkshop={(workshop, via) => select(workshop ? { project: workshop.project } : undefined, via)}
            onSelectOutskirts={() => select({})}
            onSelectForge={openForge}
          />
          {(sky.dev || scrubOpen) && (
            <ScrubBar hour={sky.hour} forced={sky.dev} lang={lang} onSet={(hour) => dev({ kind: "set", hour })} onLive={() => dev({ kind: "live" })} />
          )}
          {overlay === "history" ? <ActivityHistory log={log} lang={lang} onClose={() => setOverlay(undefined)} /> : <ActivityFeed log={log} lang={lang} />}
          <KeyHints lang={lang} storage={storage()} />
          {overlay === "sheet" && <ShortcutSheet lang={lang} onClose={() => setOverlay(undefined)} />}
          {state.status === "up" && state.sheetError && (
            <div className="sheet-error" role="alert">
              <b>{t(lang, "sheetProblem")}</b>
              <span>
                {state.sheetError.line !== undefined && `${t(lang, "sheetLine")} ${state.sheetError.line}: `}
                {state.sheetError.message}
              </span>
            </div>
          )}
          {state.status === "connecting" && (
            <div className="notice">
              <p>{t(lang, "connecting")}</p>
            </div>
          )}
          {state.status === "down" && (
            <div className="notice">
              <h2>{t(lang, "tenazaDownTitle")}</h2>
              <p>{t(lang, "tenazaDownHint")}</p>
            </div>
          )}
          {village && village.apprentices.length === 0 && (
            <div className="notice">
              <h2>{t(lang, "emptyTitle")}</h2>
              <p>{t(lang, "emptyHint")}</p>
            </div>
          )}
        </main>
        {fullShown && (
          <Channels
            {...queue}
            items={queue.threads}
            foreman={foreman}
            example={example}
            absent={absent}
            whoOf={whoOf}
            nameOf={nameOfId}
            colorOf={colorNamed}
            reply={reply}
            now={now}
            lang={lang}
            onChannel={openChannel}
            onShow={showConversation}
            onSeeIdea={queue.openFull}
            onCreate={terminal.begin}
            onNext={nextInQueue}
            onCloseThread={queue.closeThread}
            onVillage={seeInVillage}
            onBack={queue.closeFull}
          />
        )}
        {railOpen && !fullShown && (
          <Rail rail={rail} lang={lang}>
            {village && forgeShown && (
              <div className="rail-view" hidden={terminal.open !== undefined}>
                <ForgePanel
                  stations={stations}
                  marksOf={(station) => badgesOf(plates?.[station.project], waitingAt.get(station.project) ?? 0)}
                  agentsAt={(station) => village.apprentices.filter((a) => a.place === "workshop" && a.project === station.project).length}
                  lang={lang}
                  onSelect={(station) => select({ project: station.project }, "forge")}
                  onClose={closeRail}
                />
              </div>
            )}
            {village && panelOpen && selection && (
              <div className="rail-view" hidden={terminal.open !== undefined}>
                <WorkshopPanel
                  selection={selection}
                  title={panelTitle}
                  place={selection.project === undefined ? "camp" : selected?.inForge ? "station" : "workshop"}
                  tier={selection.project === undefined || selected?.inForge ? undefined : selected?.tier}
                  color={selected ? colorOf(selected) : undefined}
                  stateOf={(apprentice) => stateOf(apprentice, village, new Date(now))}
                  apprentices={village.apprentices.filter((a) => a.place === "workshop" && a.project === selection.project)}
                  lang={lang}
                  onSelectApprentice={openConversation}
                  onCreate={terminal.begin}
                  training={selection.project === undefined ? undefined : training}
                  onBack={fromForge ? openForge : undefined}
                  onClose={closeRail}
                />
              </div>
            )}
            {village && conversationShown && (
              <div className="rail-view">
                <RailTabs tab="foreman" waiting={queue.waiting} lang={lang} onTerminal={frontStarting ? () => showStarting(frontStarting) : frontAgent && (() => showTerminal(frontAgent))} onChannels={toggleFull} onClose={closeRail} />
                {numbers}
                <Conversation
                  foreman={<ForemanTalk foreman={foreman} example={example} now={now} {...cards} onSeeInChannel={queue.openFull} />}
                  fresh={foreman.fresh}
                  onForeman={queue.closeThread}
                  front={queue.front}
                  absent={absent}
                  followed={queue.followed}
                  whoOf={whoOf}
                  nameOf={nameOfId}
                  reply={reply}
                  ideas={foreman.ideas}
                  now={now}
                  lang={lang}
                  onCreate={terminal.begin}
                  onShow={showConversation}
                  channel={queue.front && queue.homes[queue.front.id]?.project}
                  onChannel={toggleFull}
                />
              </div>
            )}
            {terminal.open && (
              <div className="rail-view">
                {openThread !== undefined && (
                  <>
                    <RailTabs tab="terminal" waiting={queue.waiting} lang={lang} onForeman={() => showConversation(openThread)} onClose={closeRail} />
                    {numbers}
                  </>
                )}
                <AgentHead
                  title={railWorkshop?.name ?? (openAgent && village ? labelOf(openAgent, village) : terminal.open.title)}
                  color={railWorkshop ? colorOf(railWorkshop) : undefined}
                  agents={village ? stripOf(tribe, (a) => stateOf(a, village, new Date(now))) : []}
                  current={terminalOf}
                  lang={lang}
                  back={panelOpen ? { to: panelTitle, go: terminal.close } : undefined}
                  onSelect={showConversation}
                  onClose={openThread ? undefined : closeRail}
                />
                {"window" in terminal.open ? (
                  <TerminalPanel key={terminal.open.window.id} window={terminal.open.window} pane={terminal.open.pane} lang={lang} resizing={rail.dragging} />
                ) : village && (
                  <AgentCard
                    reason={terminal.open.reason}
                    title={terminal.open.title}
                    agent={openAgent}
                    among={village.apprentices}
                    state={openAgent && stateOf(openAgent, village, new Date(now))}
                    bar={openAgent && contextBarOf(openAgent, village)}
                    lang={lang}
                    now={new Date(now)}
                  />
                )}
              </div>
            )}
          </Rail>
        )}
      </div>
    </div>
  );
}

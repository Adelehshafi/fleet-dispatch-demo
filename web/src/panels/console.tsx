import { CircleStop, ExternalLink, Pause, Play } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { clock, counted, num } from "../../../core/text.ts";
import type { LogEntry } from "../../../core/types.ts";
import { SCENARIOS, type ScenarioId } from "../../../sim/scenarios.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { TONE } from "../look.ts";
import { SAMPLES } from "../samples.ts";
import { Tabs, toned } from "../ui.tsx";
import { T } from "../../../core/lang.ts";

const STEP_TONE = { info: "#9bacc9", good: TONE.route, warn: TONE.late, bad: TONE.urgent };

const TABS = [
  { id: "faults", label: T("Common fleet failures", "شبیه‌سازی خطاهای پرتکرار ناوگان") },
  { id: "log", label: T("Live WebSocket log", "جریان لاگ‌های تله‌متری وب‌سوکت") },
  { id: "code", label: T("Code before and after", "مقایسهٔ کد قبل و بعد") },
] as const;
export type ConsoleTab = (typeof TABS)[number]["id"];

export function ConsolePanel({ tab, onTab: setTab }: { tab: ConsoleTab; onTab: (tab: ConsoleTab) => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="no-bar flex-none overflow-x-auto px-3 pb-2"><Tabs items={[...TABS]} value={tab} onChange={setTab} label={T("Console sections", "بخش‌های کنسول")} prefix="console" /></div>
      <div id="console-panel" role="tabpanel" aria-labelledby={`console-tab-${tab}`} className="flex min-h-0 flex-1 flex-col">
        {tab === "faults" ? <Faults /> : tab === "log" ? <Log /> : <Code onTry={() => { setTab("faults"); }} />}
      </div>
    </div>
  );
}

export function useScenario() {
  const engine = useEngine();
  const desk = useDesk();
  return {
    start: (id: ScenarioId) => {
      engine.set({ paused: false, speed: Math.min(engine.speed, 20) });
      const run = engine.theatre.start(id);
      engine.publish();
      if (run.courier) {
        desk.pick({ courier: run.courier, order: null });
        const phone = engine.world.phones.get(run.courier)!;
        desk.fleet?.focus(phone.lng, phone.lat, 13.4);
        desk.fleet?.follow(run.courier);
      } else if (run.order) desk.show({ order: run.order, courier: null });
    },
    stop: () => {
      engine.theatre.stop();
      desk.pick({ courier: null, order: null });
      desk.fleet?.overview();
      engine.publish();
    },
  };
}

function Faults() {
  const engine = useEngine();
  const { start, stop } = useScenario();
  const { run } = engine.theatre;
  return (
    <div className="grid min-h-0 flex-1 gap-3 overflow-y-auto overscroll-contain px-3 pb-3 side:grid-cols-[minmax(13rem,2fr)_3fr] side:overflow-hidden max-wide:grid-cols-1 max-wide:overflow-y-auto">
      <ul className="space-y-1.5 wide:overflow-y-auto wide:pe-1">
        {SCENARIOS.map((scenario) => {
          const on = run?.id === scenario.id;
          return (
            <li key={scenario.id}>
              <button type="button" aria-pressed={on} className="w-full rounded-control border border-line/70 bg-raised/45 px-3 py-2 text-start hover:border-line hover:bg-raised aria-pressed:border-soft/70 aria-pressed:bg-raised" onClick={() => { start(scenario.id); }}>
                <span className="flex items-center gap-2 text-[0.8125rem] font-semibold leading-6"><Play size={13} aria-hidden className="flex-none text-muted" />{scenario.title}</span>
                <span className="block text-xs leading-5 text-muted">{scenario.about}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="wide:overflow-y-auto" aria-live="polite">
        {!run ? <p className="p-2 text-[0.8125rem] leading-7 text-muted">{T("Choose a failure. It happens on the map, and you can follow what the system does step by step. The numbers at the end of each scenario are measured during that run.", "یک خطا را انتخاب کنید. همان اتفاق روی نقشه می‌افتد و قدم‌به‌قدم می‌بینید سامانه چه می‌کند. عددهای آخر هر سناریو در همان اجرا اندازه گرفته می‌شوند.")}</p> : (
          <>
            <div className="flex items-center gap-2 pb-1">
              <p className="text-[0.8125rem] font-semibold">{run.done ? T("Finished", "تمام شد") : T("Running on the map", "در حال اجرا روی نقشه")}</p>
              {!run.done && <span className="relative size-2 rounded-full bg-route" style={toned(TONE.route)}><span className="pulse" /></span>}
              <button type="button" className="button button-bare ms-auto" onClick={stop}><CircleStop size={15} aria-hidden />{run.done ? T("Clear", "پاک کردن") : T("Stop", "توقف")}</button>
            </div>
            <ol>
              {run.steps.map((step, i) => (
                <li key={i} className="rise relative flex gap-3 pb-2 text-[0.8125rem] leading-6" style={toned(STEP_TONE[step.tone])}>
                  {i < run.steps.length - 1 && <span aria-hidden className="absolute start-[4px] top-4 h-full w-px bg-line" />}
                  <span className="dot mt-2" /><span className="flex-1">{step.text}{step.code && <bdi dir="ltr" className="ms-2 rounded-md bg-night px-1.5 font-mono text-xs" style={{ color: "var(--tone)" }}>{step.code}</bdi>}</span><span className="text-xs text-muted">{clock(step.at)}</span>
                </li>
              ))}
            </ol>
            {run.ours && (
              <dl className="rise mt-1 grid gap-2 text-[0.8125rem] leading-6 side:grid-cols-2 max-wide:grid-cols-1">
                <div className="rounded-control border border-line/70 px-3 py-2"><dt className="font-semibold text-muted">{T("With the usual approach", "با روش معمول")}</dt><dd className="text-soft">{run.usual}</dd></div>
                <div className="rounded-control border border-route/50 bg-route/5 px-3 py-2"><dt className="font-semibold text-route">{T("With this system", "در این سامانه")}</dt><dd>{run.ours}</dd></div>
              </dl>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const TOPICS = [{ id: "all", label: T("All", "همه") }, { id: "location", label: T("Location", "موقعیت") }, { id: "order", label: T("Order", "سفارش") }, { id: "dispatch", label: T("Dispatch", "دیسپچ") }, { id: "alert", label: T("Alert", "هشدار") }] as const;

function Log() {
  const engine = useEngine();
  const [topic, setTopic] = useState<(typeof TOPICS)[number]["id"]>("all");
  const [frozen, setFrozen] = useState<LogEntry[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const list = (frozen ?? engine.log).filter((entry) => topic === "all" || entry.topic === topic).slice(-60).reverse();
  return (
    <>
      <div className="flex flex-none flex-wrap items-center gap-2 px-3 pb-2">
        <div className="switch" role="group" aria-label={T("Message type", "نوع پیام")}>{TOPICS.map((item) => <button key={item.id} type="button" aria-pressed={topic === item.id} onClick={() => { setTopic(item.id); }}>{item.label}</button>)}</div>
        <button type="button" className="button button-quiet" onClick={() => { setFrozen(frozen ? null : [...engine.log]); }}>{frozen ? <><Play size={15} aria-hidden />{T("Resume", "ادامه")}</> : <><Pause size={15} aria-hidden />{T("Pause", "نگه داشتن")}</>}</button>
        <p className="ms-auto text-xs text-muted">{T(`${counted(engine.rate, "message")} per second`, `${num(engine.rate)} پیام در ثانیه`)}</p>
      </div>
      <ul dir="ltr" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 font-mono text-xs leading-6" aria-label={T("Live messages", "پیام‌های زنده")}>
        {list.map((entry) => (
          <li key={entry.id} className="border-b border-line/40">
            <button type="button" aria-expanded={open === entry.id} className="flex w-full gap-3 text-start hover:bg-raised/60" onClick={() => { if (!frozen) setFrozen([...engine.log]); setOpen(open === entry.id ? null : entry.id); }}>
              <span className="flex-none text-muted">{new Date(entry.at).toISOString().slice(11, 19)}</span>
              <span className="flex-none max-side:truncate" style={{ color: STEP_TONE[entry.level] === "#9bacc9" ? "#c3cfe4" : STEP_TONE[entry.level] }}>{entry.line}</span>
              <span className="truncate text-muted max-side:hidden">{JSON.stringify(entry.body)}</span>
            </button>
            {open === entry.id && <pre className="overflow-x-auto rounded-lg bg-night p-3 leading-5">{paint(JSON.stringify(entry.body, null, 2))}</pre>}
          </li>
        ))}
      </ul>
    </>
  );
}

const TOKENS = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(const|let|for|of|if|else|return|while|new|export|function|private|class|this|null|true|false|typeof|import|type|INSERT INTO|VALUES|SELECT|FROM|ORDER BY|LIMIT)\b|\b(\d[\d_.]*)\b/g;

/** Just enough colour to read a few lines. */
function paint(code: string): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of code.matchAll(TOKENS)) {
    parts.push(code.slice(last, match.index));
    const kind = match[1] ? "code-comment" : match[2] ? "code-text" : match[3] ? "code-word" : "code-number";
    parts.push(<span key={match.index} className={kind}>{match[0]}</span>);
    last = match.index + match[0].length;
  }
  parts.push(code.slice(last));
  return parts.map((part, i) => <Fragment key={i}>{part}</Fragment>);
}

function Code({ onTry }: { onTry: () => void }) {
  const engine = useEngine();
  const { start } = useScenario();
  const [id, setId] = useState(SAMPLES[0]!.id);
  const sample = SAMPLES.find((item) => item.id === id)!;
  const { usual, ours } = sample.measure(engine);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
      <div className="switch no-bar max-w-full overflow-x-auto" role="group" aria-label={T("Which code", "کدام کد")}>{SAMPLES.map((item) => <button key={item.id} type="button" aria-pressed={item.id === id} onClick={() => { setId(item.id); }}>{item.title}</button>)}</div>
      <p className="max-w-[75ch] py-2 text-[0.8125rem] leading-6 text-soft">{sample.problem}</p>
      <div className="grid gap-3 wide:grid-cols-2">
        {([[T("The usual code", "کد معمول"), sample.before, usual, "border-line/70", "core/legacy.ts"], [T("This system’s code", "کد این سامانه"), sample.after, ours, "border-route/50", sample.file]] as const).map(([title, code, text, border, file]) => (
          <figure key={title} className={`flex min-w-0 flex-col rounded-control border ${border}`}>
            <figcaption className="flex items-baseline justify-between gap-2 px-3 pt-2 text-[0.8125rem] font-semibold">{title}<bdi dir="ltr" className="font-mono text-xs font-normal text-muted">{file}</bdi></figcaption>
            <p className="px-3 pb-2 text-xs leading-6 text-soft">{text}</p>
            <pre dir="ltr" tabIndex={0} role="region" aria-label={title} className="max-h-64 flex-1 overflow-auto rounded-b-control bg-night p-3 font-mono text-xs leading-5 text-ink">{paint(code)}</pre>
          </figure>
        ))}
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs leading-6 text-muted">
        {sample.note && <span className="max-w-[80ch]">{sample.note}</span>}
        {sample.scenario && <button type="button" className="button button-quiet" onClick={() => { onTry(); start(sample.scenario!); }}><Play size={14} aria-hidden />{T("Run its scenario", "اجرای سناریوی آن")}</button>}
        <a href="https://github.com/Adelehshafi/fleet-dispatch-demo" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-ink">{T("All the code on GitHub", "همهٔ کد در گیت‌هاب")}<ExternalLink size={12} aria-hidden /></a>
      </p>
    </div>
  );
}

import { Bell, CircleHelp, Pause, Play, Search } from "lucide-react";
import { useState } from "react";
import { clock, num } from "../../../core/text.ts";
import { useDesk } from "../desk.ts";
import { SPEEDS, useEngine } from "../engine.ts";
import { TONE, stateOf, type Tone } from "../look.ts";
import { switchLang } from "../switch-lang.ts";
import { toned } from "../ui.tsx";
import { T } from "../../../core/lang.ts";

const day = new Intl.DateTimeFormat(T("en-US", "fa-IR"), { weekday: T("short", "long"), day: "numeric", month: T("short", "long"), timeZone: "Asia/Tehran" });
const COUNTS: { tone: Tone; label: string }[] = [
  { tone: "route", label: T("On the way", "در راه مشتری") }, { tone: "assigned", label: T("To the hub", "به سمت انبار") }, { tone: "late", label: T("Late or no signal", "دیر یا بی‌آنتن") }, { tone: "urgent", label: T("Needs review", "نیاز به بررسی") },
];

export function TopBar({ onSearch, onAbout }: { onSearch: () => void; onAbout: () => void }) {
  const engine = useEngine();
  const desk = useDesk();
  const [bell, setBell] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const couriers = engine.couriers().map((courier) => ({ id: courier.profile.id, tone: stateOf(engine, courier).tone }));
  const fresh = engine.alerts.filter((alert) => alert.id > readAt && alert.level !== "good").length;
  const next = (tone: Tone) => {
    const list = couriers.filter((courier) => courier.tone === tone);
    const after = list[(list.findIndex((courier) => courier.id === desk.selection.courier) + 1) % list.length];
    if (after) desk.show({ courier: after.id, order: null });
  };
  return (
    <header className="glass absolute inset-x-0 top-0 z-20 flex h-14 items-center gap-2 rounded-none border-x-0 border-t-0 px-3 side:gap-4 side:px-4">
      <div className="flex items-center gap-2.5">
        <svg width="30" height="24" viewBox="0 0 72 56" fill="none" aria-hidden><path d="M6 48 22 16l16 22L64 8" stroke={TONE.route} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <h1 className="text-base font-extrabold leading-tight max-[559px]:sr-only" dir="ltr">FleetFlow</h1>
        <span className="hidden text-xs text-muted min-[1500px]:block">{T("Tehran dispatch center", "مرکز توزیع تهران")}</span>
      </div>
      <div className="flex items-center gap-2 border-s border-line ps-2 side:ps-4">
        <p className="min-w-12 text-base font-bold leading-tight side:text-lg" title={T("Simulator time", "ساعت شبیه‌ساز")}>{clock(engine.now)}<span className="hidden whitespace-nowrap text-xs font-normal text-muted side:block">{day.format(engine.now)}</span></p>
        <div className="switch" role="group" aria-label={T("Time speed", "سرعت زمان")}>
          <button type="button" aria-label={engine.paused ? T("Resume", "ادامه") : T("Pause time", "توقف زمان")} title={engine.paused ? T("Resume", "ادامه") : T("Pause time", "توقف زمان")} className="grid place-items-center !min-w-8 !px-0" onClick={() => { engine.set({ paused: !engine.paused }); }}>{engine.paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}</button>
          {SPEEDS.map((speed) => <button key={speed} type="button" aria-label={T(`${num(speed)} times faster`, `${num(speed)} برابر`)} aria-pressed={!engine.paused && engine.speed === speed} className={speed === engine.speed ? "max-[359px]:hidden" : "max-side:hidden"} onClick={() => { engine.set({ speed, paused: false }); }}>{num(speed)}×</button>)}
        </div>
      </div>
      <ul className="hidden items-center gap-1 whitespace-nowrap min-[1320px]:flex">
        {COUNTS.map(({ tone, label }) => {
          const count = couriers.filter((courier) => courier.tone === tone).length;
          return (
            <li key={tone}>
              <button type="button" disabled={count === 0} className="flex min-h-9 items-center gap-2 rounded-control px-2.5 text-[0.8125rem] text-soft enabled:hover:bg-raised disabled:opacity-55" title={T("Go to the next courier", "رفتن به سفیر بعدی")} onClick={() => { next(tone); }}>
                <span className="dot" style={toned(TONE[tone])} /><span className="font-bold text-ink">{num(count)}</span>{label}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="ms-auto flex items-center gap-1">
        <button type="button" className="hidden min-h-9 items-center gap-2 whitespace-nowrap rounded-control border border-line bg-night/50 px-3 text-[0.8125rem] text-muted hover:text-ink side:flex" onClick={onSearch}><Search size={15} aria-hidden />{T("Search", "جست‌وجو")}<kbd dir="ltr" className="rounded-md bg-raised px-1.5 font-sans text-xs text-soft">Ctrl K</kbd></button>
        <button type="button" className="icon-button side:hidden" aria-label={T("Search or command", "جست‌وجو یا دستور")} onClick={onSearch}><Search size={18} aria-hidden /></button>
        <div className="relative" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setBell(false); }} onKeyDown={(event) => { if (event.key === "Escape") setBell(false); }}>
          <button type="button" className="icon-button relative" aria-expanded={bell} aria-label={T(`Alerts${fresh > 0 ? `, ${num(fresh)} new` : ""}`, `هشدارها${fresh > 0 ? `، ${num(fresh)} تازه` : ""}`)} onClick={() => { setBell(!bell); setReadAt(engine.alerts[0]?.id ?? 0); }}>
            <Bell size={18} aria-hidden />{fresh > 0 && <span aria-hidden className="absolute -top-0.5 end-0 grid h-4 min-w-4 place-items-center rounded-full bg-ink px-1 text-[0.6875rem] font-bold leading-none text-night">{num(Math.min(fresh, 99))}</span>}
          </button>
          {bell && (
            <div className="rise fixed inset-x-3 top-16 z-30 max-h-[60dvh] overflow-y-auto rounded-panel border border-line bg-panel p-2 shadow-2xl side:absolute side:inset-x-auto side:end-0 side:top-11 side:w-88" tabIndex={-1}>
              {engine.alerts.length === 0 ? <p className="p-3 text-[0.8125rem] text-muted">{T("No alerts.", "هشداری نیست.")}</p> : (
                <ul>{engine.alerts.slice(0, 20).map((alert) => (
                  <li key={alert.id}><button type="button" className="flex w-full gap-2.5 rounded-control px-2.5 py-2 text-start text-[0.8125rem] leading-6 hover:bg-raised" onClick={() => { setBell(false); desk.show({ courier: alert.courier, order: alert.order }); }}>
                    <span className="dot mt-2" style={toned(alert.level === "good" ? TONE.route : alert.level === "bad" ? TONE.urgent : TONE.late)} /><span className="flex-1">{alert.text}</span><span className="text-xs text-muted">{clock(alert.at)}</span>
                  </button></li>
                ))}</ul>
              )}
            </div>
          )}
        </div>
        <button type="button" lang={T("fa", "en")} className="min-h-9 flex-none whitespace-nowrap rounded-control px-2 text-[0.8125rem] font-semibold text-soft hover:bg-raised hover:text-ink" onClick={switchLang}>{T("فارسی", "English")}</button>
        <button type="button" className="icon-button max-[439px]:hidden" aria-label={T("About this demo", "دربارهٔ این نمونه")} title={T("About this demo", "دربارهٔ این نمونه")} onClick={onAbout}><CircleHelp size={18} aria-hidden /></button>
      </div>
    </header>
  );
}

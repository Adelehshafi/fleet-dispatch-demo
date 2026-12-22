import { CalendarClock, ChevronDown, Code2, ListOrdered, SquareTerminal, Users, Wallet } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { fa, minutes, orderNumber, toman } from "../../core/text.ts";
import type { Order } from "../../core/types.ts";
import type { ScenarioId } from "../../sim/scenarios.ts";
import { DeskContext, type Desk, type Dragging, type NoticeTone } from "./desk.ts";
import { useEngine } from "./engine.ts";
import { TONE } from "./look.ts";
import type { FleetMap, Padding, Selection } from "./map/fleet-map.ts";
import { MapView } from "./map/map-view.tsx";
import { About } from "./panels/about.tsx";
import { ConsolePanel, useScenario, type ConsoleTab } from "./panels/console.tsx";
import { CouriersPanel } from "./panels/couriers.tsx";
import { MoneyPanel } from "./panels/money.tsx";
import { NewOrder, type Draft } from "./panels/new-order.tsx";
import { extraText, OrdersPanel } from "./panels/orders.tsx";
import { Palette } from "./panels/palette.tsx";
import { PhoneDrawer } from "./panels/phone.tsx";
import { PlanPanel } from "./panels/plan.tsx";
import { TopBar } from "./panels/top-bar.tsx";
import { Tabs, toned } from "./ui.tsx";

const TOP = 56;
const [RIGHT, LEFT, GAP, BAR] = [348, 304, 12, 48];
const CONSOLE = "کنسول شبیه‌ساز وب‌سوکت، سرور دیسپچ و لاگ خطاها";
const FRESH_DRAFT: Draft = { priority: "express", hub: "HUB-VA", units: 1, to: null };

type Dock = "plan" | "money" | "console";
type Sheet = "orders" | "couriers" | Dock;

const watchSize = (changed: () => void) => {
  window.addEventListener("resize", changed);
  return () => { window.removeEventListener("resize", changed); };
};
const useSize = () => ({ width: useSyncExternalStore(watchSize, () => window.innerWidth), height: useSyncExternalStore(watchSize, () => window.innerHeight) });

interface Notice {
  id: number;
  text: string;
  tone: NoticeTone;
}

export function App() {
  const engine = useEngine();
  const { width, height } = useSize();
  const layout = width >= 1120 ? "wide" : width >= 760 ? "side" : "phone";
  const [selection, setSelection] = useState<Selection>({ courier: null, order: null });
  const [fleet, setFleet] = useState<FleetMap | null>(null);
  const [dock, setDock] = useState<Dock | null>(() => (window.innerHeight >= 1000 ? "plan" : null));
  const [sheet, setSheet] = useState<Sheet>("orders");
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>("faults");
  const [sheetSize, setSheetSize] = useState(0.5);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const [open, setOpen] = useState<"search" | "about" | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(FRESH_DRAFT);
  const [picking, setPicking] = useState(false);
  const [phone, setPhone] = useState<{ order: string; side: "customer" | "courier" } | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const counter = useRef(0);

  const notice = useCallback((text: string, tone: NoticeTone = "info") => {
    counter.current += 1;
    const id = counter.current;
    setNotices((list) => [...list.slice(-1), { id, text, tone }]);
    setTimeout(() => { setNotices((list) => list.filter((item) => item.id !== id)); }, 6500);
  }, []);

  const assign = useCallback((orderId: string, courierId: string, version: number) => {
    const answer = engine.service.assign(orderId, courierId, version, engine.now);
    if (answer.ok) notice(`سفارش ${orderNumber(orderId)} به ${engine.service.couriers.get(courierId)!.profile.name} سپرده شد.`, "good");
    else notice(answer.reason, "bad");
    engine.publish();
  }, [engine, notice]);

  /** Dragging with a mouse. Fingers and keyboards use the «سپردن به…» list, which does the same. */
  const grab = useCallback((order: Order, event: React.PointerEvent) => {
    const start = { x: event.clientX, y: event.clientY };
    const { version } = order;
    const controller = new AbortController();
    const { signal } = controller;
    let active = false;
    let over: string | null = null;
    const finish = () => {
      controller.abort();
      setDragging(null);
      document.body.classList.remove("select-none", "cursor-grabbing");
    };
    window.addEventListener("pointermove", (move) => {
      if (!active) {
        if (Math.hypot(move.clientX - start.x, move.clientY - start.y) < 6) return;
        active = true;
        document.body.classList.add("select-none", "cursor-grabbing");
        setDragging({ order, version, over: null, choices: new Map(engine.service.options(order.id, engine.now).map((choice) => [choice.courier, choice])) });
      }
      if (ghost.current) ghost.current.style.transform = `translate(${String(move.clientX)}px, ${String(move.clientY)}px)`;
      const target = document.elementsFromPoint(move.clientX, move.clientY).map((element) => element.closest<HTMLElement>("[data-courier]")).find((element) => element !== null);
      const id = target?.dataset.courier ?? null;
      if (id === over) return;
      over = id;
      setDragging((current) => current && { ...current, over: id });
    }, { signal });
    window.addEventListener("pointerup", () => {
      const [dropped, target] = [active, over];
      finish();
      if (!dropped) return;
      // The click that follows a drop is not a choice of the card. Often there is none, so the next real one must not be waited for.
      const after = new AbortController();
      window.addEventListener("click", (click) => { click.stopPropagation(); }, { capture: true, signal: after.signal });
      setTimeout(() => { after.abort(); }, 0);
      if (target) assign(order.id, target, version);
    }, { signal });
    window.addEventListener("pointercancel", finish, { signal });
    window.addEventListener("keydown", (key) => { if (key.key === "Escape") finish(); }, { signal });
  }, [assign, engine]);

  const pick = useCallback((change: Partial<Selection>) => { setSelection((current) => ({ ...current, ...change })); }, []);

  const show = useCallback((change: Partial<Selection>) => {
    setSelection((current) => ({ ...current, ...change }));
    const order = change.order ? engine.service.orders.get(change.order) : undefined;
    const courier = change.courier ? engine.service.couriers.get(change.courier) : undefined;
    if (courier && !order) {
      const place = courier.tracker.estimate(engine.now);
      fleet?.focus(place.lng, place.lat);
    } else if (order) fleet?.focus(order.to.lng, order.to.lat);
  }, [engine, fleet]);

  const desk = useMemo<Desk>(() => ({
    selection, dragging, fleet, pick, show, notice, assign, grab,
    dispatch: () => {
      const report = engine.service.dispatch(engine.now);
      setSelection({ courier: null, order: null });
      if (report.assigned.length === 0) notice("خودروی مناسبی با جای خالی پیدا نشد. چند دقیقهٔ دیگر دوباره امتحان کنید.", "bad");
      else fleet?.reveal(report);
      engine.publish();
    },
    undo: () => {
      const count = engine.service.undo(engine.now);
      notice(count > 0 ? "سفارش‌ها به فهرست انتظار برگشتند." : "این سفارش‌ها دیگر در راه‌اند و برنمی‌گردند.", count > 0 ? "good" : "bad");
      engine.publish();
    },
    cancel: (id) => {
      const answer = engine.service.cancel(id, engine.now);
      if (!answer.ok) notice(answer.reason, "bad");
      else notice(answer.hub ? `بسته به ${engine.service.hub(answer.hub).label} برمی‌گردد. هزینهٔ برگشت ${toman(answer.fee)} است.` : "سفارش لغو شد.", "good");
      setSelection((current) => ({ ...current, order: null }));
      engine.publish();
    },
    openPhone: (order, side = "customer") => { setPhone(order ? { order, side } : null); },
  }), [selection, dragging, fleet, pick, show, notice, assign, grab, engine]);

  useEffect(() => {
    const stop = engine.onGuard((count) => { notice(`وقت بعضی قول‌ها کم بود. سامانه خودش ${fa(count)} سفارش را سپرد.`); });
    return () => { stop(); };
  }, [engine, notice]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.code !== "KeyK" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      setOpen((current) => (current === "search" ? null : "search"));
    };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); };
  }, []);

  const reading = dock === "console" && consoleTab === "code";
  const dockHeight = reading ? Math.min(Math.max(height * 0.6, 300), 620) : Math.min(Math.max(height * 0.42, 260), dock === "plan" ? 388 : 440);
  const sheetHeight = Math.round(height * sheetSize);
  const padding = useMemo<Padding>(() => (layout === "wide"
    ? { top: TOP, right: RIGHT + GAP, left: phone ? 380 : LEFT + GAP, bottom: BAR + GAP * 2 + (dock ? dockHeight : 0) }
    : layout === "side" ? { top: TOP, right: 372, left: 0, bottom: 0 } : { top: TOP, right: 0, left: 0, bottom: Math.min(sheetHeight, height * 0.6) }), [layout, dock, dockHeight, sheetHeight, height, phone]);

  const toggle = (next: Dock | "code") => {
    const now = dock === "console" && consoleTab === "code" ? "code" : dock;
    const panel = next === "code" ? "console" : next;
    if (next === "code") setConsoleTab("code");
    else if (next === "console" && consoleTab === "code") setConsoleTab("faults");
    if (layout === "wide") setDock(now === next ? null : panel);
    else setSheet(panel);
  };
  const shownPhone = phone ? engine.service.orders.get(phone.order) : undefined;
  const [alert] = engine.alerts;
  const alertOn = alert !== undefined && engine.clock - alert.seenAt < 7000 && !picking;
  const newOrder = () => { setOpen("new"); };

  const panels: Record<Sheet, ReactNode> = { orders: <OrdersPanel onNew={newOrder} />, couriers: <CouriersPanel />, plan: <PlanPanel hours={layout === "wide" ? 2 : 1.5} />, money: <MoneyPanel />, console: <ConsolePanel tab={consoleTab} onTab={setConsoleTab} /> };

  return (
    <DeskContext value={desk}>
      <main className="relative h-dvh overflow-hidden">
        <MapView padding={padding} roomy={height - padding.top - padding.bottom >= 360} onReady={setFleet} picking={picking} onPlace={(lng, lat) => { setDraft((current) => ({ ...current, to: engine.world.doorNear(lng, lat) })); setPicking(false); setOpen("new"); }} />
        <TopBar onSearch={() => { setOpen("search"); }} onAbout={() => { setOpen("about"); }} />

        {layout === "wide" ? (
          <>
            <section aria-label="سفارش‌ها" className="glass absolute bottom-3 z-10 overflow-hidden" style={{ top: TOP + GAP, right: GAP, width: RIGHT - GAP }}>{panels.orders}</section>
            <section aria-label="سفیرها" className="glass absolute bottom-3 z-10 overflow-hidden" style={{ top: TOP + GAP, left: GAP, width: LEFT - GAP }}>{panels.couriers}</section>
            <div className="absolute bottom-3 z-10 flex flex-col items-center gap-2" style={{ right: RIGHT + GAP, left: LEFT + GAP }}>
              {dock && (
                <section aria-label={dock === "plan" ? "برنامهٔ سفیرها" : dock === "money" ? "عملکرد و تسویه" : "کنسول"} className="glass rise flex w-full flex-col overflow-hidden" style={{ height: dockHeight }}>
                  <header className="flex flex-none items-center gap-3 px-4 pb-1.5 pt-2.5"><h2 className="text-base font-bold">{dock === "plan" ? "برنامهٔ سفیرها تا دو ساعت بعد" : dock === "money" ? "عملکرد و تسویه" : "کنسول"}</h2><button type="button" className="icon-button ms-auto !size-8" aria-label="جمع کردن" onClick={() => { setDock(null); }}><ChevronDown size={18} aria-hidden /></button></header>
                  {panels[dock]}
                </section>
              )}
              <nav aria-label="پنل‌های پایین" className="glass flex max-w-full gap-1 p-1.5">
                {([["plan", "برنامهٔ سفیرها", CalendarClock], ["money", "عملکرد و تسویه", Wallet], ["code", "کد قبل و بعد", Code2], ["console", CONSOLE, SquareTerminal]] as const).map(([id, label, Icon]) => (
                  <button key={id} type="button" aria-expanded={id === "code" || id === "console" ? dock === "console" && (consoleTab === "code") === (id === "code") : dock === id} aria-label={label} title={label} className={`flex min-h-9 items-center gap-2 rounded-control px-2 text-[0.8125rem] font-semibold text-soft hover:bg-raised hover:text-ink aria-expanded:bg-raised aria-expanded:text-ink min-[1280px]:px-3 ${id === "console" ? "min-w-0" : "flex-none"}`} onClick={() => { toggle(id); }}><Icon size={16} aria-hidden className="flex-none" /><span className="truncate">{id === "console" ? <>کنسول<span className="hidden min-[1200px]:inline"> شبیه‌ساز</span><span className="hidden min-[1440px]:inline"> وب‌سوکت، سرور دیسپچ و لاگ خطاها</span></> : label}</span></button>
                ))}
              </nav>
            </div>
          </>
        ) : (
          <BottomSheet phone={layout === "phone"} size={sheetSize} onSize={setSheetSize} height={height}>
            <div className="flex-none px-2 pb-2">
              <Tabs
                prefix="sheet" label="بخش‌ها" value={sheet} onChange={setSheet} className="switch flex [&>button]:flex-1 [&>button]:!px-1"
                items={([["orders", "سفارش", ListOrdered], ["couriers", "سفیر", Users], ["plan", "برنامه", CalendarClock], ["money", "تسویه", Wallet], ["console", "کنسول", SquareTerminal]] as const).map(([id, label, Icon]) => ({ id, label: <span className="flex flex-col items-center gap-0.5 py-1 text-xs"><Icon size={17} aria-hidden />{label}</span> }))}
              />
            </div>
            <div id="sheet-panel" role="tabpanel" aria-labelledby={`sheet-tab-${sheet}`} className="flex min-h-0 flex-1 flex-col">{panels[sheet]}</div>
          </BottomSheet>
        )}

        <div className="pointer-events-none absolute z-20 flex flex-col items-center gap-2 px-3" style={{ top: TOP + GAP, right: layout === "phone" ? 0 : padding.right, left: layout === "phone" ? 62 : padding.left }}>
          <div role="status" aria-live="polite" className="contents">
            {notices.map((item) => <p key={item.id} className="glass rise pointer-events-auto flex items-start gap-2.5 px-4 py-2 text-[0.8125rem] font-semibold leading-6"><span className="dot mt-2" style={toned(item.tone === "good" ? TONE.route : item.tone === "bad" ? TONE.urgent : TONE.assigned)} />{item.text}</p>)}
            {picking && <p className="glass rise pointer-events-auto flex items-center gap-3 px-4 py-2 text-[0.8125rem] font-semibold">جای مشتری را روی نقشه بزنید<button type="button" className="underline underline-offset-4" onClick={() => { setPicking(false); setOpen("new"); }}>برگشت</button></p>}
            {alertOn && notices.length === 0 && (
              <button key={alert.id} type="button" className="glass rise pointer-events-auto flex max-w-xl items-start gap-2.5 px-4 py-2 text-start text-[0.8125rem] leading-6" onClick={() => { show({ courier: alert.courier, order: alert.order }); }}>
                <span className="dot mt-2" style={toned(alert.level === "good" ? TONE.route : alert.level === "bad" ? TONE.urgent : TONE.late)} />{alert.text}
              </button>
            )}
          </div>
        </div>

        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="absolute z-5 rounded bg-night/70 px-1.5 text-[0.6875rem] leading-5 text-muted hover:text-ink" style={{ [layout === "phone" ? "right" : "left"]: (layout === "phone" ? 0 : padding.left) + 12, bottom: padding.bottom + 6 }}>© مشارکت‌کنندگان OpenStreetMap</a>

        {phone && shownPhone && <PhoneDrawer order={shownPhone} side={phone.side} onSide={(side) => { setPhone({ ...phone, side }); }} onClose={() => { setPhone(null); }} />}

        <div ref={ghost} aria-hidden className={`pointer-events-none fixed left-0 top-0 z-50 ${dragging ? "" : "hidden"}`}>
          {dragging && <p className="-translate-y-1/2 translate-x-3 whitespace-nowrap rounded-xl border border-ink bg-panel px-3 py-1 text-[0.8125rem] font-semibold shadow-2xl">{dragging.order.shop}{dragging.over && dragging.choices.has(dragging.over) ? `، ${extraText(dragging.choices.get(dragging.over)!)}` : `، قول ${minutes((dragging.order.promisedAt - engine.now) / 1000)} دیگر`}</p>}
        </div>

        {open === "about" && <About onClose={() => { setOpen(null); }} />}
        {open === "new" && <NewOrder draft={draft} onChange={setDraft} onClose={() => { setOpen(null); setDraft(FRESH_DRAFT); }} onPick={() => { setOpen(null); setPicking(true); }} />}
        {open === "search" && <Search onClose={() => { setOpen(null); }} onNew={newOrder} onDock={toggle} onAbout={() => { setOpen("about"); }} />}
      </main>
    </DeskContext>
  );
}

function Search({ onClose, onNew, onDock, onAbout }: { onClose: () => void; onNew: () => void; onDock: (dock: Dock | "code") => void; onAbout: () => void }) {
  const engine = useEngine();
  const { start } = useScenario();
  const run = (id: ScenarioId) => { onDock("console"); start(id); };
  return (
    <DeskContext.Consumer>
      {(desk) => (
        <Palette
          onClose={onClose} onScenario={run}
          commands={[
            { label: "تخصیص خودکار بهینه‌ترین سفیر", run: desk!.dispatch },
            { label: "سفارش تازه", run: onNew },
            { label: engine.paused ? "ادامهٔ زمان" : "توقف زمان", run: () => { engine.set({ paused: !engine.paused }); } },
            { label: "برنامهٔ سفیرها", run: () => { onDock("plan"); } },
            { label: "عملکرد و تسویه", run: () => { onDock("money"); } },
            { label: "کد قبل و بعد", run: () => { onDock("code"); } },
            { label: "دربارهٔ این نمونه", run: onAbout },
          ]}
        />
      )}
    </DeskContext.Consumer>
  );
}

const SIZES = [0.18, 0.5, 0.88];

/** On a phone the panels lie over the map and follow the finger; on a tablet they stand at the side. */
function BottomSheet({ phone, size, onSize, height, children }: { phone: boolean; size: number; onSize: (size: number) => void; height: number; children: ReactNode }) {
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef({ y: 0, size: 0, moved: 0, at: 0 });
  if (!phone) return <section aria-label="پنل‌ها" className="glass absolute bottom-3 right-3 top-17 z-10 flex w-90 flex-col overflow-hidden pt-2">{children}</section>;
  const down = (event: React.PointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { y: event.clientY, size, moved: 0, at: event.timeStamp };
    setDrag(size);
  };
  const move = (event: React.PointerEvent) => {
    if (drag === null) return;
    start.current.moved = start.current.y - event.clientY;
    setDrag(Math.min(Math.max(start.current.size + start.current.moved / height, 0.12), 0.9));
  };
  const up = (event: React.PointerEvent) => {
    if (drag === null) return;
    const { moved, at } = start.current;
    // A quick flick counts for more than its distance.
    const target = drag + (moved / Math.max(event.timeStamp - at, 1) / height) * 160;
    onSize(SIZES.reduce((best, item) => (Math.abs(item - target) < Math.abs(best - target) ? item : best)));
    setDrag(null);
  };
  const click = () => { if (Math.abs(start.current.moved) < 5) onSize(size === SIZES[2] ? SIZES[0]! : size === SIZES[0] ? SIZES[1]! : SIZES[2]!); };
  return (
    <section aria-label="پنل‌ها" className={`glass absolute inset-x-0 bottom-0 z-10 flex flex-col overflow-hidden rounded-b-none border-x-0 border-b-0 pb-[env(safe-area-inset-bottom)] ${drag === null ? "transition-[height] duration-300 ease-out" : ""}`} style={{ height: (drag ?? size) * height }}>
      <button type="button" aria-label={size === SIZES[2] ? "کوچک کردن پنل" : "بزرگ کردن پنل"} className="grid h-6 w-full flex-none touch-none place-items-center" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={click}><span className="h-1 w-10 rounded-full bg-muted/70" /></button>
      {children}
    </section>
  );
}

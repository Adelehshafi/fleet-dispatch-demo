import { BatteryLow, BatteryMedium, Fuel, Smartphone } from "lucide-react";
import { useState } from "react";
import type { Courier } from "../../../core/service.ts";
import { clock, num, orderNumber } from "../../../core/text.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { PRIORITY, TONE, VEHICLE, isLate, stateOf } from "../look.ts";
import { Tabs, VehicleIcon, toned } from "../ui.tsx";
import { extraText } from "./orders.tsx";
import { T } from "../../../core/lang.ts";

const STOP = { pickup: T("Pick up at", "گرفتن بسته از"), drop: T("Deliver to", "تحویل در"), return: T("Return to", "پس دادن در") };

function Load({ courier }: { courier: Courier }) {
  const engine = useEngine();
  const used = engine.service.onBoard(courier).reduce((sum, order) => sum + order.units, 0);
  const share = (units: number) => `${String(Math.min((units / courier.profile.capacity) * 100, 100))}%`;
  return (
    <span className="flex items-center gap-2 text-xs text-muted">
      <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-night" aria-hidden>
        <span className="bg-soft" style={{ width: share(used) }} />
      </span>
      <span>{used > 0 ? T(`${num(used)} of ${num(courier.profile.capacity)} full`, `${num(used)} از ${num(courier.profile.capacity)} پر`) : T("Empty", "خالی")}</span>
    </span>
  );
}

function CourierCard({ courier }: { courier: Courier }) {
  const engine = useEngine();
  const desk = useDesk();
  const { id, name, kind } = courier.profile;
  const state = stateOf(engine, courier);
  const open = desk.selection.courier === id && desk.selection.order === null;
  const chosen = desk.selection.courier === id;
  const { dragging } = desk;
  const choice = dragging?.choices.get(id);
  const drops = courier.stops.filter((stop) => stop.kind === "drop").map((stop) => engine.service.orders.get(stop.orders[0]!)!);
  const movable = drops.filter((order) => order.status === "assigned");
  const next = courier.etas[0];
  return (
    <li
      data-courier={id} style={toned(TONE[state.tone])}
      className={`relative overflow-hidden rounded-[14px] border transition-[border-color,background-color,opacity,transform] ${dragging?.over === id ? (choice?.refusal ? "border-urgent bg-urgent/10" : "scale-[1.015] border-ink bg-raised") : chosen ? "border-soft/70 bg-raised/80" : "border-line/70 bg-raised/45 hover:border-line"} ${choice?.refusal ? "opacity-45" : ""}`}
    >
      <button type="button" aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2 text-start" onClick={() => { desk.show(open ? { courier: null, order: null } : { courier: id, order: null }); }}>
        <span className="grid size-9 flex-none place-items-center rounded-full border-2 bg-night" style={{ borderColor: "var(--tone)" }}><VehicleIcon kind={kind} size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2"><span className="truncate font-semibold">{name}</span><span className="ms-auto flex-none text-xs text-muted">{next !== undefined && courier.arrivedAt === null ? clock(next) : ""}</span></span>
          <span className="flex items-center gap-1.5 text-xs" style={{ color: "var(--tone)" }}>{state.text}{courier.battery < 20 && <BatteryLow size={14} className="text-late" aria-label={T("Low battery", "باتری کم")} />}</span>
          <Load courier={courier} />
        </span>
      </button>
      {dragging ? (
        <p className={`px-3 pb-2 text-xs font-semibold ${choice?.refusal ? "text-urgent" : choice?.late ? "text-late" : "text-ink"}`}>{!choice ? T("Not available", "در دسترس نیست") : T(`${extraText(choice)}${choice.late && !choice.refusal ? ", will be late" : ""}`, `${extraText(choice)}${choice.late && !choice.refusal ? "، دیر می‌رسد" : ""}`)}</p>
      ) : movable.length > 0 && !open && (
        <ul className="hidden flex-wrap gap-1 px-3 pb-2 wide:flex" aria-label={T("Orders still at the hub", "سفارش‌هایی که هنوز در انبارند")}>
          {movable.map((order) => (
            <li key={order.id}>
              <button type="button" title={T("Drag onto another courier", "بکشید و روی سفیر دیگری رها کنید")} className="flex items-center gap-1.5 rounded-lg border border-line bg-night/70 px-2 text-xs leading-6 text-soft hover:cursor-grab hover:text-ink" onPointerDown={(event) => { if (event.pointerType === "mouse" && event.button === 0) desk.grab(order, event); }} onClick={() => { desk.show({ order: order.id, courier: id }); }}>
                <span className="size-1.5 rounded-full" style={{ background: PRIORITY[order.priority].color }} />{orderNumber(order.id)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="px-3 pb-3">
          <p className="flex flex-wrap gap-x-4 text-xs leading-6 text-soft">
            <span>{VEHICLE[kind]}</span>
            <span className="flex items-center gap-1"><BatteryMedium size={14} aria-hidden />{T("Battery", "باتری")} {num(courier.battery)}{T("%", "٪")}</span>
            <span className="flex items-center gap-1"><Fuel size={14} aria-hidden />{T("Fuel", "سوخت")} {num(courier.fuel)}{T("%", "٪")}</span>
          </p>
          {courier.stops.length === 0 ? <p className="mt-1 text-xs text-muted">{T("Nothing to do right now.", "کاری در دست ندارد.")}</p> : (
            <ol className="mt-1 space-y-1">
              {courier.stops.map((stop, i) => {
                const order = stop.kind === "drop" ? engine.service.orders.get(stop.orders[0]!)! : null;
                return (
                  <li key={`${stop.kind}${stop.orders.join()}`} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-2 text-xs leading-5">
                    <span className="size-2 rounded-full" style={{ background: TONE[stop.kind === "drop" ? "route" : stop.kind === "pickup" ? "assigned" : "late"] }} />
                    <span className="min-w-0 text-soft">{STOP[stop.kind]} <span className="text-ink">{stop.label}</span></span>
                    <span className={order && isLate(order) ? "text-late" : "text-muted"}>{i === 0 && courier.arrivedAt !== null ? T("Here now", "همین‌جاست") : clock(courier.etas[i] ?? engine.now)}</span>
                  </li>
                );
              })}
            </ol>
          )}
          {drops.some((order) => order.status === "on_board") && (
            <button type="button" className="button button-quiet mt-2" onClick={() => { desk.openPhone(drops.find((order) => order.status === "on_board")!.id, "courier"); }}><Smartphone size={15} aria-hidden />{T("This courier’s phone", "گوشی این سفیر")}</button>
          )}
        </div>
      )}
    </li>
  );
}

const FILTERS = [{ id: "all", label: T("All", "همه") }, { id: "attention", label: T("Attention", "نیاز به توجه") }, { id: "free", label: T("Available", "آزاد") }] as const;

export function CouriersPanel() {
  const engine = useEngine();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const all = engine.couriers();
  const shown = all.filter((courier) => {
    const { tone } = stateOf(engine, courier);
    return filter === "all" || (filter === "free" ? tone === "idle" : tone === "late" || tone === "urgent");
  });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <h2 className="text-base font-bold">{T("Couriers", "سفیرها")}</h2>
        <Tabs items={[...FILTERS]} value={filter} onChange={setFilter} label={T("Which couriers", "کدام سفیرها")} prefix="couriers" />
      </header>
      <div id="couriers-panel" role="tabpanel" aria-labelledby={`couriers-tab-${filter}`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
        <ul className="space-y-1.5">
          {shown.map((courier) => <CourierCard key={courier.profile.id} courier={courier} />)}
        </ul>
        {shown.length === 0 && <p className="px-1 py-3 text-[0.8125rem] text-muted">{filter === "free" ? T("All couriers are busy.", "همهٔ سفیرها مشغول‌اند.") : T("Everything is going to plan.", "همه‌چیز طبق برنامه پیش می‌رود.")}</p>}
      </div>
    </div>
  );
}

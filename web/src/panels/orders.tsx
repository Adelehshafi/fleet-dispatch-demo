import { ArrowLeft, ArrowRight, Check, GripVertical, MapPinned, Plus, Smartphone, Sparkles, Undo2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Choice, Refusal } from "../../../core/dispatch.ts";
import { WRONG_CODE_LIMIT, type DispatchReport } from "../../../core/service.ts";
import { clock, counted, digits, km, minutes, num, orderNumber } from "../../../core/text.ts";
import type { Order } from "../../../core/types.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { PRIORITY, hubName, isLate } from "../look.ts";
import { ColdIcon, toned } from "../ui.tsx";
import { T } from "../../../core/lang.ts";

export const REFUSAL: Record<Refusal, string> = { cold: T("No refrigerator", "یخچال ندارد"), room: T("No room", "جا ندارد"), count: T("Too many orders", "سفارشش پر است"), way: T("No route", "راه ندارد") };

const Onward = T(ArrowRight, ArrowLeft);

/** «6 min more driving» */
export const extraText = (choice: Choice): string => (choice.refusal ? REFUSAL[choice.refusal] : choice.extra < 30 ? T("On the way", "سر راه است") : T(`${minutes(choice.extra)} more driving`, `${minutes(choice.extra)} رانندگی بیشتر`));

function Deadline({ order, now }: { order: Order; now: number }) {
  const left = (order.promisedAt - now) / 1000;
  if (order.status === "waiting") return <span className={left < 900 ? "text-late" : "text-soft"}>{left > 0 ? T(`due in ${minutes(left)}`, `${minutes(left)} تا قول`) : T(`${minutes(-left)} overdue`, `${minutes(-left)} گذشته`)}</span>;
  if (order.status === "returning") return <span className="text-late">{T("Being returned", "برمی‌گردد")}</span>;
  if (order.eta === null) return null;
  return isLate(order) ? <span className="text-late">{minutes((order.eta - order.promisedAt) / 1000)}{T(" late, at ", " دیر، ساعت ")}{clock(order.eta)}</span> : <span className="text-soft">{T("arrives ", "می‌رسد ")}{clock(order.eta)}</span>;
}

/** The list of couriers for one order; it does what dragging does, for fingers and keyboards. */
function CourierPicker({ order, onDone }: { order: Order; onDone: () => void }) {
  const engine = useEngine();
  const desk = useDesk();
  const [version] = useState(order.version);
  const [choices] = useState(() => engine.service.options(order.id, engine.now));
  return (
    <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto overscroll-contain" aria-label={T(`Couriers for order ${orderNumber(order.id)}`, `سفیرها برای سفارش ${orderNumber(order.id)}`)}>
      {choices.map((choice) => {
        const courier = engine.service.couriers.get(choice.courier);
        if (!courier) return null;
        const mine = order.courier === choice.courier;
        return (
          <li key={choice.courier}>
            <button type="button" disabled={choice.refusal !== null || mine} className="flex min-h-10 w-full items-center justify-between gap-2 rounded-control bg-raised/60 px-3 text-start text-[0.8125rem] enabled:hover:bg-raised disabled:opacity-60" onClick={() => { desk.assign(order.id, choice.courier, version); onDone(); }}>
              <span className="font-semibold">{courier.profile.name}</span>
              <span className={choice.late && !choice.refusal ? "text-late" : "text-soft"}>{mine ? T("Current courier", "سفیر فعلی") : extraText(choice)}{choice.late && !choice.refusal ? T(", will be late", "، دیر می‌رسد") : ""}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function OrderCard({ order }: { order: Order }) {
  const engine = useEngine();
  const desk = useDesk();
  const [giving, setGiving] = useState(false);
  const [sure, setSure] = useState(false);
  const open = desk.selection.order === order.id;
  const look = PRIORITY[order.priority];
  const courier = order.courier ? engine.service.couriers.get(order.courier) : undefined;
  const inHub = order.status === "waiting" || order.status === "assigned";
  const held = desk.dragging?.order.id === order.id;
  return (
    <li
      data-order={order.id} style={toned(look.color)}
      className={`group relative rounded-[14px] border bg-raised/45 transition-[border-color,background-color,opacity] ${open ? "border-soft/70 bg-raised/80" : "border-line/70 hover:border-line"} ${held ? "opacity-40" : ""}`}
      onPointerDown={(event) => { if (inHub && event.pointerType === "mouse" && event.button === 0 && !(event.target as HTMLElement).closest("[data-still]")) desk.grab(order, event); }}
    >
      <button type="button" aria-expanded={open} className={`block w-full rounded-[14px] py-2 pe-3 ps-3.5 text-start ${inHub ? "hover:cursor-grab" : ""}`} onClick={() => { desk.show(open ? { order: null, courier: null } : { order: order.id, courier: order.courier }); }}>
        <span className="flex items-center gap-2">
          <span className="dot" />
          <span className="text-xs font-semibold" style={{ color: look.color }}>{look.short}</span>
          {order.priority === "fresh" && <ColdIcon size={13} className="text-soft" />}
          <span className="ms-auto text-xs"><Deadline order={order} now={engine.now} /></span>
        </span>
        <span className="mt-0.5 flex items-baseline gap-2">
          <span className="truncate font-semibold">{order.shop}</span>
          <span className="ms-auto text-xs text-muted">{orderNumber(order.id)}</span>
        </span>
        <span className="flex items-center gap-1.5 text-xs text-soft">
          <span className="flex-none">{hubName(engine.service.hub(order.hub))}</span>
          <Onward size={12} aria-label={T("to", "به")} className="flex-none text-muted" />
          <span className="truncate">{order.to.label}</span>
        </span>
        {courier && <span className="block text-xs text-soft">{T("with ", "با ")}{courier.profile.name}</span>}
        {order.review && <span className="mt-1 block rounded-lg bg-urgent/15 px-2 py-1 text-xs leading-5 text-urgent">{order.review}</span>}
      </button>
      {inHub && !open && <GripVertical size={14} aria-hidden className="pointer-events-none absolute inset-block-start-[46%] inset-inline-start-0 text-muted opacity-0 group-hover:opacity-100" />}
      {open && (
        <div data-still className="px-3.5 pb-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs leading-6 text-soft">
            <dt>{T("Recipient", "گیرنده")}</dt><dd className="text-ink">{order.customer}</dd>
            <dt>{T("Promised by", "قول تحویل")}</dt><dd className="text-ink">{clock(order.promisedAt)}</dd>
            <dt>{T("Size", "اندازه")}</dt><dd className="text-ink">{T(counted(order.units, "unit"), `${num(order.units)} واحد`)}</dd>
            {order.wrongCodes > 0 && <><dt>{T("Wrong codes", "کد اشتباه")}</dt><dd className="text-late">{num(order.wrongCodes)}{T(" of ", " از ")}{num(WRONG_CODE_LIMIT)}</dd></>}
          </dl>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {inHub && <button type="button" className="button button-quiet" aria-expanded={giving} onClick={() => { setGiving(!giving); }}>{T("Assign to…", "سپردن به…")}</button>}
            {order.status !== "waiting" && order.status !== "returning" && <button type="button" className="button button-quiet" onClick={() => { desk.openPhone(order.id); }}><Smartphone size={15} aria-hidden />{T("Customer view", "نمای مشتری")}</button>}
            {order.status !== "returning" && !sure && <button type="button" className="button button-bare" onClick={() => { setSure(true); }}>{T("Cancel order", "لغو سفارش")}</button>}
            {sure && <button type="button" autoFocus className="button bg-urgent text-[#2a0509]" onClick={() => { setSure(false); desk.cancel(order.id); }} onBlur={() => { setSure(false); }}>{T("Yes, cancel it", "بله، لغو شود")}</button>}
          </div>
          {giving && inHub && <CourierPicker key={order.version} order={order} onDone={() => { setGiving(false); }} />}
        </div>
      )}
    </li>
  );
}

function Result({ report, onClose }: { report: DispatchReport; onClose: () => void }) {
  const engine = useEngine();
  const desk = useDesk();
  const [why, setWhy] = useState(false);
  const card = useRef<HTMLElement>(null);
  useEffect(() => { card.current?.scrollIntoView({ block: "start" }); }, []);
  const couriers = new Set(report.assigned.map((item) => item.courier)).size;
  const saved = report.nearest.metres - report.ours.metres;
  const name = (id: string) => engine.service.couriers.get(id)?.profile.name ?? "";
  const canUndo = report.assigned.some((item) => engine.service.orders.get(item.order)?.status === "assigned");
  return (
    <section aria-label={T("Assignment result", "نتیجهٔ تخصیص")} ref={card} className="rise mb-3 rounded-[14px] border border-line bg-night/70 p-3">
      <div className="flex items-start gap-2">
        <Check size={18} aria-hidden className="mt-1 flex-none text-route" />
        <p className="font-semibold leading-6">{T(`${counted(report.assigned.length, "order")} assigned to ${counted(couriers, "courier")}`, `${num(report.assigned.length)} سفارش به ${num(couriers)} سفیر سپرده شد`)}</p>
        <button type="button" aria-label={T("Close the result", "بستن نتیجه")} className="-me-2 -mt-1.5 ms-auto grid size-9 flex-none place-items-center text-muted hover:text-ink" onClick={onClose}><X size={16} aria-hidden /></button>
      </div>
      <dl className="mt-1 grid grid-cols-[1fr_auto_auto] gap-x-4 text-xs leading-6">
        <dt className="text-muted">{T("For these orders", "برای این سفارش‌ها")}</dt><dd className="font-semibold">{T("This system", "این سامانه")}</dd><dd className="text-muted">{T("Closest courier", "نزدیک‌ترین سفیر")}</dd>
        <dt className="text-soft">{T("Extra driving", "رانندگی اضافه")}</dt><dd className="font-semibold">{km(report.ours.metres)}</dd><dd className="text-muted">{km(report.nearest.metres)}</dd>
        <dt className="text-soft">{T("Late", "بعد از قول")}</dt><dd className="font-semibold">{T(counted(report.ours.late, "order"), `${num(report.ours.late)} سفارش`)}</dd><dd className="text-muted">{T(counted(report.nearest.late, "order"), `${num(report.nearest.late)} سفارش`)}</dd>
      </dl>
      <p className="text-xs leading-6 text-soft">{saved > 500 ? T(`${km(saved)} less driving. `, `${km(saved)} رانندگی کمتر. `) : ""}{T("Calculated in ", "محاسبه ")}{digits(String(Math.max(Math.round(report.took), 1)))}{T(" ms.", " هزارم ثانیه طول کشید.")}</p>
      {report.unplaced.length > 0 && <p className="text-xs leading-6 text-late">{T(`${counted(report.unplaced.length, "order is", "orders are")} still waiting because no suitable vehicle has room.`, `${num(report.unplaced.length)} سفارش منتظر ماند، چون خودروی مناسب جا ندارد.`)}</p>}
      <div className="mt-1 flex gap-1">
        <button type="button" className="button button-bare" aria-expanded={why} onClick={() => { setWhy(!why); }}>{T("Why these couriers?", "چرا این سفیرها؟")}</button>
        {canUndo && <button type="button" className="button button-bare" onClick={desk.undo}><Undo2 size={15} aria-hidden />{T("Undo", "برگرداندن")}</button>}
      </div>
      {why && (
        <ul className="max-h-48 space-y-2 overflow-y-auto pt-1 text-xs leading-5">
          {report.assigned.map((item) => {
            const chosen = item.choices.find((choice) => choice.courier === item.courier);
            const others = item.choices.filter((choice) => choice.courier !== item.courier).slice(0, 2);
            return (
              <li key={item.order} className="border-t border-line/60 pt-2">
                <p><span className="text-muted">{orderNumber(item.order)}</span> <span className="font-semibold">{name(item.courier)}</span>{chosen && T(`, ${extraText(chosen)}`, `، ${extraText(chosen)}`)}</p>
                {others.map((choice) => <p key={choice.courier} className="text-muted">{name(choice.courier)}{T(", ", "، ")}{extraText(choice)}{choice.late && !choice.refusal ? T(", would be late", "، دیر می‌رسید") : ""}</p>)}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const byPromise = (a: Order, b: Order) => a.promisedAt - b.promisedAt;
const byArrival = (a: Order, b: Order) => (a.eta ?? Infinity) - (b.eta ?? Infinity);

export function OrdersPanel({ onNew }: { onNew: () => void }) {
  const engine = useEngine();
  const desk = useDesk();
  const [closed, setClosed] = useState(0);
  const orders = engine.orders();
  const waiting = orders.filter((order) => order.status === "waiting").sort(byPromise);
  const review = orders.filter((order) => order.review !== null && order.status !== "delivered");
  const moving = orders.filter((order) => (order.status === "assigned" || order.status === "on_board" || order.status === "returning") && order.review === null).sort(byArrival);
  const delivered = engine.couriers().reduce((sum, courier) => sum + courier.tally.delivered, 0);
  const report = engine.service.lastReport;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 px-4 pb-2 pt-3">
        <h2 className="text-base font-bold">{T("Orders", "سفارش‌ها")}</h2>
        <span className="text-xs text-muted">{delivered > 0 ? T(`${num(delivered)} delivered today`, `امروز ${num(delivered)} تحویل`) : ""}</span>
        <button type="button" className="button button-quiet ms-auto" onClick={onNew}><Plus size={16} aria-hidden />{T("New order", "سفارش تازه")}</button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
        {report && report.at !== closed && <Result key={report.at} report={report} onClose={() => { setClosed(report.at); }} />}
        {review.length > 0 && <OrderList title={T("Needs review", "نیاز به بررسی")} orders={review} />}
        <OrderList title={T("Waiting for a courier", "منتظر سفیر")} orders={waiting} empty={T("Every order has a courier. The next order will appear here.", "همهٔ سفارش‌ها سفیر دارند. سفارش بعدی همین‌جا می‌آید.")} />
        <OrderList title={T("In progress", "در جریان")} orders={moving} />
      </div>
      <footer className="space-y-2 border-t border-line/70 p-3">
        <button type="button" className="button button-main w-full py-2.5 text-[0.9375rem]" disabled={waiting.length === 0} onClick={desk.dispatch}>
          <Sparkles size={18} aria-hidden />{waiting.length > 0 ? T(`Assign the best couriers (${num(waiting.length)})`, `تخصیص خودکار بهینه‌ترین سفیر (${num(waiting.length)})`) : T("No orders waiting", "سفارشی منتظر نیست")}
        </button>
        <p className="hidden items-center justify-center gap-1.5 text-xs text-muted wide:flex"><MapPinned size={13} aria-hidden />{T("Or drag an order onto a courier", "یا سفارش را بکشید و روی سفیر رها کنید")}</p>
        <label className="flex min-h-8 cursor-pointer items-center justify-center gap-2 text-xs text-soft">
          <input type="checkbox" className="size-4 accent-ink" checked={engine.guard} onChange={(event) => { engine.set({ guard: event.target.checked }); }} />{T("Assign automatically when time is short", "اگر وقت قولی کم شد، خودش بسپارد")}
        </label>
      </footer>
    </div>
  );
}

function OrderList({ title, orders, empty }: { title: string; orders: Order[]; empty?: string }) {
  if (orders.length === 0 && !empty) return null;
  return (
    <section className="mb-3" aria-label={title}>
      <h3 className="sticky top-0 z-1 flex items-center gap-2 bg-panel px-1 py-1.5 text-[0.8125rem] font-semibold text-soft">{title}<span className="text-muted">{num(orders.length)}</span></h3>
      {orders.length === 0 ? <p className="px-1 py-2 text-[0.8125rem] text-muted">{empty}</p> : <ul className="space-y-1.5">{orders.map((order) => <OrderCard key={order.id} order={order} />)}</ul>}
    </section>
  );
}

import { Check, KeyRound, MessageSquareText, Wifi, WifiOff, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { distance } from "../../../core/city.ts";
import { clock, counted, digits, km, minutes, money, num, orderNumber } from "../../../core/text.ts";
import type { Order } from "../../../core/types.ts";
import { useEngine } from "../engine.ts";
import { VEHICLE } from "../look.ts";
import { MiniMap } from "../map/mini-map.tsx";
import { Tabs, VehicleIcon } from "../ui.tsx";
import { T } from "../../../core/lang.ts";

const STEPS = [T("Order confirmed", "تأیید سفارش"), T("Packed at the hub", "بسته‌بندی در انبار"), T("Handed to the courier", "تحویل به سفیر"), T("On the way to you", "در مسیر مقصد"), T("Delivered", "تحویل شد")];

function CustomerSide({ order }: { order: Order }) {
  const engine = useEngine();
  const view = engine.service.customerView(order.id, engine.now);
  const left = view.eta ? (view.eta - engine.now) / 1000 : 0;
  const done = view.status === "delivered" ? 5 : view.status === "on_board" ? (view.stopsBefore === 0 ? 3 : 2) : 1;
  const times = [order.createdAt, null, order.pickedUpAt, null, order.closedAt];
  const gone = view.status === "cancelled" || view.status === "returning" || view.status === "returned";
  const road = view.route && view.place ? view.route.metres - view.place.along : null;
  return (
    <>
      <div className="px-5 pb-3 pt-4">
        <p className="text-xs text-muted">{view.shop}{T(", order ", "، سفارش ")}{orderNumber(view.order)}</p>
        <p className="mt-0.5 text-2xl font-extrabold leading-tight" role="status">
          {gone ? T("This order was canceled", "این سفارش لغو شد") : view.status === "delivered" ? T("Delivered", "تحویل شد") : view.arrived ? T("Your courier is at the door", "سفیر دم در است") : view.status === "on_board" ? T(`${minutes(left)} to delivery`, `${minutes(left)} تا تحویل`) : T("Being prepared", "در حال آماده شدن")}
        </p>
        <p className="mt-1 text-[0.8125rem] text-soft">
          {gone ? T(`The package is going back to the hub.${view.returnFee > 0 ? ` The return fee is ${money(view.returnFee)}.` : ""}`, `بسته به انبار برمی‌گردد.${view.returnFee > 0 ? ` هزینهٔ برگشت ${num(view.returnFee / 10)} تومان است.` : ""}`)
            : view.status === "delivered" ? T(`${clock(view.closedAt!)}, ${view.to.label}`, `ساعت ${clock(view.closedAt!)} در ${view.to.label}`)
              : view.eta ? T(`Around ${clock(view.eta)}${road !== null && !view.arrived ? `, ${km(road)} away` : ""}`, `حدود ساعت ${clock(view.eta)}${road !== null && !view.arrived ? `، ${km(road)} مانده` : ""}`) : T(`By ${clock(view.promisedAt)}`, `تا ساعت ${clock(view.promisedAt)}`)}
        </p>
      </div>
      {view.place && view.courier && !gone && <MiniMap engine={engine} order={order.id} kind={view.courier.kind} />}
      <div className="space-y-3 px-5 py-4">
        {view.courier && !gone && view.status !== "delivered" && (
          <p className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-full bg-raised"><VehicleIcon kind={view.courier.kind} size={20} /></span>
            <span><span className="block font-bold leading-6">{view.courier.name}</span><span className="text-xs text-muted">{VEHICLE[view.courier.kind]}</span></span>
          </p>
        )}
        {view.status === "on_board" && (view.stopsBefore ?? 0) > 0 && <p className="rounded-xl bg-raised px-3 py-2 text-[0.8125rem] leading-6">{T(`The courier has ${counted(view.stopsBefore!, "delivery", "deliveries")} before yours. When it’s your turn, you will see them on the map.`, `سفیر قبل از شما ${num(view.stopsBefore!)} تحویل دیگر دارد. نوبت شما که شد، جای او را روی نقشه می‌بینید.`)}</p>}
        {view.message && <p className="flex gap-2 rounded-xl bg-raised px-3 py-2 text-[0.8125rem] leading-6"><MessageSquareText size={16} aria-hidden className="mt-1 flex-none text-muted" />{view.message.text}</p>}
        {view.code && (
          <div className="rounded-2xl border border-line bg-panel p-3 text-center">
            <p className="text-[0.8125rem] text-soft">{T("Give this code to the courier only at your door", "کد تحویل را فقط دم در به سفیر بگویید")}</p>
            <p className="mt-1 flex justify-center gap-2" dir="ltr" aria-label={T(`Delivery code ${digits(view.code)}`, `کد تحویل ${digits(view.code)}`)}>{[...view.code].map((digit, i) => <span key={i} aria-hidden className="grid h-12 w-10 place-items-center rounded-xl bg-raised text-2xl font-extrabold">{digits(digit)}</span>)}</p>
          </div>
        )}
        {!gone && (
          <ol className="pt-1">
            {STEPS.map((step, i) => {
              const passed = i < done || done === 5;
              const current = i === done && done < 5;
              return (
                <li key={step} aria-current={current ? "step" : undefined} className="relative flex gap-3 pb-3.5 last:pb-0">
                  {i < 4 && <span aria-hidden className={`absolute start-[9px] top-5 h-full w-0.5 ${i < done ? "bg-[#0f8a5f]" : "bg-line"}`} />}
                  <span aria-hidden className={`z-1 grid size-5 flex-none place-items-center rounded-full ${passed ? "bg-[#0f8a5f] text-white" : current ? "border-[5px] border-[#1f6fe0] bg-white" : "border-2 border-line bg-white"}`}>{passed && <Check size={13} strokeWidth={3} />}</span>
                  <span className={`text-[0.8125rem] leading-5 ${current ? "font-bold" : passed ? "" : "text-muted"}`}>{step}</span>
                  {times[i] && passed && <span className="ms-auto text-xs text-muted">{clock(times[i])}</span>}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </>
  );
}

interface Result {
  tone: "good" | "bad" | "info";
  text: string;
}

function CourierSide({ order }: { order: Order }) {
  const engine = useEngine();
  const [code, setCode] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const tries = useRef(0);
  const phone = order.courier ? engine.world.phones.get(order.courier) : undefined;
  if (!phone) return <p className="p-5 text-soft">{T("This order has no courier yet.", "این سفارش هنوز سفیر ندارد.")}</p>;
  const metres = distance(phone.lng, phone.lat, order.to.lng, order.to.lat);
  const position = phone.stops.findIndex((stop) => stop.kind === "drop" && stop.orders[0] === order.id);
  const deliver = () => {
    tries.current += 1;
    const input = { order: order.id, courier: phone.id, code: code === "" ? null : code, lng: phone.lng, lat: phone.lat, accuracy: 9, key: `${order.id}-phone-${String(tries.current)}-${String(engine.now)}` };
    const send = () => {
      const answer = engine.service.deliver(input, engine.now);
      setResult(answer.ok ? { tone: "good", text: answer.flagged ? T("Delivery recorded. A manager will review it because you were far from the address.", "تحویل ثبت شد. چون دور از مقصد بودید، مدیر آن را بررسی می‌کند.") : T("Delivery recorded.", "تحویل ثبت شد.") } : { tone: "bad", text: answer.reason });
    };
    setCode("");
    if (phone.online) send();
    else {
      phone.actions.push(send);
      setResult({ tone: "info", text: T("You are offline. The delivery was saved and will be sent when the signal returns.", "اینترنت ندارید. تحویل ذخیره شد و با برگشتن آنتن فرستاده می‌شود.") });
    }
  };
  const connect = () => {
    engine.world.connect(phone, !phone.online);
    engine.publish();
  };
  return (
    <div className="space-y-4 p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-raised"><VehicleIcon kind={phone.profile.kind} size={20} /></span>
        <p className="font-bold leading-5">{phone.profile.name}<span className="block text-xs font-normal text-muted">{T("Battery", "باتری")} {num(phone.battery)}{T("%", "٪")}</span></p>
        <button type="button" aria-pressed={!phone.online} className={`button ms-auto ${phone.online ? "button-quiet" : "bg-[#a13500] text-white"}`} onClick={connect}>{phone.online ? <><Wifi size={16} aria-hidden />{T("Go offline", "قطع کردن اینترنت")}</> : <><WifiOff size={16} aria-hidden />{T("Go online", "وصل کردن اینترنت")}</>}</button>
      </div>
      <div className="rounded-2xl border border-line bg-panel p-4">
        <p className="text-xs text-muted">{position > 0 ? T(`${counted(position, "more stop")} before this address`, `${num(position)} توقف دیگر تا این مقصد`) : T("Next address", "مقصد بعدی")}</p>
        <p className="mt-0.5 text-lg font-bold leading-7">{order.to.label}</p>
        <p className="text-[0.8125rem] text-soft">{T(`${order.customer}, ${counted(order.units, "unit")}`, `${order.customer}، ${num(order.units)} واحد بار`)}</p>
        <p className="mt-2 text-[0.8125rem] font-semibold">{metres < 60 ? T("You have arrived", "به مقصد رسیده‌اید") : T(`${km(metres)} to the door`, `${km(metres)} تا در خانه`)}</p>
      </div>
      {order.status === "on_board" ? (
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); deliver(); }}>
          <label htmlFor="code" className="font-semibold">{T("Customer’s code", "کد مشتری")}</label>
          <div className="flex gap-2">
            <input id="code" dir="ltr" inputMode="numeric" autoComplete="off" maxLength={4} placeholder={T("4 digits", "۴ رقم")} value={digits(code)} className="field !min-h-12 text-center text-xl font-bold tracking-[0.4em] placeholder:text-sm placeholder:font-normal placeholder:tracking-normal" onChange={(event) => { setCode(event.target.value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/\D/g, "")); }} />
            <button type="submit" className="button flex-none bg-[#0f7a55] px-5 text-white"><KeyRound size={16} aria-hidden />{T("Confirm delivery", "ثبت تحویل")}</button>
          </div>
          <p className="text-xs leading-5 text-muted">{T("To try it, read the code from the customer’s phone. A wrong code or a delivery far from the address is not accepted.", "برای امتحان، کد را از گوشی مشتری بخوانید. کد اشتباه یا تحویل دور از مقصد پذیرفته نمی‌شود.")}</p>
        </form>
      ) : <p className="rounded-xl bg-raised px-3 py-2">{order.status === "delivered" ? T(`Delivered at ${clock(order.closedAt!)}.`, `ساعت ${clock(order.closedAt!)} تحویل شد.`) : T("This order is no longer out for delivery.", "این سفارش دیگر برای تحویل نیست.")}</p>}
      <p role="status" className={`rounded-xl px-3 py-2 text-[0.8125rem] leading-6 empty:hidden ${result?.tone === "good" ? "bg-[#d9f3e7] text-[#0a5038]" : result?.tone === "bad" ? "bg-[#fde3e5] text-[#8c1420]" : "bg-[#fff0d6] text-[#6b4300]"}`}>{result?.text}</p>
    </div>
  );
}

/** Two phones for one order: what the customer sees, and what the courier holds. */
export function PhoneDrawer({ order, side, onSide, onClose }: { order: Order; side: "customer" | "courier"; onSide: (side: "customer" | "courier") => void; onClose: () => void }) {
  const engine = useEngine();
  const box = useRef<HTMLElement>(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  // While somebody holds the courier's phone, the courier waits at the door for the code.
  useEffect(() => {
    if (side !== "courier" || !order.courier) return;
    const phone = engine.world.phones.get(order.courier);
    if (!phone) return;
    const before = phone.manual;
    phone.manual = true;
    return () => {
      phone.manual = before;
      if (!phone.online) engine.world.connect(phone, true);
    };
  }, [engine, order.courier, side]);
  return (
    <aside ref={box} tabIndex={-1} aria-label={T(`Phone, order ${orderNumber(order.id)}`, `گوشی، سفارش ${orderNumber(order.id)}`)} className="rise glass absolute z-30 flex flex-col outline-none max-side:inset-0 max-side:rounded-none side:bottom-3 side:end-3 side:top-17 side:w-92" onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <header className="flex items-center gap-2 p-3">
        <Tabs items={[{ id: "customer", label: T("Customer’s phone", "گوشی مشتری") }, { id: "courier", label: T("Courier’s phone", "گوشی سفیر") }]} value={side} onChange={onSide} label={T("Which phone", "کدام گوشی")} prefix="phone" />
        <button type="button" className="icon-button ms-auto" aria-label={T("Close", "بستن")} onClick={onClose}><X size={18} aria-hidden /></button>
      </header>
      <div className="mx-auto mb-3 min-h-0 w-[min(100%-1.5rem,22rem)] flex-1 overflow-hidden rounded-[34px] border-[7px] border-[#05090f] bg-white shadow-2xl">
        <div id="phone-panel" role="tabpanel" aria-labelledby={`phone-tab-${side}`} className="daylight no-bar h-full overflow-y-auto overscroll-contain">
          <p className="flex justify-between px-5 pt-2 text-xs font-semibold text-soft" aria-hidden><span>{clock(engine.now)}</span><span className="h-4 w-18 rounded-full bg-[#05090f]" /><span>{num(Math.max(engine.world.phones.get(order.courier ?? "")?.battery ?? 80, 1))}{T("%", "٪")}</span></p>
          {side === "customer" ? <CustomerSide order={order} /> : <CourierSide key={order.id} order={order} />}
        </div>
      </div>
    </aside>
  );
}

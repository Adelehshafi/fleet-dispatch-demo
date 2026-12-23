import { useState } from "react";
import type { Courier } from "../../../core/service.ts";
import { clock, minutes, orderNumber } from "../../../core/text.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { TONE, isLate, stateOf } from "../look.ts";
import { toned } from "../ui.tsx";
import { T } from "../../../core/lang.ts";

const PAST = 5 * 60_000;
const QUARTER = 15 * 60_000;

/**
 * One line for every courier, from now into the next two hours, in the direction the text runs.
 * A mark shows each promised time; for the chosen courier a line shows how much time is left until it.
 */
export function PlanPanel({ hours = 2 }: { hours?: number }) {
  const engine = useEngine();
  const span = hours * 3_600_000;
  const from = engine.now - PAST;
  const place = (at: number) => `${String(Math.min(Math.max((at - from) / span, 0), 1) * 100)}%`;
  const ticks: number[] = [];
  for (let at = Math.ceil(from / QUARTER) * QUARTER; at < from + span; at += QUARTER) ticks.push(at);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2">
        <div className="relative">
          <div className="sticky top-0 z-4 flex h-6 bg-panel text-xs text-muted">
            <span className="w-24 flex-none" />
            <div className="relative flex-1 overflow-hidden" aria-hidden>
              {ticks.map((at) => <span key={at} className={`absolute whitespace-nowrap ltr:-translate-x-1/2 rtl:translate-x-1/2 ${(at / QUARTER) % 2 === 0 ? "" : "max-side:hidden"}`} style={{ insetInlineStart: place(at) }}>{clock(at)}</span>)}
            </div>
          </div>
          <div aria-hidden className="pointer-events-none absolute inset-y-6 end-0 start-24">
            {ticks.map((at) => <span key={at} className="absolute inset-y-0 w-px bg-line/50" style={{ insetInlineStart: place(at) }} />)}
            <span className="absolute inset-y-0 z-3 w-px bg-ink" style={{ insetInlineStart: place(engine.now) }} />
          </div>
          <ul>{engine.couriers().map((courier) => <Row key={courier.profile.id} courier={courier} place={place} end={from + span} />)}</ul>
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line/60 px-4 py-1.5 text-xs text-soft">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-[3px] bg-assigned" />{T("Pickup", "گرفتن بسته")}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-[3px] bg-route" />{T("Delivery", "تحویل")}</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-soft" />{T("Promised time", "وقت قول")}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-[3px] bg-late" />{T("Running late", "دیر می‌رسد")}</span>
      </p>
    </div>
  );
}

function Row({ courier, place, end }: { courier: Courier; place: (at: number) => string; end: number }) {
  const engine = useEngine();
  const desk = useDesk();
  const [over, setOver] = useState<number | null>(null);
  const chosen = desk.selection.courier === courier.profile.id;
  const state = stateOf(engine, courier);
  const last = courier.stops.length - 1;
  const finish = last >= 0 ? (courier.etas[last] ?? engine.now) + courier.stops[last]!.service * 1000 : engine.now;
  const width = (a: number, b: number) => `calc(${place(b)} - ${place(a)})`;
  return (
    <li className={`relative flex h-6.5 items-center rounded-lg ${chosen ? "bg-raised" : "hover:bg-raised/50"}`}>
      <button type="button" className="flex h-full w-24 flex-none items-center gap-1.5 ps-1 text-start text-xs" aria-pressed={chosen} onClick={() => { desk.show(chosen ? { courier: null, order: null } : { courier: courier.profile.id, order: null }); }}>
        <span className="size-1.5 flex-none rounded-full" style={{ background: TONE[state.tone] }} /><span className="truncate">{courier.profile.name}</span>
      </button>
      <div className="relative h-full flex-1">
        {last >= 0 && <span aria-hidden className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded bg-line" style={{ insetInlineStart: place(engine.now), width: width(engine.now, finish) }} />}
        {courier.stops.map((stop, i) => {
          const at = courier.etas[i] ?? engine.now;
          if (at > end) return null;
          const order = stop.kind === "drop" ? engine.service.orders.get(stop.orders[0]!)! : null;
          const late = order !== null && isLate(order);
          const color = late || stop.kind === "return" ? TONE.late : stop.kind === "pickup" ? TONE.assigned : TONE.route;
          const what = order ? T(`Order ${orderNumber(order.id)}, ${stop.label}`, `سفارش ${orderNumber(order.id)}، ${stop.label}`) : T(`${stop.kind === "return" ? "Return to" : "Pick up at"} ${stop.label}`, `${stop.kind === "return" ? "برگشت به" : "گرفتن بسته از"} ${stop.label}`);
          const when = order ? T(`arrives ${clock(at)}, promised by ${clock(order.promisedAt)}${late ? `, ${minutes((at - order.promisedAt) / 1000)} late` : ""}`, `می‌رسد ${clock(at)}، قول ${clock(order.promisedAt)}${late ? `، ${minutes((at - order.promisedAt) / 1000)} دیر` : ""}`) : T(`arrives ${clock(at)}`, `می‌رسد ${clock(at)}`);
          return (
            <span key={`${stop.kind}${stop.orders.join()}`} style={toned(color)}>
              {order && (over === i || desk.selection.order === order.id || chosen) && (
                <span aria-hidden className="absolute top-1/2 h-px -translate-y-1/2" style={{ background: color, insetInlineStart: place(Math.min(at, order.promisedAt)), width: width(Math.min(at, order.promisedAt), Math.max(at, order.promisedAt)) }} />
              )}
              {order && order.promisedAt < end && <span aria-hidden className={`absolute top-1/2 h-3 w-0.5 -translate-y-1/2 rounded ${over === i || chosen || late ? "bg-ink" : "bg-muted/50"}`} style={{ insetInlineStart: place(order.promisedAt) }} />}
              <button
                type="button" aria-label={T(`${what}, ${when}`, `${what}، ${when}`)}
                className={`absolute top-1/2 z-2 h-3.5 min-w-2 -translate-y-1/2 rounded-[4px] outline-offset-1 after:absolute after:-inset-1.5 ${desk.selection.order !== null && order?.id === desk.selection.order ? "ring-2 ring-ink" : ""}`}
                style={{ background: "var(--tone)", insetInlineStart: place(at), width: width(at, at + stop.service * 1000) }}
                onPointerEnter={() => { setOver(i); }} onPointerLeave={() => { setOver(null); }} onFocus={() => { setOver(i); }} onBlur={() => { setOver(null); }}
                onClick={() => { desk.show({ courier: courier.profile.id, order: order?.id ?? null }); }}
              />
              {over === i && (
                <span role="presentation" className="pointer-events-none absolute bottom-full z-6 mb-0.5 w-max max-w-64 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs leading-5 shadow-xl" style={{ insetInlineStart: `min(${place(at)}, calc(100% - 15rem))` }}>
                  <span className="block font-semibold">{what}</span><span className={late ? "text-late" : "text-soft"}>{when}</span>
                </span>
              )}
            </span>
          );
        })}
      </div>
    </li>
  );
}

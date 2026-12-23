import { Box, Crosshair, Flame, Layers as LayersIcon, Minus, Mountain, Plus, Radar, TrafficCone, Warehouse } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Courier } from "../../../core/service.ts";
import { counted, km, num } from "../../../core/text.ts";
import { useDesk } from "../desk.ts";
import { useEngine } from "../engine.ts";
import { TONE, VEHICLE, hubName, stateOf } from "../look.ts";
import { VehicleIcon, toned } from "../ui.tsx";
import { FleetMap, endOf, hasWebGl, type Layers, type Padding } from "./fleet-map.ts";
import { T } from "../../../core/lang.ts";

function Tip({ courier }: { courier: Courier }) {
  const engine = useEngine();
  const place = courier.tracker.estimate(engine.now);
  const state = stateOf(engine, courier);
  const parcels = engine.service.onBoard(courier).length;
  return (
    <div className="tip rise" role="presentation">
      <p className="text-sm font-bold">{courier.profile.name}</p>
      <p className="flex items-center gap-2 text-xs text-soft"><span className="dot" style={toned(TONE[state.tone])} />{state.text}</p>
      <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-4 text-xs leading-6 text-soft">
        <dt>{T("Vehicle", "خودرو")}</dt><dd className="text-ink">{VEHICLE[courier.profile.kind]}</dd>
        <dt>{T("Speed", "سرعت")}</dt><dd className="text-ink">{place.speed > 0.5 ? T(`${num(place.speed * 3.6)} km/h`, `${num(place.speed * 3.6)} کیلومتر بر ساعت`) : T("Stopped", "ایستاده")}</dd>
        <dt>{T("Phone battery", "باتری گوشی")}</dt><dd className="text-ink">{num(courier.battery)}{T("%", "٪")}</dd>
        <dt>{T("Fuel", "سوخت")}</dt><dd className="text-ink">{num(courier.fuel)}{T("%", "٪")}</dd>
        <dt>{T("Packages", "بسته")}</dt><dd className="text-ink">{parcels > 0 ? T(`${counted(parcels, "package")} on board`, `${num(parcels)} بسته در خودرو`) : T("None", "بدون بسته")}</dd>
        {courier.signal === "estimated" && <><dt>{T("Possible error", "خطای احتمالی")}</dt><dd className="text-late">{T("up to", "تا")} {km(place.radius)}</dd></>}
      </dl>
    </div>
  );
}

function Vehicle({ courier }: { courier: Courier }) {
  const engine = useEngine();
  const desk = useDesk();
  const [open, setOpen] = useState(false);
  const { id, name, kind } = courier.profile;
  const state = stateOf(engine, courier);
  const chosen = desk.selection.courier === id;
  const moving = courier.tracker.route !== null && courier.arrivedAt === null;
  return (
    <>
      <button
        type="button" data-courier={id} data-signal={courier.signal} aria-pressed={chosen} aria-label={T(`${name}, ${VEHICLE[kind]}, ${state.text}`, `${name}، ${VEHICLE[kind]}، ${state.text}`)}
        className={`vehicle ${desk.dragging?.over === id ? "is-target" : ""}`} style={{ ...toned(TONE[state.tone]), ...({ "--moving": moving ? 1 : 0 } as React.CSSProperties) }}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") setOpen(true); }} onPointerLeave={() => { setOpen(false); }} onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setOpen(true); }} onBlur={() => { setOpen(false); }}
        onClick={() => { desk.pick({ courier: chosen ? null : id, order: null }); }}
      >
        {(state.tone === "urgent" || chosen) && <span className="pulse" />}
        <span className="vehicle-nose" />
        <VehicleIcon kind={kind} size={18} strokeWidth={2} />
        {state.tone === "urgent" && <span className="vehicle-alert" aria-hidden>!</span>}
      </button>
      {chosen && !open && <span aria-hidden className="absolute start-1/2 top-full mt-2 whitespace-nowrap ltr:-translate-x-1/2 rtl:translate-x-1/2 rounded-lg bg-ink px-2 text-xs font-bold leading-5 text-night">{name}</span>}
      {open && !desk.dragging && <Tip courier={courier} />}
    </>
  );
}

function HubMark({ id }: { id: string }) {
  const engine = useEngine();
  const hub = engine.service.hub(id);
  const waiting = engine.orders().filter((order) => order.hub === id && order.status === "waiting").length;
  return (
    <div className="flex -translate-y-6 flex-col items-center gap-1">
      <span className="flex items-center gap-1.5 rounded-lg border border-assigned/60 bg-panel/90 px-2 py-0.5 text-xs font-bold text-ink">
        <Warehouse aria-hidden size={14} className="text-assigned" />{hubName(hub)}
        {waiting > 0 && <span className="rounded-md bg-ink px-1.5 leading-5 text-night" title={T("Orders waiting for a courier", "سفارش منتظر سفیر")}>{num(waiting)}</span>}
      </span>
      <span className="size-1.5 rounded-full bg-assigned" />
    </div>
  );
}

const LAYERS: { id: keyof Layers; label: string; icon: typeof Flame }[] = [
  { id: "heat", label: T("Order density", "تراکم سفارش‌ها"), icon: Flame },
  { id: "traffic", label: T("Traffic", "ترافیک"), icon: TrafficCone },
  { id: "fences", label: T("Hub areas", "محدودهٔ انبارها"), icon: Radar },
];

/** `roomy` is false when an open panel leaves too little height for the layer buttons. */
export function MapView({ padding, roomy, onReady, picking, onPlace }: { padding: Padding; roomy: boolean; onReady: (map: FleetMap | null) => void; picking: boolean; onPlace: (lng: number, lat: number) => void }) {
  const engine = useEngine();
  const desk = useDesk();
  const box = useRef<HTMLDivElement>(null);
  const [fleet, setFleet] = useState<FleetMap | null>(null);
  const [supported] = useState(hasWebGl);
  const [drawn, setDrawn] = useState(false);
  const [, redraw] = useState(0);
  const [following, setFollowing] = useState(false);
  const [layers, setLayers] = useState<Layers>({ heat: false, fences: true, traffic: false });
  const latest = useRef({ desk, picking, onPlace, padding });
  useEffect(() => { latest.current = { desk, picking, onPlace, padding }; });

  useEffect(() => {
    if (!supported) return;
    const map = new FleetMap(engine, box.current!, (selection, at) => {
      if (latest.current.picking) latest.current.onPlace(at.lng, at.lat);
      else latest.current.desk.pick(selection);
    }, () => { map.overview(0); setDrawn(true); });
    map.onFollow = (courier) => { setFollowing(courier !== null); };
    map.setPadding(latest.current.padding);
    const stop = engine.onFrame((now) => { if (map.frame(now)) redraw((count) => count + 1); });
    setFleet(map);
    onReady(map);
    return () => {
      stop();
      map.destroy();
      onReady(null);
    };
  }, [engine, supported, onReady]);

  useEffect(() => { fleet?.setPadding(padding); }, [fleet, padding]);
  useEffect(() => { fleet?.select(desk.selection); }, [fleet, desk.selection]);
  useEffect(() => { fleet?.show(layers); }, [fleet, layers]);
  useEffect(() => { if (fleet) fleet.map.getCanvas().style.cursor = picking ? "crosshair" : ""; }, [fleet, picking]);

  const run = engine.theatre.run;
  fleet?.setMarks(run?.marks ?? []);
  const chosen = desk.selection.courier;
  const markTone = { frozen: TONE.urgent, straight: TONE.late, truth: "#ffffff", press: TONE.urgent, stray: TONE.urgent, closed: TONE.urgent };

  if (!supported) {
    return (
      <div className="absolute inset-0 grid place-content-center px-6 text-center text-soft">
        <p className="max-w-sm">{T("Your browser can’t draw the map because WebGL is turned off. The lists of orders and couriers still work.", "مرورگر شما نمی‌تواند نقشه را بکشد، چون WebGL در آن خاموش است. فهرست سفارش‌ها و سفیرها کامل کار می‌کند.")}</p>
      </div>
    );
  }
  return (
    <section aria-label={T("Live fleet map", "نقشهٔ زندهٔ ناوگان")} className="absolute inset-0">
      {/* MapLibre puts its own class on its box, so React only changes the one around it. */}
      <div className={`absolute inset-0 transition-opacity duration-500 ${drawn ? "" : "opacity-0"}`}><div ref={box} className="h-full" /></div>
      {!drawn && <p role="status" className="absolute inset-0 grid place-content-center text-soft">{T("Drawing the map of Tehran…", "نقشهٔ تهران کشیده می‌شود…")}</p>}
      {fleet && engine.couriers().map((courier) => {
        const spot = fleet.courierSpots.get(courier.profile.id);
        return spot && createPortal(<Vehicle courier={courier} />, spot, courier.profile.id);
      })}
      {fleet && engine.service.hubs.map((hub) => createPortal(<HubMark id={hub.id} />, fleet.hubSpots.get(hub.id)!, hub.id))}
      {fleet && run?.marks.map((mark, i) => fleet.markSpots[i] && createPortal(<div className="relative" style={toned(markTone[mark.kind])}><div className="mark" /><span className="mark-label">{mark.label}</span></div>, fleet.markSpots[i], `${mark.kind}${String(i)}`))}

      <div className="pointer-events-none absolute flex flex-col items-start gap-2 transition-[top,inset] duration-300" style={{ top: padding.top + 12, insetInlineEnd: endOf(padding) + 12 }}>
        <div className="glass pointer-events-auto flex flex-col p-1" role="group" aria-label={T("Map view", "نمای نقشه")}>
          <button type="button" className="icon-button max-side:hidden" aria-label={T("Zoom in", "نزدیک‌تر")} onClick={() => { fleet?.zoom(1); }}><Plus size={18} aria-hidden /></button>
          <button type="button" className="icon-button max-side:hidden" aria-label={T("Zoom out", "دورتر")} onClick={() => { fleet?.zoom(-1); }}><Minus size={18} aria-hidden /></button>
          <button type="button" className="icon-button" aria-label={T("Show all hubs", "همهٔ انبارها")} title={T("Show all hubs", "همهٔ انبارها")} onClick={() => { fleet?.overview(); }}><Box size={18} aria-hidden /></button>
          <button type="button" className="icon-button max-side:hidden" aria-label={T("Tilt or flatten the map", "نمای کج یا صاف")} title={T("Tilt or flatten the map", "نمای کج یا صاف")} onClick={() => { fleet?.tilt(); }}><Mountain size={18} aria-hidden /></button>
          {chosen && (
            <button type="button" className="icon-button aria-pressed:bg-raised aria-pressed:text-route" aria-pressed={following} aria-label={T("Follow the courier", "دنبال کردن سفیر")} title={T("Follow the courier", "دنبال کردن سفیر")} onClick={() => { fleet?.follow(following ? null : chosen); }}>
              <Crosshair size={18} aria-hidden />
            </button>
          )}
        </div>
        <div className={`glass pointer-events-auto flex flex-col p-1 ${roomy ? "" : "wide:hidden"}`} role="group" aria-label={T("Map layers", "لایه‌های نقشه")}>
          <span className="grid h-6 place-items-center text-muted max-side:hidden"><LayersIcon size={14} aria-hidden /></span>
          {LAYERS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className={`icon-button aria-pressed:bg-raised aria-pressed:text-ink ${id === "fences" ? "max-side:hidden" : ""}`} aria-pressed={layers[id]} aria-label={label} title={label} onClick={() => { setLayers({ ...layers, [id]: !layers[id] }); }}>
              <Icon size={18} aria-hidden />
            </button>
          ))}
        </div>
      </div>
      {layers.traffic && (
        <p className="glass pointer-events-none absolute flex gap-3 px-3 py-1 text-xs text-soft" style={{ top: padding.top + 12, insetInlineEnd: endOf(padding) + 64 }}>
          {[["#2f9e78", T("Clear", "روان")], ["#d99a3c", T("Slow", "کند")], ["#d8505f", T("Heavy", "سنگین")]].map(([color, text]) => <span key={text} className="flex items-center gap-1.5"><span className="h-1 w-4 rounded" style={{ background: color }} />{text}</span>)}
        </p>
      )}
      {layers.heat && !layers.traffic && (
        <p className="glass pointer-events-none absolute flex items-center gap-2 px-3 py-1 text-xs text-soft" style={{ top: padding.top + 12, insetInlineEnd: endOf(padding) + 64 }}>
          {T("Fewer orders", "سفارش کمتر")}<span className="h-1.5 w-20 rounded" style={{ background: `linear-gradient(to ${T("right", "left")}, #23407c, #6a4fb0, #e0617c, #ffc56b)` }} />{T("More", "بیشتر")}
        </p>
      )}
      <span className="sr-only" aria-live="polite">{chosen ? T(`${engine.service.couriers.get(chosen)?.profile.name ?? ""} selected`, `${engine.service.couriers.get(chosen)?.profile.name ?? ""} انتخاب شد`) : ""}</span>
    </section>
  );
}

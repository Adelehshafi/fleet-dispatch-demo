import { Map as MapLibre, Marker, type GeoJSONSource } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { distance } from "../../../core/city.ts";
import type { Route, VehicleKind } from "../../../core/network.ts";
import type { Engine } from "../engine.ts";
import { VehicleIcon } from "../ui.tsx";
import { baseStyle, type BaseData } from "./base.ts";
import { hasWebGl, prepareWorker, restOf, sharedBase } from "./fleet-map.ts";
import { T } from "../../../core/lang.ts";

const REACH = 5200;

/** Only the part of the city around this trip; the phone does not need the rest. */
function around(data: BaseData, lng: number, lat: number): BaseData {
  const first = (geometry: GeoJSON.Geometry): number[] => {
    let value: unknown = (geometry as { coordinates: unknown }).coordinates;
    while (Array.isArray(value) && Array.isArray(value[0])) value = value[0];
    return value as number[];
  };
  const near = (collection: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection => ({ ...collection, features: collection.features.filter((feature) => { const [x, y] = first(feature.geometry); return distance(lng, lat, x!, y!) < REACH; }) });
  const none: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  return { roads: near(data.roads), greens: data.greens, outskirts: none, quarters: near(data.quarters) };
}

export function MiniMap({ engine, order, kind }: { engine: Engine; order: string; kind: VehicleKind }) {
  const box = useRef<HTMLDivElement>(null);
  const [rider] = useState(() => document.createElement("div"));
  const [works] = useState(hasWebGl);
  useEffect(() => {
    if (!works) return;
    prepareWorker();
    const view = () => engine.service.customerView(order, engine.now);
    const start = view();
    const from = start.place ?? start.to;
    const map = new MapLibre({ container: box.current!, style: baseStyle("day", around(sharedBase(engine), (from.lng + start.to.lng) / 2, (from.lat + start.to.lat) / 2)), center: [start.to.lng, start.to.lat], zoom: 13.5, interactive: false, attributionControl: false, fadeDuration: 0 });
    map.getCanvas().setAttribute("aria-hidden", "true");
    map.getCanvas().removeAttribute("tabindex");
    const home = document.createElement("div");
    home.innerHTML = '<svg width="34" height="42" viewBox="0 0 34 42" aria-hidden="true"><path d="M17 41C8 29 3 23 3 16a14 14 0 1 1 28 0c0 7-5 13-14 25Z" fill="#17233b"/><path d="m10 17 7-6 7 6v7h-5v-4h-4v4h-5Z" fill="#fff"/></svg>';
    const marks = [new Marker({ element: home, anchor: "bottom" }).setLngLat([start.to.lng, start.to.lat]).addTo(map), new Marker({ element: rider }).setLngLat([from.lng, from.lat]).addTo(map)];
    [home, rider].forEach((element) => { ["aria-label", "role", "tabindex"].forEach((name) => { element.removeAttribute(name); }); });
    let ready = false;
    let framedAt = 0;
    let drawnAt = 0;
    let route: Route | null = null;
    let [lng, lat] = [from.lng, from.lat];
    const frame = (time: number) => {
      const now = view();
      if (!now.place) return;
      ({ route } = now);
      lng += (now.place.lng - lng) * 0.15;
      lat += (now.place.lat - lat) * 0.15;
      marks[1]!.setLngLat([lng, lat]);
      if (!ready || time - drawnAt < 250) return;
      drawnAt = time;
      if (route) map.getSource<GeoJSONSource>("way")!.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: restOf(route, now.place.along, [lng, lat]) } });
      if (time - framedAt < 1200) return;
      framedAt = time;
      map.fitBounds([[Math.min(lng, now.to.lng), Math.min(lat, now.to.lat)], [Math.max(lng, now.to.lng), Math.max(lat, now.to.lat)]], { padding: { top: 56, bottom: 34, left: 40, right: 40 }, maxZoom: 15.6, duration: framedAt === time && drawnAt === 0 ? 0 : 1150, easing: (t) => t });
    };
    map.on("load", () => {
      map.addSource("way", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      const layout = { "line-cap": "round", "line-join": "round" } as const;
      map.addLayer({ id: "way-edge", type: "line", source: "way", layout, paint: { "line-color": "#ffffff", "line-width": 8 } }, "street-names");
      map.addLayer({ id: "way", type: "line", source: "way", layout, paint: { "line-color": "#1f6fe0", "line-width": 4.5 } }, "street-names");
      ready = true;
    });
    const stop = engine.onFrame(frame);
    return () => {
      stop();
      map.remove();
    };
  }, [engine, order, rider, works]);
  if (!works) return null;
  return (
    <div className="relative h-56 overflow-hidden bg-[#f3f5f9]" role="img" aria-label={T("The courier’s position and route to you", "جای سفیر و مسیر او تا شما")}>
      <div ref={box} className="h-full" />
      {createPortal(<span className="grid size-10 place-items-center rounded-full border-3 border-white bg-[#1f6fe0] text-white shadow-lg"><VehicleIcon kind={kind} size={20} /></span>, rider)}
      <span className="absolute bottom-0.5 end-2 rounded bg-white/80 px-1 text-[0.625rem] leading-4 text-[#3d4c69]">{T("© OpenStreetMap contributors", "© مشارکت‌کنندگان OpenStreetMap")}</span>
    </div>
  );
}

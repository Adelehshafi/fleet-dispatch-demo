import { Map as MapLibre, Marker, setWorkerUrl, type ExpressionSpecification, type GeoJSONSource } from "maplibre-gl";
import workerCode from "maplibre-gl/dist/maplibre-gl-worker.mjs?raw";
import { T } from "../../../core/lang.ts";
import type { DispatchReport } from "../../../core/service.ts";
import type { Route } from "../../../core/network.ts";
import type { Mark } from "../../../sim/scenarios.ts";
import type { Engine } from "../engine.ts";
import { PRIORITY, TONE, isLate, isOpen, stateOf } from "../look.ts";
import { baseData, baseStyle, trafficData, type BaseData } from "./base.ts";

export interface Selection {
  courier: string | null;
  order: string | null;
}

export interface Layers {
  heat: boolean;
  fences: boolean;
  traffic: boolean;
}

export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Panels follow the direction of the text, the map does not: `start` is the right side in Persian. */
export const sides = (start: number, end: number): Pick<Padding, "left" | "right"> => T({ left: start, right: end }, { right: start, left: end });
export const endOf = (padding: Padding): number => T(padding.right, padding.left);

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

let workerReady = false;
/** The map library works in a second thread; its code travels inside this page. */
export function prepareWorker(): void {
  if (workerReady) return;
  setWorkerUrl(URL.createObjectURL(new Blob([workerCode], { type: "text/javascript" })));
  workerReady = true;
}

export function circle(lng: number, lat: number, metres: number): number[][] {
  return Array.from({ length: 49 }, (_, i) => {
    const angle = (i / 48) * Math.PI * 2;
    return [lng + (Math.cos(angle) * metres) / (111_320 * Math.cos((lat * Math.PI) / 180)), lat + (Math.sin(angle) * metres) / 110_950];
  });
}

export function restOf(route: Route, along: number, here: [number, number]): number[][] {
  const line: number[][] = [here];
  for (let i = 0; i < route.metresAt.length; i += 1) if (route.metresAt[i]! > along) line.push([route.line[i * 2]!, route.line[i * 2 + 1]!]);
  if (line.length === 1) line.push(here);
  return line;
}

const feature = (geometry: GeoJSON.Geometry, properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: "Feature", properties, geometry });

let shared: BaseData | null = null;
export const sharedBase = (engine: Engine): BaseData => (shared ??= baseData(engine.city));

export function hasWebGl(): boolean {
  const context = document.createElement("canvas").getContext("webgl2");
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return context !== null;
}

/** The big map. React gives it wishes; it draws every frame by itself. */
export class FleetMap {
  readonly map: MapLibre;
  readonly courierSpots = new Map<string, HTMLElement>();
  readonly hubSpots = new Map<string, HTMLElement>();
  readonly markSpots: HTMLElement[] = [];
  following: string | null = null;
  onFollow: (courier: string | null) => void = () => undefined;
  private flyingUntil = 0;
  private readonly engine: Engine;
  private readonly markers = new Map<string, { marker: Marker; lng: number; lat: number }>();
  private readonly marks: Marker[] = [];
  private selection: Selection = { courier: null, order: null };
  private layers: Layers = { heat: false, fences: true, traffic: false };
  private trafficVersion = -1;
  private loaded = false;
  private last = 0;
  private drawnAt = 0;
  private plan: { from: number; until: number } | null = null;
  private padding: Padding = { top: 0, right: 0, bottom: 0, left: 0 };

  constructor(engine: Engine, container: HTMLElement, pick: (selection: Selection, at: { lng: number; lat: number }) => void, ready: () => void) {
    prepareWorker();
    this.engine = engine;
    this.map = new MapLibre({
      container, style: baseStyle("night", sharedBase(engine)), center: [51.4065, 35.752], zoom: 11.6, pitch: 38, minZoom: 9.6, maxZoom: 17.5,
      maxBounds: [[50.7, 35.35], [52.1, 36.1]], attributionControl: false, maxPitch: 60, fadeDuration: 150, dragRotate: true,
      locale: { "Map.Title": T("Fleet map", "نقشهٔ ناوگان"), "Marker.Title": T("Map marker", "نشان نقشه") },
    });
    this.map.touchPitch.enable();
    this.map.on("load", () => {
      this.addLayers();
      this.loaded = true;
      ready();
    });
    const stop = () => { this.follow(null); };
    this.map.on("dragstart", stop);
    this.map.on("wheel", stop);
    this.map.on("click", (event) => {
      const [hit] = this.loaded ? this.map.queryRenderedFeatures([[event.point.x - 8, event.point.y - 8], [event.point.x + 8, event.point.y + 8]], { layers: ["drops"] }) : [];
      const id = hit?.properties.id as string | undefined;
      pick(id ? { order: id, courier: this.engine.service.orders.get(id)?.courier ?? null } : { order: null, courier: null }, event.lngLat);
    });
    this.map.on("mousemove", "drops", () => { this.map.getCanvas().style.cursor = "pointer"; });
    this.map.on("mouseleave", "drops", () => { this.map.getCanvas().style.cursor = ""; });
    for (const hub of engine.service.hubs) this.hubSpots.set(hub.id, this.spot(hub.lng, hub.lat, "hub-spot").element);
  }

  private spot(lng: number, lat: number, className: string): { marker: Marker; element: HTMLElement } {
    const element = document.createElement("div");
    element.className = className;
    const marker = new Marker({ element, anchor: "center" }).setLngLat([lng, lat]).addTo(this.map);
    // The markers hold real buttons, so the wrapper itself says nothing to a screen reader.
    element.removeAttribute("aria-label");
    element.removeAttribute("role");
    element.removeAttribute("tabindex");
    return { marker, element };
  }

  private source(id: string): GeoJSONSource {
    return this.map.getSource<GeoJSONSource>(id)!;
  }

  private addLayers(): void {
    const { map, engine } = this;
    const source = (id: string, data: GeoJSON.FeatureCollection = EMPTY, extra: Record<string, unknown> = {}) => map.addSource(id, { type: "geojson", data, ...extra });
    source("heat", { type: "FeatureCollection", features: engine.world.demand(420).map((point) => feature({ type: "Point", coordinates: point })) });
    source("traffic");
    source("fences", { type: "FeatureCollection", features: engine.service.hubs.map((hub) => feature({ type: "Polygon", coordinates: [circle(hub.lng, hub.lat, hub.radius)] })) });
    source("ways");
    source("plan", EMPTY, { lineMetrics: true });
    source("doubt");
    source("drops");
    const under = "street-names";
    map.addLayer({ id: "traffic", type: "line", source: "traffic", layout: { visibility: "none", "line-cap": "round" }, paint: { "line-color": ["match", ["get", "level"], 0, "#2f9e78", 1, "#d99a3c", 2, "#d8505f", "#ff2f45"], "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.3, 16, 6], "line-opacity": 0.85 } }, under);
    map.addLayer({
      id: "heat", type: "heatmap", source: "heat", layout: { visibility: "none" },
      paint: {
        "heatmap-radius": ["interpolate", ["exponential", 2], ["zoom"], 10, 10, 15, 190], "heatmap-weight": 0.55, "heatmap-intensity": 0.9, "heatmap-opacity": 0.7,
        "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(20,40,90,0)", 0.25, "#23407c", 0.5, "#6a4fb0", 0.75, "#e0617c", 1, "#ffc56b"],
      },
    }, under);
    map.addLayer({ id: "fence-fill", type: "fill", source: "fences", paint: { "fill-color": "#62b0ff", "fill-opacity": 0.08 } }, under);
    map.addLayer({ id: "fence-line", type: "line", source: "fences", paint: { "line-color": "#62b0ff", "line-width": 1.2, "line-dasharray": [3, 3], "line-opacity": 0.75 } }, under);
    map.addLayer({ id: "way-glow", type: "line", source: "ways", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "chosen"], 12, 6], "line-blur": ["case", ["get", "chosen"], 9, 5], "line-opacity": ["case", ["get", "chosen"], 0.55, ["get", "faded"], 0.04, 0.2] } }, under);
    map.addLayer({ id: "way", type: "line", source: "ways", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "chosen"], 3.6, 1.7], "line-opacity": ["case", ["get", "chosen"], 1, ["get", "faded"], 0.18, 0.7] } }, under);
    map.addLayer({ id: "way-next", type: "line", source: "ways", filter: ["get", "later"], paint: { "line-color": "#0b1322", "line-width": 1.4, "line-dasharray": [1.5, 2.5] } }, under);
    map.addLayer({ id: "plan-glow", type: "line", source: "plan", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-width": 16, "line-blur": 13, "line-opacity": 0, "line-gradient": ["step", ["line-progress"], "rgba(0,0,0,0)", 0, "rgba(0,0,0,0)"] } }, under);
    map.addLayer({ id: "plan", type: "line", source: "plan", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-width": 3.4, "line-opacity": 0, "line-gradient": ["step", ["line-progress"], "rgba(0,0,0,0)", 0, "rgba(0,0,0,0)"] } }, under);
    map.addLayer({ id: "doubt", type: "fill", source: "doubt", paint: { "fill-color": "#ffb84d", "fill-opacity": 0.16, "fill-outline-color": "#ffb84d" } }, under);
    map.addLayer({ id: "drop-glow", type: "circle", source: "drops", paint: { "circle-color": ["get", "color"], "circle-radius": ["case", ["get", "chosen"], 20, 11], "circle-blur": 1, "circle-opacity": ["case", ["get", "faded"], 0.05, 0.4], "circle-pitch-alignment": "map" } }, under);
    map.addLayer({ id: "drops", type: "circle", source: "drops", paint: { "circle-color": ["case", ["get", "waiting"], "#0b1322", ["get", "color"]], "circle-stroke-color": ["get", "color"], "circle-stroke-width": ["case", ["get", "waiting"], 2.4, 0], "circle-radius": ["case", ["get", "chosen"], 7.5, 4.6], "circle-opacity": ["case", ["get", "faded"], 0.25, 1], "circle-stroke-opacity": ["case", ["get", "faded"], 0.25, 1] } });
    this.show(this.layers);
  }

  setPadding(padding: Padding): void {
    const { top, right, bottom, left } = this.padding;
    if (top === padding.top && right === padding.right && bottom === padding.bottom && left === padding.left) return;
    this.padding = padding;
    this.map.easeTo({ padding, duration: this.loaded ? 350 : 0 });
  }

  /** All four hubs in view. */
  overview(duration = 900): void {
    this.follow(null);
    const hubs = this.engine.service.hubs;
    this.map.fitBounds(
      [[Math.min(...hubs.map((hub) => hub.lng)) - 0.012, Math.min(...hubs.map((hub) => hub.lat)) - 0.004], [Math.max(...hubs.map((hub) => hub.lng)) + 0.012, Math.max(...hubs.map((hub) => hub.lat)) + 0.004]],
      { pitch: 38, bearing: 0, duration, maxZoom: 13, padding: { top: 40, right: 30, bottom: 12, left: 30 } },
    );
  }

  tilt(): void {
    this.map.easeTo({ pitch: this.map.getPitch() > 10 ? 0 : 50, bearing: 0, duration: 500 });
  }

  zoom(step: number): void {
    this.map.easeTo({ zoom: this.map.getZoom() + step, duration: 250 });
  }

  select(selection: Selection): void {
    this.selection = selection;
    this.drawnAt = 0;
  }

  /** Keeps a courier in the middle until somebody moves the map. */
  follow(courier: string | null): void {
    if (this.following === courier) return;
    this.following = courier;
    this.onFollow(courier);
  }

  focus(lng: number, lat: number, zoom = 14.2): void {
    this.follow(null);
    this.flyingUntil = performance.now() + 1150;
    this.map.flyTo({ center: [lng, lat], zoom: Math.max(zoom, Math.min(this.map.getZoom(), 15.5)), pitch: 48, duration: 1100 });
  }

  show(layers: Layers): void {
    this.layers = layers;
    if (!this.map.getLayer("heat")) return;
    const set = (id: string, on: boolean) => this.map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    set("heat", layers.heat);
    set("fence-fill", layers.fences);
    set("fence-line", layers.fences);
    set("traffic", layers.traffic);
  }

  /** Draws the new ways one after the other, so people see which orders were put together. */
  reveal(report: DispatchReport): void {
    if (!this.loaded || report.assigned.length === 0) return;
    const { service, network } = this.engine;
    const features = [...new Set(report.assigned.map((item) => item.courier))].map((id) => {
      const courier = service.couriers.get(id)!;
      const { route } = courier.tracker;
      const here = courier.tracker.estimate(this.engine.now);
      const line = route ? restOf(route, here.along, [here.lng, here.lat]) : [[here.lng, here.lat]];
      courier.stops.slice(1).forEach((stop, i) => {
        const leg = network.route(courier.stops[i]!.node, stop.node, courier.profile.kind);
        if (leg) for (let p = 1; p < leg.metresAt.length; p += 1) line.push([leg.line[p * 2]!, leg.line[p * 2 + 1]!]);
      });
      return feature({ type: "LineString", coordinates: line });
    });
    this.source("plan").setData({ type: "FeatureCollection", features });
    const now = performance.now();
    this.plan = { from: now, until: now + 3600 };
    this.overview();
  }

  private drawPlan(now: number): void {
    if (!this.plan) return;
    const { from, until } = this.plan;
    const { map } = this;
    if (now >= until) {
      this.plan = null;
      this.source("plan").setData(EMPTY);
      map.setPaintProperty("plan", "line-opacity", 0);
      map.setPaintProperty("plan-glow", "line-opacity", 0);
      return;
    }
    const progress = Math.min(Math.max((now - from) / 1900, 0.001), 1);
    const eased = 1 - (1 - progress) ** 2;
    const gradient = (eased >= 0.999
      ? ["interpolate", ["linear"], ["line-progress"], 0, "#eafff6", 1, "#34e0a1"]
      : ["step", ["line-progress"], "#34e0a1", Math.max(eased - 0.03, 0.0005), "#eafff6", eased, "rgba(0,0,0,0)"]) as ExpressionSpecification;
    const opacity = Math.min((until - now) / 700, 1);
    for (const [layer, strength] of [["plan", 1], ["plan-glow", 0.6]] as const) {
      map.setPaintProperty(layer, "line-gradient", gradient);
      map.setPaintProperty(layer, "line-opacity", opacity * strength);
    }
  }

  setMarks(marks: Mark[]): void {
    while (this.marks.length > marks.length) {
      this.marks.pop()!.remove();
      this.markSpots.pop();
    }
    marks.forEach((mark, i) => {
      if (this.marks[i]) this.marks[i].setLngLat([mark.lng, mark.lat]);
      else {
        const { marker, element } = this.spot(mark.lng, mark.lat, "mark-spot");
        this.marks.push(marker);
        this.markSpots.push(element);
      }
    });
  }

  /** Every screen refresh: moves the markers smoothly; four times a second: the ways and the pins. */
  frame(now: number): boolean {
    const passed = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    const { engine, markers } = this;
    let changed = false;
    const seen = new Set<string>();
    for (const courier of engine.couriers()) {
      const { id } = courier.profile;
      const place = courier.tracker.estimate(engine.now);
      seen.add(id);
      let item = markers.get(id);
      if (!item) {
        const { marker, element } = this.spot(place.lng, place.lat, "courier-spot");
        item = { marker, lng: place.lng, lat: place.lat };
        markers.set(id, item);
        this.courierSpots.set(id, element);
        changed = true;
      }
      const jump = Math.abs(place.lng - item.lng) + Math.abs(place.lat - item.lat) > 0.012;
      const share = jump ? 1 : 1 - Math.exp(-passed * 9);
      item.lng += (place.lng - item.lng) * share;
      item.lat += (place.lat - item.lat) * share;
      item.marker.setLngLat([item.lng, item.lat]);
      const element = this.courierSpots.get(id)!;
      element.style.setProperty("--heading", `${String(Math.round(place.heading - this.map.getBearing()))}deg`);
      if (this.following === id && now > this.flyingUntil) this.map.jumpTo({ center: [item.lng, item.lat] });
    }
    for (const [id, item] of markers) {
      if (seen.has(id)) continue;
      item.marker.remove();
      markers.delete(id);
      this.courierSpots.delete(id);
      changed = true;
    }
    if (!this.loaded) return changed;
    this.drawPlan(now);
    if (now - this.drawnAt > 250) {
      this.drawnAt = now;
      this.draw();
    }
    return changed;
  }

  private draw(): void {
    const { engine, selection } = this;
    const { network } = engine;
    const ways: GeoJSON.Feature[] = [];
    const doubt: GeoJSON.Feature[] = [];
    for (const courier of engine.couriers()) {
      const place = courier.tracker.estimate(engine.now);
      const chosen = selection.courier === courier.profile.id;
      const faded = selection.courier !== null && !chosen;
      const { tone } = stateOf(engine, courier);
      const item = this.markers.get(courier.profile.id);
      if (courier.tracker.route && courier.arrivedAt === null) {
        ways.push(feature({ type: "LineString", coordinates: restOf(courier.tracker.route, place.along, item ? [item.lng, item.lat] : [place.lng, place.lat]) }, { color: TONE[tone], chosen, faded, later: false }));
      }
      if (chosen) {
        courier.stops.slice(1).forEach((stop, i) => {
          const leg = network.route(courier.stops[i]!.node, stop.node, courier.profile.kind);
          if (leg) ways.push(feature({ type: "LineString", coordinates: restOf(leg, 0, [leg.line[0]!, leg.line[1]!]) }, { color: "#a9c4f2", chosen: false, faded: false, later: true }));
        });
      }
      if (courier.signal === "estimated" && item) doubt.push(feature({ type: "Polygon", coordinates: [circle(item.lng, item.lat, Math.max(place.radius, 60))] }));
    }
    this.source("ways").setData({ type: "FeatureCollection", features: ways });
    this.source("doubt").setData({ type: "FeatureCollection", features: doubt });
    this.source("drops").setData({
      type: "FeatureCollection",
      features: engine.orders().filter((order) => isOpen(order) && order.status !== "returning").map((order) => feature({ type: "Point", coordinates: [order.to.lng, order.to.lat] }, {
        id: order.id, waiting: order.status === "waiting", chosen: selection.order === order.id,
        faded: selection.courier !== null && order.courier !== selection.courier && selection.order !== order.id,
        color: order.review ? TONE.urgent : isLate(order) ? TONE.late : order.status === "waiting" ? PRIORITY[order.priority].color : order.status === "assigned" ? TONE.assigned : TONE.route,
      })),
    });
    if (this.layers.traffic && this.trafficVersion !== network.version) {
      this.trafficVersion = network.version;
      this.source("traffic").setData(trafficData(engine.city, network.jam, (edge) => network.isClosed(edge)));
    }
  }

  destroy(): void {
    this.map.remove();
  }
}

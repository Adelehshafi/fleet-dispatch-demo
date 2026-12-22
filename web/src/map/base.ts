import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { ROAD_CLASSES, type City } from "../../../core/city.ts";

export type Theme = "night" | "day";

/** The city from above after dark. Roads stay quiet, so colour is left for what moves. */
const COLORS = {
  night: { land: "#0b1322", park: "#0e2024", water: "#0c2743", alley: "#17233b", tertiary: "#1f2e4c", secondary: "#28395c", primary: "#32466e", trunk: "#425a8a", tunnel: "#0b1322", street: "#7f92b5", quarter: "#a9b8d3", halo: "#0b1322" },
  day: { land: "#f3f5f9", park: "#d9ecd9", water: "#c5dff5", alley: "#ffffff", tertiary: "#ffffff", secondary: "#ffffff", primary: "#ffe9b8", trunk: "#ffd27d", tunnel: "#f3f5f9", street: "#5b6780", quarter: "#3d475c", halo: "#ffffff" },
} as const;

type Line = number[][];

const pairs = (line: Float64Array): Line => Array.from({ length: line.length / 2 }, (_, i) => [line[i * 2]!, line[i * 2 + 1]!]);

const lines = (list: Line[], properties: Record<string, unknown> = {}): GeoJSON.Feature => ({ type: "Feature", properties, geometry: { type: "MultiLineString", coordinates: list } });
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });

/** Joins the pieces of one street end to end, so its name fits on it. */
function chains(city: City, edges: number[]): Line[] {
  const { from, to, line } = city.edges;
  const starts = new Map<number, number[]>();
  for (const edge of edges) starts.set(from[edge]!, [...(starts.get(from[edge]!) ?? []), edge]);
  const used = new Set<number>();
  const ends = new Set(edges.map((edge) => to[edge]!));
  const heads = [...edges].sort((a, b) => Number(ends.has(from[a]!)) - Number(ends.has(from[b]!)));
  return heads.flatMap((head) => {
    if (used.has(head)) return [];
    const chain: Line = [];
    for (let edge: number | undefined = head; edge !== undefined; edge = starts.get(to[edge]!)?.find((next) => !used.has(next))) {
      used.add(edge);
      chain.push(...pairs(line[edge]!).slice(chain.length === 0 ? 0 : 1));
    }
    return [chain];
  });
}

export interface BaseData {
  roads: GeoJSON.FeatureCollection;
  greens: GeoJSON.FeatureCollection;
  outskirts: GeoJSON.FeatureCollection;
  quarters: GeoJSON.FeatureCollection;
}

/** The streets as drawings; made once and shared by both maps. */
export function baseData(city: City): BaseData {
  const { edges, names } = city;
  const groups = new Map<string, number[]>();
  const alleys = new Map<number, Line[]>();
  const tunnels: Line[] = [];
  for (let edge = 0; edge < edges.count; edge += 1) {
    const road = ROAD_CLASSES[edges.road[edge]!]!;
    if (edges.tunnel[edge] === 1 && edges.metres[edge]! > 120) tunnels.push(pairs(edges.line[edge]!));
    if (road === "residential") {
      const cell = Math.floor(edges.line[edge]![0]! * 50) * 10_000 + Math.floor(edges.line[edge]![1]! * 50);
      const list = alleys.get(cell);
      if (list) list.push(pairs(edges.line[edge]!));
      else alleys.set(cell, [pairs(edges.line[edge]!)]);
      continue;
    }
    const key = `${road}|${names[edges.name[edge]!]!}`;
    const list = groups.get(key);
    if (list) list.push(edge);
    else groups.set(key, [edge]);
  }
  const roads = [...groups].flatMap(([key, list]) => {
    const [road, name] = key.split("|") as [string, string];
    return chains(city, list).map((line): GeoJSON.Feature => ({ type: "Feature", properties: { road, name }, geometry: { type: "LineString", coordinates: line } }));
  });
  return {
    roads: collection([...roads, ...[...alleys.values()].map((list) => lines(list, { road: "alley" })), lines(tunnels, { road: "tunnel" })]),
    greens: collection([
      { type: "Feature", properties: { kind: "park" }, geometry: { type: "MultiPolygon", coordinates: city.parks.map((ring) => [ring]) } },
      { type: "Feature", properties: { kind: "water" }, geometry: { type: "MultiPolygon", coordinates: city.water.map((ring) => [ring]) } },
    ]),
    outskirts: collection([lines(city.outskirts.filter((item) => item.trunk).map((item) => item.line), { trunk: true }), lines(city.outskirts.filter((item) => !item.trunk).map((item) => item.line), { trunk: false })]),
    quarters: collection(city.quarters.map((quarter) => ({ type: "Feature", properties: { name: quarter.name, big: quarter.big }, geometry: { type: "Point", coordinates: [quarter.lng, quarter.lat] } }))),
  };
}

/** Streets grouped by how slow they are now, for the traffic layer. */
export function trafficData(city: City, jam: Float32Array, closed: (edge: number) => boolean): GeoJSON.FeatureCollection {
  const levels: Line[][] = [[], [], [], []];
  for (let edge = 0; edge < city.edges.count; edge += 1) {
    if (city.edges.road[edge]! > 2) continue;
    const slow = jam[edge]!;
    levels[closed(edge) ? 3 : slow > 2.5 ? 2 : slow > 1.8 ? 1 : 0]!.push(pairs(city.edges.line[edge]!));
  }
  return collection(levels.map((list, level) => lines(list, { level })));
}

const width = (low: number, high: number) => ["interpolate", ["exponential", 1.6], ["zoom"], 11, low, 17, high] as unknown as number;

export function baseStyle(theme: Theme, data: BaseData): StyleSpecification {
  const c = COLORS[theme];
  const road = (name: string, color: string, low: number, high: number, minzoom = 0): LayerSpecification => ({
    id: name, type: "line", source: "roads", minzoom, filter: ["==", ["get", "road"], name], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": width(low, high) },
  });
  const casing = (name: string, low: number, high: number): LayerSpecification => ({ ...road(name, theme === "night" ? c.land : "#d9dee8", low, high, 12.5), id: `${name}-casing` } as LayerSpecification);
  const text = { "text-font": ["Vazirmatn"], "text-letter-spacing": 0 };
  return {
    version: 8,
    sources: {
      roads: { type: "geojson", data: data.roads, tolerance: 0.4, attribution: "داده‌های نقشه © مشارکت‌کنندگان OpenStreetMap" },
      greens: { type: "geojson", data: data.greens },
      outskirts: { type: "geojson", data: data.outskirts },
      quarters: { type: "geojson", data: data.quarters },
    },
    layers: [
      { id: "land", type: "background", paint: { "background-color": c.land } },
      { id: "park", type: "fill", source: "greens", filter: ["==", ["get", "kind"], "park"], paint: { "fill-color": c.park } },
      { id: "water", type: "fill", source: "greens", filter: ["==", ["get", "kind"], "water"], paint: { "fill-color": c.water } },
      { id: "outskirts", type: "line", source: "outskirts", paint: { "line-color": ["case", ["get", "trunk"], c.primary, c.tertiary], "line-width": ["case", ["get", "trunk"], 1.4, 0.8], "line-opacity": 0.75 } },
      road("alley", c.alley, 0.35, 7, 12),
      road("tertiary", c.tertiary, 0.7, 13),
      road("link", c.secondary, 0.6, 10, 11.5),
      casing("secondary", 2, 20), road("secondary", c.secondary, 1, 16),
      casing("primary", 3, 26), road("primary", c.primary, 1.5, 21),
      casing("trunk", 4, 32), road("trunk", c.trunk, 2.1, 26),
      { id: "tunnel", type: "line", source: "roads", minzoom: 12, filter: ["==", ["get", "road"], "tunnel"], paint: { "line-color": c.tunnel, "line-width": width(1, 9), "line-dasharray": [1.6, 1.4], "line-opacity": 0.8 } },
      {
        id: "street-names", type: "symbol", source: "roads", minzoom: 12.6, filter: ["all", ["has", "name"], ["!=", ["get", "name"], ""], ["any", [">=", ["zoom"], 14.4], ["match", ["get", "road"], ["trunk", "primary"], true, false]]],
        layout: { ...text, "symbol-placement": "line", "text-field": ["get", "name"], "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10.5, 16, 14], "text-padding": 12, "symbol-spacing": 420, "text-max-angle": 30 },
        paint: { "text-color": c.street, "text-halo-color": c.halo, "text-halo-width": 1.6 },
      },
      {
        id: "quarter-names", type: "symbol", source: "quarters", maxzoom: 15.5, filter: ["any", ["get", "big"], [">=", ["zoom"], 13]],
        layout: { ...text, "text-field": ["get", "name"], "text-size": ["interpolate", ["linear"], ["zoom"], 11, 11, 15, 16], "text-padding": 14, "text-max-width": 7 },
        paint: { "text-color": c.quarter, "text-halo-color": c.halo, "text-halo-width": 1.8, "text-opacity": 0.85 },
      },
    ],
  };
}

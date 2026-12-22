/**
 * Turns the OpenStreetMap export in data/raw into data/city.json.
 * The queries that fetch the export are in data/README.md.
 *
 * Streets become a graph: junctions are nodes, the street between two junctions is an edge.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { ROAD_CLASSES, ORIGIN, SCALE, type RoadClass } from "../core/city.ts";

interface Way {
  type: "way" | "node" | "relation";
  id: number;
  geometry?: { lat: number; lon: number }[];
  members?: { role: string; geometry?: { lat: number; lon: number }[] }[];
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
}

type Point = [x: number, y: number];

interface Edge {
  from: number;
  to: number;
  road: number;
  oneway: boolean;
  tunnel: boolean;
  bridge: boolean;
  name: number;
  shape: Point[];
}

const RAW = new URL("../data/raw/", import.meta.url);
const read = (file: string): Way[] => (JSON.parse(readFileSync(new URL(file, RAW), "utf8")) as { elements: Way[] }).elements;

/** Steps of about one metre, counted from the south-west corner. */
const grid = (point: { lat: number; lon: number }): Point => [
  Math.round((point.lon - ORIGIN.lng) * SCALE),
  Math.round((point.lat - ORIGIN.lat) * SCALE),
];

const METRES_X = (111_320 * Math.cos((35.74 * Math.PI) / 180)) / SCALE;
const METRES_Y = 110_950 / SCALE;
const metres = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * METRES_X, (a[1] - b[1]) * METRES_Y);

/** Douglas–Peucker: drops the points that move the line by less than `tolerance` metres. */
function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points;
  const [first, last] = [points[0]!, points.at(-1)!];
  const length = metres(first, last);
  let far = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const p = points[i]!;
    const ax = (last[0] - first[0]) * METRES_X;
    const ay = (last[1] - first[1]) * METRES_Y;
    const bx = (p[0] - first[0]) * METRES_X;
    const by = (p[1] - first[1]) * METRES_Y;
    const off = length < 1 ? Math.hypot(bx, by) : Math.abs(ax * by - ay * bx) / length;
    if (off > far) [far, index] = [off, i];
  }
  if (far <= tolerance) return [first, last];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

// ------------------------------------------------------------------ streets → edges

const ways = new Map<number, Way>();
for (const file of ["streets.json", ...readdirSync(RAW).filter((name) => name.startsWith("alleys"))]) {
  for (const way of read(file)) if (way.geometry && way.tags?.highway) ways.set(way.id, way);
}

const key = (point: { lat: number; lon: number }) => `${String(point.lat)},${String(point.lon)}`;
const visits = new Map<string, number>();
for (const way of ways.values()) {
  way.geometry!.forEach((point, i) => {
    const end = i === 0 || i === way.geometry!.length - 1;
    visits.set(key(point), (visits.get(key(point)) ?? 0) + (end ? 2 : 1));
  });
}

const names: string[] = [""];
const nameIndex = new Map<string, number>([["", 0]]);
const nameOf = (tags: Record<string, string>) => {
  const name = (tags["name:fa"] ?? tags.name ?? "").trim();
  const persian = /[\u0600-\u06ff]/.test(name) ? name.replaceAll("ي", "ی").replaceAll("ك", "ک") : "";
  if (!nameIndex.has(persian)) nameIndex.set(persian, names.push(persian) - 1);
  return nameIndex.get(persian)!;
};

const junctions = new Map<string, number>();
const places: Point[] = [];
const junction = (point: { lat: number; lon: number }) => {
  const id = junctions.get(key(point));
  if (id !== undefined) return id;
  junctions.set(key(point), places.length);
  return places.push(grid(point)) - 1;
};

let edges: Edge[] = [];
for (const way of ways.values()) {
  const tags = way.tags!;
  const highway = tags.highway!.replace("unclassified", "residential").replace("living_street", "residential").replace("motorway", "trunk");
  const link = highway.endsWith("_link");
  const road = ROAD_CLASSES.indexOf((link ? "link" : highway) as RoadClass);
  const points = tags.oneway === "-1" ? [...way.geometry!].reverse() : way.geometry!;
  const roundabout = tags.junction === "roundabout" || tags.junction === "circular";
  const oneway = tags.oneway === "yes" || tags.oneway === "-1" || (roundabout && tags.oneway !== "no");
  let start = 0;
  for (let i = 1; i < points.length; i += 1) {
    if (visits.get(key(points[i]!))! < 2) continue;
    const from = junction(points[start]!);
    const to = junction(points[i]!);
    if (from !== to) {
      edges.push({
        from, to, road, oneway,
        tunnel: tags.tunnel === "yes",
        bridge: tags.bridge === "yes",
        name: nameOf(tags),
        shape: points.slice(start + 1, i).map(grid),
      });
    }
    start = i;
  }
}
console.log("ways", ways.size, "junctions", places.length, "edges", edges.length);

// ------------------------------------------------------------------ join pieces of one street

const alike = (a: Edge, b: Edge) =>
  a.road === b.road && a.oneway === b.oneway && a.tunnel === b.tunnel && a.bridge === b.bridge && a.name === b.name;
const flip = (edge: Edge): Edge => ({ ...edge, from: edge.to, to: edge.from, shape: [...edge.shape].reverse() });

const at = new Map<number, Set<Edge>>();
const link = (edge: Edge) => [edge.from, edge.to].forEach((node) => (at.get(node) ?? at.set(node, new Set()).get(node)!).add(edge));
const unlink = (edge: Edge) => [edge.from, edge.to].forEach((node) => at.get(node)!.delete(edge));
edges.forEach(link);
for (const [node, around] of at) {
  if (around.size !== 2) continue;
  let [a, b] = [...around] as [Edge, Edge];
  if (!alike(a, b)) continue;
  if (a.to !== node && b.to === node) [a, b] = [b, a];
  if (!a.oneway) {
    if (a.to !== node) a = flip(a);
    if (b.from !== node) b = flip(b);
  }
  if (a.to !== node || b.from !== node || a.from === b.to) continue;
  const joined: Edge = { ...a, to: b.to, shape: [...a.shape, places[node]!, ...b.shape] };
  [...around].forEach(unlink);
  link(joined);
}
edges = [...new Set([...at.values()].flatMap((set) => [...set]))];

// ------------------------------------------------------------------ the part where every place reaches every other place

function reach(from: number, next: Map<number, number[]>): Set<number> {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length > 0) for (const to of next.get(queue.pop()!) ?? []) if (!seen.has(to)) queue.push(seen.add(to) && to);
  return seen;
}
const forward = new Map<number, number[]>();
const backward = new Map<number, number[]>();
const add = (map: Map<number, number[]>, a: number, b: number) => (map.get(a) ?? map.set(a, []).get(a)!).push(b);
for (const edge of edges) {
  add(forward, edge.from, edge.to);
  add(backward, edge.to, edge.from);
  if (!edge.oneway) {
    add(forward, edge.to, edge.from);
    add(backward, edge.from, edge.to);
  }
}
const middle = edges.find((edge) => ROAD_CLASSES[edge.road] === "primary")!.from;
const outward = reach(middle, forward);
const inward = reach(middle, backward);
const connected = new Set([...outward].filter((node) => inward.has(node)));

// Near things get near numbers, so the differences that are stored stay small.
const cell = (point: Point) => {
  const [column, row] = [Math.floor(point[0] / 400), Math.floor(point[1] / 400)];
  return row * 1000 + (row % 2 === 0 ? column : 999 - column);
};
const used = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
const order = [...used].sort((a, b) =>
  Number(connected.has(b)) - Number(connected.has(a)) || cell(places[a]!) - cell(places[b]!) || places[a]![0] - places[b]![0]);
const number = new Map(order.map((node, i) => [node, i]));
edges.forEach((edge) => {
  edge.from = number.get(edge.from)!;
  edge.to = number.get(edge.to)!;
});
edges = edges.map((edge) => (!edge.oneway && edge.from > edge.to ? flip(edge) : edge)).sort((a, b) => a.from - b.from || a.to - b.to);
console.log("after joining: nodes", order.length, "connected", connected.size, "edges", edges.length);

// ------------------------------------------------------------------ write

const bytes: number[] = [];
const unsigned = (value: number) => {
  while (value > 127) {
    bytes.push((value & 127) | 128);
    value = Math.floor(value / 128);
  }
  bytes.push(value);
};
const signed = (value: number) => unsigned(value < 0 ? -value * 2 - 1 : value * 2);
const walk = (points: Point[], from: Point = [0, 0]) => {
  let [x, y] = from;
  for (const point of points) {
    signed(point[0] - x);
    signed(point[1] - y);
    [x, y] = point;
  }
};

const nodes = order.map((node) => places[node]!);
unsigned(nodes.length);
unsigned(connected.size);
walk(nodes);
unsigned(edges.length);
let last = 0;
for (const edge of edges) {
  const [a, b] = [nodes[edge.from]!, nodes[edge.to]!];
  const shape = simplify([a, ...edge.shape, b], edge.road >= 5 ? 4 : 2.5).slice(1, -1);
  unsigned(edge.from - last);
  last = edge.from;
  signed(edge.to - edge.from);
  unsigned(edge.road | (edge.oneway ? 8 : 0) | (edge.tunnel ? 16 : 0) | (edge.bridge ? 32 : 0));
  unsigned(edge.name);
  unsigned(shape.length);
  walk(shape, a);
}

const elements = read("places.json");
const area = (ring: Point[]) =>
  Math.abs(ring.reduce((sum, p, i) => sum + p[0] * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * p[1], 0) / 2) * METRES_X * METRES_Y;
const greens = elements.flatMap((item) => {
  const water = item.tags?.natural === "water";
  if (!water && item.tags?.leisure !== "park") return [];
  const rings = item.geometry ? [item.geometry] : (item.members ?? []).filter((member) => member.role === "outer" && member.geometry).map((member) => member.geometry!);
  return rings.map((ring) => ({ water, ring: simplify(ring.map(grid), 6) })).filter(({ ring }) => ring.length > 3 && area(ring) > (water ? 900 : 5000));
});
unsigned(greens.length);
for (const { water, ring } of greens) {
  unsigned(ring.length * 2 + Number(water));
  walk(ring);
}

// The big roads around the area, only to look at.
const bounds = { x: 0.16 * SCALE, y: 0.167 * SCALE };
const outskirts = read("outskirts.json").flatMap((way) => {
  const trunk = /motorway|trunk/.test(way.tags?.highway ?? "");
  const lines: Point[][] = [[]];
  for (const point of (way.geometry ?? []).map(grid)) {
    const inside = point[0] > 0 && point[0] < bounds.x && point[1] > 0 && point[1] < bounds.y;
    lines.at(-1)!.push(point);
    if (inside) lines.push([point]);
  }
  return lines.map((line) => simplify(line, 14)).filter((line) => line.length > 1 && line.some(([x, y]) => x < 0 || x > bounds.x || y < 0 || y > bounds.y)).map((line) => ({ trunk, line }));
});
unsigned(outskirts.length);
for (const { trunk, line } of outskirts) {
  unsigned(line.length * 2 + Number(trunk));
  walk(line);
}

// Shown from far away; the others appear when somebody comes closer.
const KNOWN = new Set(["تجریش", "سعادت آباد", "ونک", "بازار", "نیاوران", "پونک", "صادقیه", "الهیه", "دروس", "ولنجک", "فرحزاد", "طرشت", "امیرآباد", "شوش", "بهارستان", "نارمک", "تهران نو", "پیروزی", "جماران", "عباس آباد - اندیشه", "دانشگاه تهران", "یوسف آباد", "گیشا", "شهرک غرب", "پاسداران - ضرابخانه", "سیدخندان", "مرزداران شرقی", "آذری", "جمهوری", "وحیدیه"]);

const quarters = elements
  .filter((item) => item.type === "node" && item.tags?.name && !/^(منطقه|ناحیه)/.test(item.tags.name))
  .map((item) => ({ name: item.tags!.name!.replaceAll("ي", "ی").replaceAll("ك", "ک"), big: item.tags!.place !== "neighbourhood" || KNOWN.has(item.tags!.name!.replaceAll("ي", "ی").replaceAll("ك", "ک")), point: grid({ lat: item.lat!, lon: item.lon! }) }));

const packed = deflateRawSync(Uint8Array.from(bytes), { level: 9 });
const city = { streets: packed.toString("base64"), names, quarters: quarters.map(({ name, big, point }) => [name, point[0], point[1], big ? 1 : 0]) };
writeFileSync(new URL("../data/city.json", import.meta.url), JSON.stringify(city));
console.log("raw", bytes.length, "packed", packed.length, "names", names.length, "greens", greens.length, "quarters", quarters.length, "outskirts", outskirts.length);

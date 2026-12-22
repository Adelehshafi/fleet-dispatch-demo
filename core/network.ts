import { ROAD_CLASSES, bearing, distance, type City } from "./city.ts";

const KINDS = ["bike", "van", "truck"] as const;
export type VehicleKind = (typeof KINDS)[number];

/** Speed on an empty street in km/h, in the order of ROAD_CLASSES. */
const FREE_SPEED: Record<VehicleKind, number[]> = {
  bike: [62, 42, 37, 32, 34, 22],
  van: [70, 43, 36, 30, 34, 18],
  truck: [58, 36, 30, 25, 28, 13],
};

/** How much of a traffic jam each vehicle feels. A motorcycle filters between the cars. */
const JAM_SHARE: Record<VehicleKind, number> = { bike: 0.3, van: 1, truck: 1.1 };

/** Motorcycles and trucks are not allowed in the long city tunnels. */
const LONG_TUNNEL = 180;

const KEEP_TREES = 90;

/** Fastest way from every junction to one destination. */
interface Tree {
  seconds: Float32Array;
  /** The arc to take next, or -1. */
  next: Int32Array;
}

export interface Route {
  /** [lng, lat, lng, lat, …] */
  line: Float64Array;
  /** Metres and seconds from the start, for every point of the line. */
  metresAt: Float64Array;
  secondsAt: Float64Array;
  /** The street under each piece of the line; -1 while leaving a building. */
  edges: Int32Array;
  /** The junction at each point, or -1. */
  junctions: Int32Array;
  metres: number;
  seconds: number;
  to: number;
  kind: VehicleKind;
}

export interface Spot {
  lng: number;
  lat: number;
  heading: number;
  edge: number;
}

/**
 * The street network with today's traffic.
 *
 * An arc is a street in one direction: edge * 2 with the drawing, edge * 2 + 1 against it.
 * Instead of searching from every courier, the network searches backwards from a destination once.
 * After that the time from any junction is one array lookup, which keeps dispatching instant.
 */
export class Network {
  readonly city: City;
  /** Grows with every closure or traffic change; older trees are then useless. */
  version = -1;
  /** 1 is an empty street, 2 is half the speed. */
  readonly jam: Float32Array;
  private readonly closed: Uint8Array;
  private readonly longTunnel: Uint8Array;
  /** Seconds for every street, worked out once for each change of traffic. */
  private readonly costs = {} as Record<VehicleKind, Float32Array>;
  private readonly incoming: { start: Int32Array; arcs: Int32Array };
  private readonly trees = new Map<string, Tree>();
  private readonly cells = new Map<number, number[]>();

  constructor(city: City) {
    this.city = city;
    const { edges } = city;
    this.jam = new Float32Array(edges.count).fill(1);
    this.closed = new Uint8Array(edges.count);
    this.longTunnel = Uint8Array.from({ length: edges.count }, (_, i) =>
      Number(edges.tunnel[i] === 1 && (edges.metres[i]! > LONG_TUNNEL || city.names[edges.name[i]!]!.startsWith("تونل"))));

    const start = new Int32Array(city.lng.length + 1);
    for (let edge = 0; edge < edges.count; edge += 1) {
      start[edges.to[edge]! + 1]! += 1;
      if (edges.oneway[edge] === 0) start[edges.from[edge]! + 1]! += 1;
    }
    for (let i = 1; i < start.length; i += 1) start[i]! += start[i - 1]!;
    const arcs = new Int32Array(start.at(-1)!);
    const fill = start.slice();
    for (let edge = 0; edge < edges.count; edge += 1) {
      arcs[fill[edges.to[edge]!]!++] = edge * 2;
      if (edges.oneway[edge] === 0) arcs[fill[edges.from[edge]!]!++] = edge * 2 + 1;
    }
    this.incoming = { start, arcs };
    this.changed();

    for (let node = 0; node < city.connected; node += 1) {
      const key = this.cell(city.lng[node]!, city.lat[node]!);
      const list = this.cells.get(key);
      if (list) list.push(node);
      else this.cells.set(key, [node]);
    }
  }

  private costOf(edge: number, kind: VehicleKind): number {
    if (this.closed[edge] === 1 || (kind !== "van" && this.longTunnel[edge] === 1)) return Infinity;
    const { edges } = this.city;
    const jam = 1 + (this.jam[edge]! - 1) * JAM_SHARE[kind];
    return (edges.metres[edge]! / (FREE_SPEED[kind][edges.road[edge]!]! / 3.6)) * jam;
  }

  /** Seconds a vehicle needs for a whole street, right now. */
  secondsOn(edge: number, kind: VehicleKind): number {
    return this.costs[kind][edge]!;
  }

  isLongTunnel(edge: number): boolean {
    return edge >= 0 && this.longTunnel[edge] === 1;
  }

  isClosed(edge: number): boolean {
    return edge >= 0 && this.closed[edge] === 1;
  }

  setTraffic(jam: (edge: number) => number): void {
    for (let edge = 0; edge < this.jam.length; edge += 1) this.jam[edge] = jam(edge);
    this.changed();
  }

  setClosed(edges: Iterable<number>, closed: boolean): void {
    for (const edge of edges) this.closed[edge] = Number(closed);
    this.changed();
  }

  private changed(): void {
    this.version += 1;
    this.trees.clear();
    for (const kind of KINDS) this.costs[kind] = Float32Array.from(this.closed, (_, edge) => this.costOf(edge, kind));
  }

  /** Does the search for a destination ahead of time, so the next question about it is instant. */
  prepare(to: number, kind: VehicleKind): boolean {
    if (this.trees.has(`${kind}${String(to)}`)) return false;
    this.tree(to, kind);
    return true;
  }

  /** Seconds from one junction to another; Infinity when there is no way. */
  seconds(from: number, to: number, kind: VehicleKind): number {
    return from === to ? 0 : this.tree(to, kind).seconds[from]!;
  }

  /** Fastest route between two junctions, or null. */
  route(from: number, to: number, kind: VehicleKind): Route | null {
    return this.build([], from, to, kind);
  }

  /** A new destination for someone already on the road: first on to the next junction, then the fastest way. */
  reroute(current: Route, along: number, to: number): Route | null {
    const index = pieceAt(current, along);
    const here = spotOn(current, along);
    const lead: Lead[] = [{ lng: here.lng, lat: here.lat, edge: here.edge }];
    for (let i = index + 1; i < current.junctions.length; i += 1) {
      const node = current.junctions[i]!;
      if (node >= 0) return this.build(lead, node, to, current.kind);
      lead.push({ lng: current.line[i * 2]!, lat: current.line[i * 2 + 1]!, edge: current.edges[i]! });
    }
    return this.build(lead, current.to, to, current.kind);
  }

  /** A route for someone who is not on a planned way. `next` is the junction they are heading for, if known. */
  routeFrom(lng: number, lat: number, to: number, kind: VehicleKind, next = -1): Route | null {
    return this.build([{ lng, lat, edge: -1 }], next >= 0 ? next : this.nearest(lng, lat), to, kind);
  }

  private build(lead: Lead[], from: number, to: number, kind: VehicleKind): Route | null {
    const { city } = this;
    const tree = this.tree(to, kind);
    if (from !== to && !Number.isFinite(tree.seconds[from])) return null;
    const line: number[] = [];
    const metresAt: number[] = [];
    const secondsAt: number[] = [];
    const edges: number[] = [];
    const junctions: number[] = [];
    const push = (lng: number, lat: number, edge: number, junction: number, pace: number) => {
      const n = metresAt.length;
      const metres = n === 0 ? 0 : distance(line[n * 2 - 2]!, line[n * 2 - 1]!, lng, lat);
      line.push(lng, lat);
      metresAt.push(n === 0 ? 0 : metresAt[n - 1]! + metres);
      secondsAt.push(n === 0 ? 0 : secondsAt[n - 1]! + metres * pace);
      junctions.push(junction);
      if (n > 0) edges.push(edge);
    };
    const paceOn = (edge: number) => {
      const seconds = edge < 0 ? 0 : this.secondsOn(edge, kind);
      return edge < 0 || !Number.isFinite(seconds) ? 0.2 : seconds / city.edges.metres[edge]!;
    };
    for (const point of lead) push(point.lng, point.lat, point.edge, -1, paceOn(point.edge));
    const leadEdge = lead.at(-1)?.edge ?? -1;
    push(city.lng[from]!, city.lat[from]!, leadEdge, from, paceOn(leadEdge));
    for (let node = from; node !== to; ) {
      const arc = tree.next[node]!;
      const edge = arc >> 1;
      const against = (arc & 1) === 1;
      const shape = city.edges.line[edge]!;
      const points = shape.length / 2;
      const pace = paceOn(edge);
      node = against ? city.edges.from[edge]! : city.edges.to[edge]!;
      for (let i = 1; i < points; i += 1) {
        const p = against ? points - 1 - i : i;
        push(shape[p * 2]!, shape[p * 2 + 1]!, edge, i === points - 1 ? node : -1, pace);
      }
    }
    return {
      line: Float64Array.from(line),
      metresAt: Float64Array.from(metresAt),
      secondsAt: Float64Array.from(secondsAt),
      edges: Int32Array.from(edges),
      junctions: Int32Array.from(junctions),
      metres: metresAt.at(-1)!,
      seconds: secondsAt.at(-1)!,
      to,
      kind,
    };
  }

  /** The junction closest to a place. */
  nearest(lng: number, lat: number): number {
    const { city } = this;
    let best = 0;
    let bestMetres = Infinity;
    for (let ring = 0; ring < 40; ring += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        for (let dy = -ring; dy <= ring; dy += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          for (const node of this.cells.get(this.cell(lng + dx * CELL, lat + dy * CELL)) ?? []) {
            const metres = distance(lng, lat, city.lng[node]!, city.lat[node]!);
            if (metres < bestMetres) [best, bestMetres] = [node, metres];
          }
        }
      }
      if (bestMetres < ring * CELL * 88_000) break;
    }
    return best;
  }

  private cell(lng: number, lat: number): number {
    return Math.floor(lng / CELL) * 100_000 + Math.floor(lat / CELL);
  }

  // #region tree
  /** Dijkstra from the destination over the streets that lead to it. */
  private tree(to: number, kind: VehicleKind): Tree {
    const key = `${kind}${String(to)}`;
    const known = this.trees.get(key);
    if (known) {
      this.trees.delete(key);
      this.trees.set(key, known);
      return known;
    }
    const { from, to: head } = this.city.edges;
    const { start, arcs } = this.incoming;
    const costs = this.costs[kind];
    const seconds = new Float32Array(this.city.lng.length).fill(Infinity);
    const next = new Int32Array(this.city.lng.length).fill(-1);
    const heap = new Heap();
    seconds[to] = 0;
    heap.push(to, 0);
    while (heap.size > 0) {
      const cost = heap.topCost();
      const node = heap.pop();
      if (cost > seconds[node]!) continue;
      for (let i = start[node]!; i < start[node + 1]!; i += 1) {
        const arc = arcs[i]!;
        const edge = arc >> 1;
        const tail = (arc & 1) === 1 ? head[edge]! : from[edge]!;
        const total = Math.fround(cost + costs[edge]!);
        if (total < seconds[tail]!) {
          seconds[tail] = total;
          next[tail] = arc;
          heap.push(tail, total);
        }
      }
    }
    const tree = { seconds, next };
    this.trees.set(key, tree);
    if (this.trees.size > KEEP_TREES) this.trees.delete(this.trees.keys().next().value!);
    return tree;
  }
  // #endregion
}

const CELL = 0.003;

interface Lead {
  lng: number;
  lat: number;
  edge: number;
}

/** Index of the last point at or before a distance or a time. */
function lastBefore(values: Float64Array, value: number): number {
  let low = 0;
  let high = values.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (values[middle]! <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

const pieceAt = (route: Route, along: number) => Math.min(lastBefore(route.metresAt, along), Math.max(route.edges.length - 1, 0));

/** The place `along` metres from the start of a route. */
export function spotOn(route: Route, along: number): Spot {
  const { line, metresAt } = route;
  if (route.edges.length === 0) return { lng: line[0]!, lat: line[1]!, heading: 0, edge: -1 };
  const i = pieceAt(route, along);
  const length = metresAt[i + 1]! - metresAt[i]!;
  const share = length === 0 ? 0 : Math.min(Math.max((along - metresAt[i]!) / length, 0), 1);
  const [x1, y1, x2, y2] = [line[i * 2]!, line[i * 2 + 1]!, line[i * 2 + 2]!, line[i * 2 + 3]!];
  return { lng: x1 + (x2 - x1) * share, lat: y1 + (y2 - y1) * share, heading: bearing(x1, y1, x2, y2), edge: route.edges[i]! };
}

/** The first junction at or after a point of the route. */
export function junctionAhead(route: Route, along: number): { node: number; along: number } {
  for (let i = lastBefore(route.metresAt, along); i < route.junctions.length; i += 1) {
    if (route.junctions[i]! >= 0 && route.metresAt[i]! >= along - 0.5) return { node: route.junctions[i]!, along: route.metresAt[i]! };
  }
  return { node: route.to, along: route.metres };
}

const convert = (from: Float64Array, to: Float64Array, value: number) => {
  const i = Math.min(lastBefore(from, value), from.length - 2);
  if (i < 0) return 0;
  const length = from[i + 1]! - from[i]!;
  const share = length === 0 ? 1 : Math.min(Math.max((value - from[i]!) / length, 0), 1);
  return to[i]! + (to[i + 1]! - to[i]!) * share;
};

/** Planned seconds from the start to a point of the route, and the other way round. */
export const secondsTo = (route: Route, along: number): number => convert(route.metresAt, route.secondsAt, along);
export const metresAfter = (route: Route, seconds: number): number => convert(route.secondsAt, route.metresAt, seconds);

/** The point of a route closest to a place, looking only between two distances. */
export function project(route: Route, lng: number, lat: number, from: number, to: number): { along: number; off: number } {
  const scale = Math.cos((lat * Math.PI) / 180);
  let best = { along: Math.min(from, route.metres), off: Infinity };
  for (let i = pieceAt(route, Math.max(from, 0)); i < route.edges.length && route.metresAt[i]! <= to; i += 1) {
    const [x1, y1, x2, y2] = [route.line[i * 2]!, route.line[i * 2 + 1]!, route.line[i * 2 + 2]!, route.line[i * 2 + 3]!];
    const [dx, dy] = [(x2 - x1) * scale, y2 - y1];
    const length = dx * dx + dy * dy;
    const share = length === 0 ? 0 : Math.min(Math.max((((lng - x1) * scale) * dx + (lat - y1) * dy) / length, 0), 1);
    const off = distance(lng, lat, x1 + (x2 - x1) * share, y1 + (y2 - y1) * share);
    if (off < best.off) best = { along: route.metresAt[i]! + (route.metresAt[i + 1]! - route.metresAt[i]!) * share, off };
  }
  return best;
}

/** Binary heap of junctions, cheapest first. */
class Heap {
  size = 0;
  private nodes = new Int32Array(4096);
  private costs = new Float32Array(4096);

  topCost(): number {
    return this.costs[0]!;
  }

  push(node: number, cost: number): void {
    if (this.size === this.nodes.length) {
      const nodes = new Int32Array(this.size * 2);
      const costs = new Float32Array(this.size * 2);
      nodes.set(this.nodes);
      costs.set(this.costs);
      [this.nodes, this.costs] = [nodes, costs];
    }
    const { nodes, costs } = this;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (costs[parent]! <= cost) break;
      nodes[i] = nodes[parent]!;
      costs[i] = costs[parent]!;
      i = parent;
    }
    nodes[i] = node;
    costs[i] = cost;
  }

  pop(): number {
    const { nodes, costs } = this;
    const top = nodes[0]!;
    const size = --this.size;
    const node = nodes[size]!;
    const cost = costs[size]!;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= size) break;
      if (child + 1 < size && costs[child + 1]! < costs[child]!) child += 1;
      if (costs[child]! >= cost) break;
      nodes[i] = nodes[child]!;
      costs[i] = costs[child]!;
      i = child;
    }
    nodes[i] = node;
    costs[i] = cost;
    return top;
  }
}

/** Rush hour: the big roads slow down most, and some parts of the city more than others. */
export function rushHour(city: City, strength = 1): (edge: number) => number {
  const slow: Record<(typeof ROAD_CLASSES)[number], number> = { trunk: 1.5, primary: 1.05, secondary: 0.75, tertiary: 0.4, link: 0.8, residential: 0.15 };
  const centres = [
    [51.411, 35.7575, 0.016, 1.2],
    [51.4238, 35.6755, 0.018, 1.3],
    [51.4335, 35.8035, 0.012, 1.1],
    [51.3905, 35.7015, 0.02, 1.15],
    [51.4265, 35.7285, 0.014, 0.9],
    [51.375, 35.7805, 0.012, 0.7],
  ] as const;
  return (edge) => {
    const line = city.edges.line[edge]!;
    const middle = Math.floor(line.length / 4) * 2;
    const [lng, lat] = [line[middle]!, line[middle + 1]!];
    const near = centres.reduce((sum, [x, y, size, weight]) => sum + weight * Math.exp(-(((lng - x) * 0.81) ** 2 + (lat - y) ** 2) / (2 * size * size)), 0);
    // Every street has its own luck, the same one each time.
    const luck = 0.7 + (((city.edges.name[edge]! + 1) * 2_654_435_761) % 1000) / 1600;
    // No junctions, shops or parked cars in a tunnel.
    const calm = city.edges.tunnel[edge] === 1 ? 0.45 : 1;
    return 1 + slow[ROAD_CLASSES[city.edges.road[edge]!]!] * (0.35 + Math.min(near, 1.3)) * luck * strength * calm;
  };
}

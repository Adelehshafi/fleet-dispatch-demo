/** Reads data/city.json: the streets of central and northern Tehran as a graph. */
import { isFa } from "./lang.ts";

export const ROAD_CLASSES = ["trunk", "primary", "secondary", "tertiary", "link", "residential"] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

/** South-west corner of the map, and grid steps per degree (about one metre each). */
export const ORIGIN = { lat: 35.655, lng: 51.33 };
export const SCALE = 100_000;

export interface CityFile {
  streets: string;
  names: string[];
  quarters: [name: string, x: number, y: number, big: number][];
}

/** data/names-en.json: the English name for the Persian one. Small streets often have none. */
export interface EnglishNames {
  streets: Record<string, string>;
  quarters: Record<string, string>;
}

export interface City {
  /** Longitude and latitude of every junction. */
  lng: Float64Array;
  lat: Float64Array;
  /** Junctions 0 … connected - 1 can all reach one another. */
  connected: number;
  edges: {
    count: number;
    from: Int32Array;
    to: Int32Array;
    /** Index in ROAD_CLASSES. */
    road: Uint8Array;
    oneway: Uint8Array;
    tunnel: Uint8Array;
    bridge: Uint8Array;
    /** Index in `names`. */
    name: Uint16Array;
    metres: Float32Array;
    /** Full line of the street: [lng, lat, lng, lat, …], both ends included. */
    line: Float64Array[];
  };
  names: string[];
  /** The same list as people read it. In English, a street without a known name is empty. */
  shown: string[];
  parks: number[][][];
  water: number[][][];
  /** Big roads around the area; there is no routing there. */
  outskirts: { trunk: boolean; line: number[][] }[];
  quarters: { name: string; lng: number; lat: number; big: boolean }[];
}

const RADIUS = 6_371_008.8;
const RAD = Math.PI / 180;

/** Distance over the ground between two places, in metres (haversine). */
export function distance(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lng2 - lng1) * RAD) / 2) ** 2;
  return 2 * RADIUS * Math.asin(Math.sqrt(a));
}

/** Direction from one place to another in degrees, 0 is north and 90 is east. */
export function bearing(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const x = (lng2 - lng1) * Math.cos(((lat1 + lat2) / 2) * RAD);
  return ((Math.atan2(x, lat2 - lat1) / RAD) + 360) % 360;
}

async function inflate(base64: string): Promise<Uint8Array> {
  const packed = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readCity(file: CityFile, english: EnglishNames): Promise<City> {
  const bytes = await inflate(file.streets);
  let at = 0;
  const unsigned = () => {
    let value = 0;
    let factor = 1;
    for (;;) {
      const byte = bytes[at++]!;
      value += (byte & 127) * factor;
      if (byte < 128) return value;
      factor *= 128;
    }
  };
  const signed = () => {
    const value = unsigned();
    return value % 2 === 1 ? -(value + 1) / 2 : value / 2;
  };
  const toLng = (x: number) => ORIGIN.lng + x / SCALE;
  const toLat = (y: number) => ORIGIN.lat + y / SCALE;

  const nodes = unsigned();
  const connected = unsigned();
  const x = new Int32Array(nodes);
  const y = new Int32Array(nodes);
  for (let i = 0; i < nodes; i += 1) {
    x[i] = (i > 0 ? x[i - 1]! : 0) + signed();
    y[i] = (i > 0 ? y[i - 1]! : 0) + signed();
  }

  const count = unsigned();
  const edges: City["edges"] = {
    count,
    from: new Int32Array(count),
    to: new Int32Array(count),
    road: new Uint8Array(count),
    oneway: new Uint8Array(count),
    tunnel: new Uint8Array(count),
    bridge: new Uint8Array(count),
    name: new Uint16Array(count),
    metres: new Float32Array(count),
    line: new Array<Float64Array>(count),
  };
  let from = 0;
  for (let i = 0; i < count; i += 1) {
    from += unsigned();
    const to = from + signed();
    const flags = unsigned();
    edges.from[i] = from;
    edges.to[i] = to;
    edges.road[i] = flags & 7;
    edges.oneway[i] = (flags >> 3) & 1;
    edges.tunnel[i] = (flags >> 4) & 1;
    edges.bridge[i] = (flags >> 5) & 1;
    edges.name[i] = unsigned();
    const between = unsigned();
    const line = new Float64Array((between + 2) * 2);
    let [px, py] = [x[from]!, y[from]!];
    line[0] = toLng(px);
    line[1] = toLat(py);
    let length = 0;
    for (let p = 1; p <= between + 1; p += 1) {
      if (p <= between) {
        px += signed();
        py += signed();
      } else {
        px = x[to]!;
        py = y[to]!;
      }
      line[p * 2] = toLng(px);
      line[p * 2 + 1] = toLat(py);
      length += distance(line[p * 2 - 2]!, line[p * 2 - 1]!, line[p * 2]!, line[p * 2 + 1]!);
    }
    edges.metres[i] = Math.max(length, 1);
    edges.line[i] = line;
  }

  const parks: number[][][] = [];
  const water: number[][][] = [];
  for (let left = unsigned(); left > 0; left -= 1) {
    const head = unsigned();
    const ring: number[][] = [];
    let [px, py] = [0, 0];
    for (let p = Math.floor(head / 2); p > 0; p -= 1) {
      px += signed();
      py += signed();
      ring.push([toLng(px), toLat(py)]);
    }
    if (ring[0]![0] !== ring.at(-1)![0] || ring[0]![1] !== ring.at(-1)![1]) ring.push(ring[0]!);
    (head % 2 === 1 ? water : parks).push(ring);
  }

  const outskirts: City["outskirts"] = [];
  for (let left = unsigned(); left > 0; left -= 1) {
    const head = unsigned();
    const line: number[][] = [];
    let [px, py] = [0, 0];
    for (let p = Math.floor(head / 2); p > 0; p -= 1) {
      px += signed();
      py += signed();
      line.push([toLng(px), toLat(py)]);
    }
    outskirts.push({ trunk: head % 2 === 1, line });
  }

  return {
    lng: Float64Array.from(x, toLng),
    lat: Float64Array.from(y, toLat),
    connected,
    edges,
    names: file.names,
    shown: isFa ? file.names : file.names.map((name) => english.streets[name] ?? ""),
    parks,
    water,
    outskirts,
    quarters: file.quarters.map(([name, qx, qy, big]) => ({ name: isFa ? name : (english.quarters[name] ?? name), lng: toLng(qx), lat: toLat(qy), big: big === 1 })),
  };
}

import { loadCity } from "../server/city.ts";
import { Network, rushHour } from "../core/network.ts";
import { World } from "../sim/world.ts";

/** Tuesday, 16:40 in Tehran. */
export const START = Date.parse("2026-12-22T13:10:00Z");
const city = await loadCity();

export const quiet = (): Network => new Network(city);
export function busy(): Network {
  const network = new Network(city);
  network.setTraffic(rushHour(city));
  return network;
}
export const world = (seed?: number): World => new World(new Network(city), START, seed);
export { city };

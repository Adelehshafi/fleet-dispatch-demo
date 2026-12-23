import { readFile } from "node:fs/promises";
import { readCity, type City, type CityFile, type EnglishNames } from "../core/city.ts";
import { Network, rushHour } from "../core/network.ts";
import type { CourierProfile, Hub } from "../core/types.ts";
import { BODY, COURIERS, HUBS } from "../sim/names.ts";
import { sampleIban } from "../sim/world.ts";

const read = async (file: string): Promise<unknown> => JSON.parse(await readFile(new URL(`../data/${file}`, import.meta.url), "utf8"));

export async function loadCity(): Promise<City> {
  return readCity((await read("city.json")) as CityFile, (await read("names-en.json")) as EnglishNames);
}

/** The same hubs and couriers as on the page. */
export async function sampleFleet(): Promise<{ network: Network; hubs: Hub[]; couriers: CourierProfile[] }> {
  const network = new Network(await loadCity());
  network.setTraffic(rushHour(network.city));
  const { lng, lat } = network.city;
  return {
    network,
    hubs: HUBS.map(({ at, ...hub }): Hub => {
      const node = network.nearest(...at);
      return { ...hub, node, lng: lng[node]!, lat: lat[node]! };
    }),
    couriers: COURIERS.map((courier, i): CourierProfile => ({ ...courier, ...BODY[courier.kind], iban: sampleIban(i + 1) })),
  };
}

import { distance } from "../core/city.ts";
import { metresAfter, rushHour, secondsTo, spotOn, type Network, type Route, junctionAhead } from "../core/network.ts";
import { T, isFa } from "../core/lang.ts";
import { nextFixIn } from "../core/polling.ts";
import { FleetService } from "../core/service.ts";
import { speedAt } from "../core/tracking.ts";
import type { CourierProfile, Hub, Order, Packet, Place, Priority, Stop } from "../core/types.ts";
import { BODY, COURIERS, CUSTOMERS, HUBS, SHOPS } from "./names.ts";

/** The same numbers every time, so the page starts the same way for everyone. */
export function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A phone on a courier's handlebar: it really moves, and the service hears about it only through messages. */
export interface Phone {
  id: string;
  profile: CourierProfile;
  lng: number;
  lat: number;
  heading: number;
  speed: number;
  route: Route | null;
  along: number;
  stops: Stop[];
  /** The list of the service this phone last saw. */
  seen: Stop[] | null;
  seenWay: number;
  /** Standing at a stop until then. */
  busyUntil: number;
  redUntil: number;
  stillSince: number;
  seq: number;
  nextFixAt: number;
  fixes: number;
  online: boolean;
  held: Packet[];
  actions: (() => void)[];
  battery: number;
  fuel: number;
  phase: number;
  /** Does what the plan says, but does not press the button at the door. */
  manual: boolean;
}

export interface Stage {
  profile: CourierProfile;
  hub: string;
  to: [number, number];
  priority: Priority;
  /** Seconds between the expected arrival and the promise. */
  slack: number;
  /** Metres from the start of the way to the customer. */
  startAt: (route: Route) => number;
}

/** The city, the couriers and the shops around the dispatch centre. */
export class World {
  readonly network: Network;
  readonly service: FleetService;
  readonly phones = new Map<string, Phone>();
  now: number;
  /** New orders stop at this many waiting ones. */
  maxWaiting = 9;
  private readonly random: () => number;
  private readonly doors: { node: number; name: number }[] = [];
  private nextOrderAt = 0;
  private lastTick = 0;
  private lastId = 9100;

  constructor(network: Network, start: number, seed = 1405) {
    this.network = network;
    this.now = start;
    this.random = randomFrom(seed);
    network.setTraffic(rushHour(network.city));
    this.service = new FleetService(network, HUBS.map((hub): Hub => {
      const node = network.nearest(...hub.at);
      return { ...hub, node, lng: network.city.lng[node]!, lat: network.city.lat[node]! };
    }));
    const { edges, names, shown, connected } = network.city;
    for (let edge = 0; edge < edges.count; edge += 1) {
      const name = names[edges.name[edge]!]!;
      if (edges.road[edge]! < 2 || edges.road[edge] === 4 || edges.tunnel[edge] === 1 || edges.from[edge]! >= connected || name.length < 3 || name.length > 24 || !/^[\u0600-\u06ff\u200c\s]+$/.test(name) || shown[edges.name[edge]!] === "") continue;
      this.doors.push({ node: edges.from[edge]!, name: edges.name[edge]! });
    }
    COURIERS.forEach((courier, i) => {
      const hub = this.service.hubs[i % 4]!;
      this.join({ ...courier, ...BODY[courier.kind], iban: sampleIban(i + 1) }, hub);
      const { tally } = this.service.couriers.get(courier.id)!;
      const drops = courier.kind === "bike" ? 9 + Math.floor(this.random() * 6) : 6 + Math.floor(this.random() * 5);
      Object.assign(tally, {
        delivered: drops, firstTry: drops - (this.random() < 0.3 ? 1 : 0), late: this.random() < 0.35 ? 1 : 0,
        metres: Math.round(drops * (2600 + this.random() * 1900)), doorSeconds: Math.round(drops * (95 + this.random() * 70)), returned: this.random() < 0.2 ? 1 : 0,
      });
    });
  }

  join(profile: CourierProfile, place: { lng: number; lat: number }): Phone {
    this.service.addCourier(profile);
    const phone: Phone = {
      id: profile.id, profile, lng: place.lng, lat: place.lat, heading: 0, speed: 0, route: null, along: 0, stops: [], seen: null, seenWay: 0, busyUntil: 0, redUntil: 0,
      stillSince: this.now, seq: 0, nextFixAt: 0, fixes: 0, online: true, held: [], actions: [], battery: 58 + this.random() * 40, fuel: 40 + this.random() * 55,
      phase: this.random() * 6.28, manual: false,
    };
    this.phones.set(profile.id, phone);
    this.send(phone);
    return phone;
  }

  /** Takes a courier and everything they carried out of the world; only for the test couriers. */
  retire(id: string): void {
    this.phones.delete(id);
    this.service.couriers.delete(id);
    for (const order of [...this.service.orders.values()]) if (order.courier === id) this.service.orders.delete(order.id);
    this.service.revision += 1;
  }

  // ---------------------------------------------------------------- orders

  /** `street` is an index in the names of the city. */
  place(node: number, street: number): Place {
    const { lng, lat, quarters, shown } = this.network.city;
    const [x, y] = [lng[node]!, lat[node]!];
    const near = quarters.reduce((best, quarter) => (distance(x, y, quarter.lng, quarter.lat) < distance(x, y, best.lng, best.lat) ? quarter : best));
    const name = shown[street]! || T("", "اصلی");
    const full = !isFa || /^(خیابان|بلوار|بزرگراه|میدان|کوچه|کوی|بن|پل|شهرک|گذر|راه)/.test(name) ? name : `خیابان ${name}`;
    return { node, lng: x, lat: y, label: full === "" ? near.name : `${full}${T(",", "،")} ${near.name}` };
  }

  /** The closest address to a point somebody touched on the map. */
  doorNear(lng: number, lat: number): Place {
    const { city } = this.network;
    const metres = (node: number) => distance(lng, lat, city.lng[node]!, city.lat[node]!);
    const door = this.doors.reduce((best, item) => (metres(item.node) < metres(best.node) ? item : best));
    return this.place(door.node, door.name);
  }

  order(): Order | null {
    // Every other fresh order becomes an ordinary one: three refrigerated trucks cannot carry more.
    const first = this.pick(SHOPS);
    const shop = first.priority === "fresh" && this.random() < 0.6 ? this.pick(SHOPS.filter((item) => item.priority !== "fresh")) : first;
    const hub = this.pick(this.service.hubs);
    const reach = shop.priority === "express" ? 3300 : 5200;
    for (let tries = 0; tries < 400; tries += 1) {
      const door = this.pick(this.doors);
      const metres = distance(hub.lng, hub.lat, this.network.city.lng[door.node]!, this.network.city.lat[door.node]!);
      if (metres > reach || metres < 700) continue;
      const [least, most] = shop.units;
      return this.add({ shop: shop.name, hub: hub.id, priority: shop.priority, to: this.place(door.node, door.name), units: least + Math.floor(this.random() * (most - least + 1)) });
    }
    return null;
  }

  /** Where orders came from in the last weeks, for the heat map: more of them close to the shops. */
  demand(count: number): [number, number][] {
    const random = randomFrom(7);
    const { lng, lat } = this.network.city;
    const points: [number, number][] = [];
    while (points.length < count) {
      const { node } = this.doors[Math.floor(random() * this.doors.length)]!;
      const metres = Math.min(...this.service.hubs.map((hub) => distance(hub.lng, hub.lat, lng[node]!, lat[node]!)));
      if (random() < Math.exp(-((metres / 1900) ** 2))) points.push([lng[node]!, lat[node]!]);
    }
    return points;
  }

  add(input: { shop: string; hub: string; to: Place; priority: Priority; units: number; promisedIn?: number }): Order {
    this.lastId += 1 + Math.floor(this.random() * 3);
    const promise = { express: 45, fresh: 120, normal: 180 }[input.priority] * 60;
    return this.service.addOrder({
      id: `ORD-${String(this.lastId)}`, shop: input.shop, customer: this.pick(CUSTOMERS), hub: input.hub, to: input.to, priority: input.priority, units: input.units,
      promisedAt: this.now + (input.promisedIn ?? promise) * 1000, code: String(Math.floor(this.random() * 10_000)).padStart(4, "0"),
    }, this.now);
  }

  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.random() * list.length)]!;
  }

  // ---------------------------------------------------------------- time

  /** Moves the whole city forward. */
  run(seconds: number): void {
    for (let left = seconds; left > 1e-6; left -= 1) this.step(Math.min(left, 1));
  }

  private step(seconds: number): void {
    this.now += seconds * 1000;
    this.phones.forEach((phone) => this.move(phone, seconds));
    if (this.now >= this.nextOrderAt) {
      this.nextOrderAt = this.now + (45 + this.random() * 75) * 1000;
      const waiting = [...this.service.orders.values()].filter((order) => order.status === "waiting").length;
      if (waiting < this.maxWaiting) this.order();
    }
    if (this.now - this.lastTick >= 2000) {
      this.lastTick = this.now;
      this.service.tick(this.now);
    }
  }

  private move(phone: Phone, seconds: number): void {
    const { now } = this;
    if (phone.online) this.sync(phone);
    const [stop] = phone.stops;
    let metres = 0;
    if (phone.busyUntil > 0) {
      if (now >= phone.busyUntil && !(phone.manual && stop?.kind === "drop")) this.finish(phone);
    } else if (stop && phone.route) {
      if (now > phone.redUntil && this.random() < seconds / 320 && phone.along > 150 && phone.route.metres - phone.along > 200) phone.redUntil = now + (12 + this.random() * 28) * 1000;
      const pace = now < phone.redUntil ? 0 : 1 + 0.16 * Math.sin(now / 71_000 + phone.phase) + 0.08 * Math.sin(now / 23_000 + phone.phase * 2);
      const along = Math.min(metresAfter(phone.route, secondsTo(phone.route, phone.along) + seconds * pace), phone.route.metres);
      metres = along - phone.along;
      phone.along = along;
      const spot = spotOn(phone.route, along);
      Object.assign(phone, { lng: spot.lng, lat: spot.lat, heading: spot.heading, speed: pace === 0 ? 0 : speedAt(phone.route, along) * pace });
      if (along >= phone.route.metres - 1) this.arrive(phone, stop);
    }
    if (metres > 0) {
      phone.stillSince = now;
      phone.fuel = Math.max(phone.fuel - (metres / 1000) * (phone.profile.kind === "bike" ? 0.22 : 0.16), 6);
      const courier = this.service.couriers.get(phone.id);
      if (courier) courier.tally.metres += metres;
    } else phone.speed = 0;
    phone.battery = Math.max(phone.battery - seconds * 0.0016, 9);
    if (now >= phone.nextFixAt) this.send(phone);
  }

  private sync(phone: Phone): void {
    const courier = this.service.couriers.get(phone.id);
    if (!courier || (courier.stops === phone.seen && courier.way === phone.seenWay)) return;
    const sameWay = courier.way === phone.seenWay;
    phone.seen = courier.stops;
    phone.seenWay = courier.way;
    const same = (a: Stop | undefined, b: Stop | undefined) => a?.kind === b?.kind && a?.node === b?.node;
    const keep = same(phone.stops[0], courier.stops[0]) && (phone.busyUntil > 0 || (sameWay && phone.route !== null));
    phone.stops = courier.stops;
    if (keep) return;
    phone.busyUntil = 0;
    this.lead(phone);
  }

  private lead(phone: Phone): void {
    const [stop] = phone.stops;
    phone.route = !stop ? null
      : phone.route && phone.along < phone.route.metres ? this.network.reroute(phone.route, phone.along, stop.node)
        : this.network.routeFrom(phone.lng, phone.lat, stop.node, phone.profile.kind);
    phone.along = 0;
    phone.nextFixAt = Math.min(phone.nextFixAt, this.now + 2000);
  }

  private arrive(phone: Phone, stop: Stop): void {
    phone.busyUntil = this.now + stop.service * (0.7 + this.random() * 0.6) * 1000;
    phone.route = null;
    const at = this.now;
    this.act(phone, () => { this.service.arrive(phone.id, at); });
  }

  private finish(phone: Phone): void {
    const [stop, ...rest] = phone.stops;
    if (!stop) return;
    const at = this.now;
    phone.busyUntil = 0;
    phone.stops = rest;
    phone.route = null;
    if (stop.kind === "pickup") this.act(phone, () => { this.service.pickup(phone.id, at); });
    else if (stop.kind === "return") this.act(phone, () => { this.service.handBack(phone.id, at); });
    else {
      const order = this.service.orders.get(stop.orders[0]!);
      const { lng, lat } = phone;
      this.act(phone, () => {
        if (order) this.service.deliver({ order: order.id, courier: phone.id, code: order.code, lng, lat, accuracy: 9, key: `${order.id}-door` }, at);
      });
    }
    // Without signal the phone carries on with the list it has.
    if (!phone.online) this.lead(phone);
  }

  private act(phone: Phone, action: () => void): void {
    if (phone.online) action();
    else phone.actions.push(action);
  }

  private send(phone: Phone): void {
    const angle = this.random() * 6.283;
    const wobble = this.random() * 7;
    phone.seq += 1;
    phone.fixes += 1;
    const packet: Packet = {
      courier: phone.id, seq: phone.seq, at: this.now, accuracy: 5 + this.random() * 9, speed: phone.speed, battery: phone.battery, fuel: phone.fuel,
      lng: phone.lng + (Math.cos(angle) * wobble) / 90_400, lat: phone.lat + (Math.sin(angle) * wobble) / 110_950,
      next: phone.route ? junctionAhead(phone.route, phone.along).node : -1,
    };
    phone.nextFixAt = this.now + nextFixIn({
      speed: phone.speed, battery: phone.battery, stillFor: (this.now - phone.stillSince) / 1000,
      metresToStop: phone.route ? phone.route.metres - phone.along : Infinity,
    }) * 1000;
    if (phone.online) this.service.receive(packet, this.now);
    else if (!this.underground(phone)) phone.held.push(packet);
  }

  underground(phone: Phone): boolean {
    return phone.route !== null && this.network.isLongTunnel(spotOn(phone.route, phone.along).edge);
  }

  /** Cuts or restores a phone's connection. What it stored meanwhile is sent in the right order. */
  connect(phone: Phone, online: boolean): number {
    phone.online = online;
    if (!online) return 0;
    const count = phone.held.length + phone.actions.length;
    this.send(phone);
    phone.held.splice(0).forEach((packet) => { this.service.receive(packet, this.now); });
    phone.actions.splice(0).forEach((action) => { action(); });
    return count;
  }

  // ---------------------------------------------------------------- the stage for the scenarios

  /** Puts a test courier on the road with one parcel, at a chosen point of the way. */
  stage({ profile, hub: hubId, to, priority, slack, startAt }: Stage): { phone: Phone; order: Order } {
    this.retire(profile.id);
    const hub = this.service.hub(hubId);
    const phone = this.join(profile, hub);
    const node = this.network.nearest(...to);
    const { edges } = this.network.city;
    const door = this.doors.find((item) => item.node === node);
    const street = door?.name ?? edges.name[edges.from.indexOf(node)] ?? 0;
    const way = this.network.route(hub.node, node, profile.kind)!;
    const along = startAt(way);
    const order = this.add({
      shop: SHOPS.find((shop) => shop.priority === priority)!.name, hub: hub.id, to: this.place(node, street), priority, units: 1,
      promisedIn: way.seconds - secondsTo(way, along) + slack,
    });
    this.service.assign(order.id, profile.id, order.version, this.now);
    this.service.arrive(profile.id, this.now);
    this.service.pickup(profile.id, this.now);
    const courier = this.service.couriers.get(profile.id)!;
    const spot = spotOn(way, along);
    Object.assign(phone, { route: way, along, lng: spot.lng, lat: spot.lat, heading: spot.heading, stops: courier.stops, seen: courier.stops, seenWay: courier.way, busyUntil: 0, speed: speedAt(way, along), stillSince: this.now });
    courier.tracker.fix = null;
    courier.tracker.follow(way, along);
    this.send(phone);
    order.warned = false;
    this.service.schedule(this.now);
    return { phone, order };
  }

  /** A quarter of an hour of work, so the map is alive when the page opens. */
  warmUp(): void {
    const waiting = () => [...this.service.orders.values()].filter((order) => order.status === "waiting").length;
    for (let i = 0; i < 17; i += 1) this.order();
    this.service.dispatch(this.now);
    this.run(420);
    while (waiting() < 9) this.order();
    this.service.dispatch(this.now);
    this.run(330);
    while (waiting() < 6) this.order();
    this.run(20);
    this.service.lastReport = null;
  }
}

/** Valid check digits, bank code 000: this account cannot exist. */
export function sampleIban(number: number): string {
  const account = `000${String(number).padStart(19, "0")}`;
  const rest = [...`${account}182700`].reduce((sum, digit) => (sum * 10 + Number(digit)) % 97, 0);
  return `IR${String(98 - rest).padStart(2, "0")}${account}`;
}

import { distance } from "./city.ts";
import { DROP_SECONDS, PICKUP_SECONDS, compare, insert, insertStop, score, solve, without, type Choice, type Job, type PlanStop, type Runner } from "./dispatch.ts";
import { nearestNeighbour } from "./legacy.ts";
import { junctionAhead, secondsTo, type Network } from "./network.ts";
import { emptyTally, type Tally } from "./payout.ts";
import { T } from "./lang.ts";
import { clock, counted, digits, inMinutes, km, minutes, money, orderNumber } from "./text.ts";
import { Tracker, type Estimate } from "./tracking.ts";
import type { Answer, CourierProfile, Hub, LogEntry, Order, Packet, Place, Priority, Stop } from "./types.ts";

export const WRONG_CODE_LIMIT = 5;
/** A courier may close an order this close to the door, plus the error of the GPS. */
export const DOOR_METRES = 120;
/** Cancelling after pickup costs the way back, and never less than this. */
const RETURN_BASE = 300_000;
const RETURN_PER_KM = 45_000;
const GIFT = 500_000;
const GIFT_AFTER_SECONDS = 300;

/** An order that still waits this long before its promise is handed out without asking. */
const GUARD_SECONDS: Record<Priority, number> = { express: 34 * 60, fresh: 85 * 60, normal: 110 * 60 };

const WEIGHT: Record<Priority, number> = { express: 3, fresh: 2, normal: 1 };

export interface Courier {
  profile: CourierProfile;
  tracker: Tracker;
  stops: Stop[];
  /** Grows when the phone should plan its way again: a new first stop, or a closed street. */
  way: number;
  /** Milliseconds; null while driving. */
  arrivedAt: number | null;
  /** Expected arrival at each stop. */
  etas: number[];
  onDuty: boolean;
  battery: number;
  fuel: number;
  tally: Tally;
  /** The hub whose fence the courier is in. */
  inside: string | null;
  signal: Estimate["signal"];
  /** Points that were refused in a row, for the alert about a broken GPS. */
  strays: number;
}

export interface NewOrder {
  id: string;
  shop: string;
  customer: string;
  hub: string;
  to: Place;
  priority: Priority;
  units: number;
  promisedAt: number;
  code: string;
}

export interface PlanFigures {
  /** Extra seconds and metres on the road for these orders. */
  seconds: number;
  metres: number;
  late: number;
}

export interface DispatchReport {
  at: number;
  /** Real milliseconds the calculation took. */
  took: number;
  assigned: { order: string; courier: string; choices: Choice[] }[];
  unplaced: string[];
  ours: PlanFigures;
  /** The same orders given to the closest courier, one after the other. */
  nearest: PlanFigures;
}

export interface Gap {
  courier: string;
  seconds: number;
  /** How far the guess was from the real place when the signal came back. */
  error: number;
}

export interface Snapshot {
  orders: Order[];
  couriers: Pick<Courier, "profile" | "stops" | "arrivedAt" | "onDuty" | "tally">[];
}

export interface Message {
  at: number;
  order: string;
  text: string;
}

type Listener = (entry: LogEntry) => void;

const refuse = (status: number, reason: string) => ({ ok: false, status, reason }) as const;

/**
 * The dispatch centre. It knows only what phones and people tell it,
 * so the same class runs behind the WebSocket server and inside the live page.
 */
export class FleetService {
  readonly network: Network;
  readonly hubs: Hub[];
  readonly couriers = new Map<string, Courier>();
  readonly orders = new Map<string, Order>();
  readonly messages: Message[] = [];
  readonly gaps: Gap[] = [];
  lastReport: DispatchReport | null = null;
  /** Grows with every change that a screen should show. */
  revision = 0;
  /** How fast the fleet really drives compared with the plan, learned on the way. */
  fleetPace = 0.95;
  private readonly listeners = new Set<Listener>();
  private entries = 0;
  private guardedAt = 0;
  private readonly done = new Map<string, Answer<{ flagged: boolean }>>();

  constructor(network: Network, hubs: Hub[]) {
    this.network = network;
    this.hubs = hubs;
  }

  listen(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private log(entry: Omit<LogEntry, "id" | "courier" | "order" | "text"> & Partial<Pick<LogEntry, "courier" | "order" | "text">>): void {
    this.entries += 1;
    if (entry.topic !== "location") this.revision += 1;
    const full: LogEntry = { courier: null, order: null, text: null, ...entry, id: this.entries };
    this.listeners.forEach((listener) => listener(full));
  }

  // ---------------------------------------------------------------- people and orders

  addCourier(profile: CourierProfile): Courier {
    const courier: Courier = {
      profile, tracker: new Tracker(), stops: [], way: 0, arrivedAt: null, etas: [], onDuty: true, battery: 100, fuel: 100,
      tally: emptyTally(), inside: null, signal: "live", strays: 0,
    };
    this.couriers.set(profile.id, courier);
    return courier;
  }

  addOrder(input: NewOrder, now: number): Order {
    const known = this.orders.get(input.id);
    if (known) return known;
    const order: Order = {
      ...input, createdAt: now, status: "waiting", courier: null, version: 1, wrongCodes: 0, locked: false, review: null,
      pickedUpAt: null, closedAt: null, eta: null, warned: false, gift: 0, returnFee: 0,
    };
    this.orders.set(order.id, order);
    this.log({
      at: now, topic: "order", level: "info", line: "POST /v1/orders", order: order.id,
      body: { order: order.id, shop: order.shop, priority: order.priority, units: order.units, promised_at: iso(order.promisedAt) },
    });
    return order;
  }

  hub(id: string | null): Hub {
    return this.hubs.find((hub) => hub.id === id) ?? this.hubs[0]!;
  }

  private change(order: Order, status: Order["status"], now: number, extra: Record<string, unknown> = {}): void {
    order.status = status;
    order.version += 1;
    this.log({
      at: now, topic: "order", level: status === "delivered" ? "good" : status === "cancelled" ? "warn" : "info",
      line: `POST /v1/orders/${order.id}/status`, order: order.id, courier: order.courier,
      body: { order: order.id, status, version: order.version, courier: order.courier, ...extra },
    });
  }

  /** The code goes to the customer only, never into the log. */
  private tell(order: Order, now: number, text: string): void {
    this.messages.push({ at: now, order: order.id, text });
    if (this.messages.length > 300) this.messages.shift();
    this.log({ at: now, topic: "order", level: "info", line: "POST /v1/messages", order: order.id, body: { order: order.id, channel: "sms", text: text.replace(digits(order.code), "••••") } });
  }

  /** Everything a restart must not lose. Positions come from the phones again. */
  snapshot(): Snapshot {
    return {
      orders: [...this.orders.values()],
      couriers: [...this.couriers.values()].map(({ profile, stops, arrivedAt, onDuty, tally }) => ({ profile, stops, arrivedAt, onDuty, tally })),
    };
  }

  restore(snapshot: Snapshot, positions: Packet[], now: number): void {
    for (const order of snapshot.orders) this.orders.set(order.id, order);
    for (const { profile, stops, arrivedAt, onDuty, tally } of snapshot.couriers) {
      const courier = Object.assign(this.addCourier(profile), { stops, arrivedAt, onDuty, tally });
      const packet = positions.find((item) => item.courier === profile.id);
      if (!packet) continue;
      courier.tracker.accept(packet);
      Object.assign(courier, { battery: packet.battery, fuel: packet.fuel });
      if (arrivedAt === null) this.lead(courier, now);
      else courier.tracker.busy = true;
    }
    this.schedule(now);
  }

  // ---------------------------------------------------------------- positions

  receive(packet: Packet, now: number): void {
    const courier = this.couriers.get(packet.courier);
    if (!courier) return;
    const { tracker, profile } = courier;
    const guess = tracker.fix ? tracker.estimate(now) : null;
    const verdict = tracker.accept(packet);
    this.log({
      at: now, topic: "location", level: verdict === "ok" ? "info" : verdict === "old" ? "info" : "warn", courier: profile.id,
      line: `WSS /v1/fleet/couriers/${profile.id}/location`,
      body: {
        seq: packet.seq, lat: Number(packet.lat.toFixed(5)), lng: Number(packet.lng.toFixed(5)), speed: Math.round(packet.speed * 3.6),
        accuracy: Math.round(packet.accuracy), battery: Math.round(packet.battery), ...(verdict === "ok" ? {} : { refused: verdict }),
      },
    });
    if (verdict === "old") return;
    courier.battery = packet.battery;
    courier.fuel = packet.fuel;
    if (verdict === "jump") {
      courier.strays += 1;
      if (courier.strays === 1) {
        const metres = distance(tracker.fix!.lng, tracker.fix!.lat, packet.lng, packet.lat);
        this.log({
          at: now, topic: "alert", level: "warn", line: "EVENT position.refused", courier: profile.id, body: { courier: profile.id, metres: Math.round(metres), reason: "impossible_speed" },
          text: T(`GPS for ${profile.name} suddenly jumped ${km(metres)}. The position was rejected.`, `GPS ${profile.name} ناگهان ${km(metres)} پرید. این نقطه پذیرفته نشد.`),
        });
      }
      return;
    }
    courier.strays = 0;
    if (guess && courier.signal !== "live" && now - packet.at < 60_000) {
      const error = distance(guess.lng, guess.lat, packet.lng, packet.lat);
      this.gaps.push({ courier: profile.id, seconds: guess.silence, error });
      courier.signal = "live";
      this.log({
        at: now, topic: "alert", level: "good", line: "EVENT courier.signal_back", courier: profile.id,
        body: { courier: profile.id, silent_seconds: Math.round(guess.silence), guess_error_metres: Math.round(error) },
        text: T(`Contact with ${profile.name} is back after ${inMinutes(guess.silence)}. The estimated position was off by ${km(error)}.`, `ارتباط ${profile.name} پس از ${minutes(guess.silence)} برگشت. خطای حدس سامانه ${km(error)} بود.`),
      });
    }
    if (verdict === "off_route" && courier.stops[0]) {
      tracker.follow(this.network.routeFrom(packet.lng, packet.lat, courier.stops[0].node, profile.kind, packet.next));
      this.revision += 1;
    }
    if (verdict !== "blurry") this.fence(courier, packet, now);
  }

  /** Notices a courier entering or leaving a hub. The way out is wider, so standing on the line does not ring twice. */
  private fence(courier: Courier, packet: Packet, now: number): void {
    const metres = (hub: Hub) => distance(hub.lng, hub.lat, packet.lng, packet.lat);
    const { profile } = courier;
    const event = (hub: Hub, name: "entered" | "left") =>
      this.log({ at: now, topic: "dispatch", level: "info", line: `EVENT geofence.${name}`, courier: profile.id, body: { courier: profile.id, hub: hub.id, metres: Math.round(metres(hub)) } });
    if (courier.inside) {
      const hub = this.hub(courier.inside);
      if (metres(hub) <= hub.radius * 1.25) return;
      courier.inside = null;
      event(hub, "left");
    }
    const hub = this.hubs.find((item) => metres(item) <= item.radius);
    if (hub) {
      courier.inside = hub.id;
      event(hub, "entered");
    }
  }

  // ---------------------------------------------------------------- planning

  private planStop = (stop: Stop): PlanStop => {
    const orders = stop.orders.map((id) => this.orders.get(id)!);
    const units = orders.reduce((sum, order) => sum + order.units, 0);
    const [first] = orders;
    return {
      kind: stop.kind, node: stop.node, hub: stop.hub, orders: stop.orders, service: stop.service,
      units: stop.kind === "pickup" ? units : -units,
      promisedAt: stop.kind === "drop" ? first!.promisedAt / 1000 : 0,
      weight: stop.kind === "drop" ? WEIGHT[first!.priority] : 0,
    };
  };

  private realStop = (stop: PlanStop): Stop => {
    const place: Place = stop.kind === "drop" ? this.orders.get(stop.orders[0]!)!.to : this.hub(stop.hub);
    return { kind: stop.kind, hub: stop.hub, orders: stop.orders, node: place.node, lng: place.lng, lat: place.lat, label: place.label, service: stop.service };
  };

  private job = (order: Order): Job => ({
    id: order.id, hub: order.hub, hubNode: this.hub(order.hub).node, node: order.to.node, units: order.units,
    cold: order.priority === "fresh", promisedAt: order.promisedAt / 1000, weight: WEIGHT[order.priority],
  });

  /** A courier as the planner sees one: where the next free decision is, and when. */
  private runner(courier: Courier, now: number): Runner {
    const { profile, tracker, stops } = courier;
    const here = tracker.estimate(now);
    let node: number;
    let readyAt = now / 1000;
    let fixed = 0;
    if (courier.arrivedAt !== null && stops[0]) {
      // Someone at a door finishes there first.
      node = stops[0].node;
      fixed = 1;
    } else if (tracker.route) {
      const ahead = junctionAhead(tracker.route, here.along);
      node = ahead.node;
      readyAt += (secondsTo(tracker.route, ahead.along) - secondsTo(tracker.route, here.along)) / tracker.pace;
    } else node = this.network.nearest(here.lng, here.lat);
    return {
      id: profile.id, kind: profile.kind, node, readyAt, capacity: profile.capacity, maxOrders: profile.maxOrders, cold: profile.cold, fixed,
      load: this.onBoard(courier).reduce((sum, order) => sum + order.units, 0),
      stops: stops.map(this.planStop),
    };
  }

  onBoard(courier: Courier): Order[] {
    return [...this.orders.values()].filter((order) => order.courier === courier.profile.id && (order.status === "on_board" || order.status === "returning"));
  }

  private runners(now: number): Runner[] {
    return [...this.couriers.values()]
      .filter((courier) => courier.onDuty && courier.tracker.fix && courier.signal !== "lost" && courier.battery > 5)
      .map((courier) => this.runner(courier, now));
  }

  private travel = (from: number, to: number, kind: Runner["kind"]): number => this.network.seconds(from, to, kind);

  private setStops(courier: Courier, stops: Stop[], now: number): void {
    const before = courier.stops[0];
    courier.stops = stops;
    const next = stops[0];
    if (next && courier.arrivedAt !== null && before && next.node === before.node && next.kind === before.kind) return;
    courier.arrivedAt = null;
    courier.tracker.busy = false;
    this.lead(courier, now);
  }

  /** Plans the way to the first stop. */
  private lead(courier: Courier, now: number): void {
    const { tracker, profile } = courier;
    courier.way += 1;
    const next = courier.stops[0];
    if (!next || !tracker.fix) {
      tracker.follow(null);
      return;
    }
    const here = tracker.estimate(now);
    tracker.follow(
      tracker.route && here.along < tracker.route.metres
        ? this.network.reroute(tracker.route, here.along, next.node)
        : this.network.routeFrom(tracker.fix.lng, tracker.fix.lat, next.node, profile.kind),
      0, now);
    // The guess must not jump back: the new way starts here and now.
    if (tracker.fix.at < now) tracker.fix = { ...tracker.fix, lng: here.lng, lat: here.lat, at: now };
  }

  private figures(runners: Runner[], lists: Map<string, PlanStop[]>, ids: Set<string>): PlanFigures {
    const total: PlanFigures = { seconds: 0, metres: 0, late: 0 };
    for (const runner of runners) {
      const list = lists.get(runner.id)!;
      if (list === runner.stops) continue;
      const [before, after] = [score(runner, runner.stops, this.travel), score(runner, list, this.travel)];
      total.seconds += after.drive - before.drive;
      total.metres += this.length(runner, list) - this.length(runner, runner.stops);
      list.forEach((stop, i) => {
        if (stop.kind === "drop" && ids.has(stop.orders[0]!) && after.arrivals[i]! > stop.promisedAt) total.late += 1;
      });
    }
    return total;
  }

  private length(runner: Runner, stops: PlanStop[]): number {
    let from = runner.node;
    return stops.reduce((sum, stop) => {
      const metres = this.network.route(from, stop.node, runner.kind)?.metres ?? 0;
      from = stop.node;
      return sum + metres;
    }, 0);
  }

  /** Gives every waiting order to the courier who can bring it with the least extra driving. */
  dispatch(now: number): DispatchReport {
    const started = performance.now();
    const waiting = [...this.orders.values()].filter((order) => order.status === "waiting");
    const jobs = waiting.map(this.job);
    const runners = this.runners(now);
    const plan = solve(runners, jobs, this.travel);
    const took = performance.now() - started;
    const ids = new Set(plan.placed.keys());
    const placed = jobs.filter((job) => ids.has(job.id));
    const { lng, lat } = this.network.city;
    const naive = nearestNeighbour(runners, placed, (a, b) => distance(lng[a]!, lat[a]!, lng[b]!, lat[b]!));
    const report: DispatchReport = {
      at: now, took, unplaced: plan.unplaced,
      assigned: placed.map((job) => ({ order: job.id, courier: plan.placed.get(job.id)!, choices: compare(runners, plan.lists, job, this.travel).slice(0, 4) })),
      ours: this.figures(runners, plan.lists, ids),
      nearest: this.figures(runners, naive, ids),
    };
    for (const [id, courier] of plan.placed) {
      const order = this.orders.get(id)!;
      order.courier = courier;
      this.change(order, "assigned", now);
    }
    for (const runner of runners) {
      const list = plan.lists.get(runner.id)!;
      if (list !== runner.stops) this.setStops(this.couriers.get(runner.id)!, list.map(this.realStop), now);
    }
    if (placed.length > 0) {
      this.lastReport = report;
      this.log({
        at: now, topic: "dispatch", level: "good", line: "EVENT dispatch.batch_optimized",
        body: { orders: placed.length, couriers: new Set(plan.placed.values()).size, latency_ms: Math.round(took), metres: Math.round(report.ours.metres), nearest_neighbour_metres: Math.round(report.nearest.metres) },
      });
    }
    this.schedule(now);
    return report;
  }

  /** When nobody pressed the button and a promise is about to become impossible, the centre acts by itself. */
  guard(now: number): DispatchReport | null {
    const urgent = [...this.orders.values()].filter((order) => order.status === "waiting" && order.promisedAt - now < GUARD_SECONDS[order.priority] * 1000);
    if (urgent.length === 0 || now - this.guardedAt < 120_000) return null;
    this.guardedAt = now;
    const report = this.dispatch(now);
    return report.assigned.length > 0 ? report : null;
  }

  /** Takes the last automatic dispatch back, except for what is already on the way. */
  undo(now: number): number {
    const orders = (this.lastReport?.assigned ?? []).map((item) => this.orders.get(item.order)!).filter((order) => order.status === "assigned");
    orders.forEach((order) => this.unassign(order, now));
    this.lastReport = null;
    this.schedule(now);
    return orders.length;
  }

  private unassign(order: Order, now: number): void {
    const courier = this.couriers.get(order.courier!)!;
    order.courier = null;
    order.eta = null;
    this.change(order, "waiting", now);
    this.setStops(courier, this.remove(courier, order.id), now);
  }

  private remove(courier: Courier, order: string): Stop[] {
    return without(courier.stops.map(this.planStop), order, 0).map(this.realStop);
  }

  /** Every courier with what this order would mean for them, best first. */
  options(orderId: string, now: number): Choice[] {
    const order = this.orders.get(orderId)!;
    const runners = this.runners(now);
    return compare(runners, new Map(runners.map((runner) => [runner.id, runner.stops])), this.job(order), this.travel);
  }

  /**
   * A manager gives an order to a courier by hand.
   * `version` is what the manager saw; if somebody changed the order since, nothing happens.
   */
  assign(orderId: string, courierId: string, version: number, now: number): Answer {
    const order = this.orders.get(orderId);
    const courier = this.couriers.get(courierId);
    if (!order || !courier?.onDuty) return refuse(404, T("This order or courier was not found.", "این سفارش یا سفیر پیدا نشد."));
    if (order.version !== version) {
      const holder = order.courier ? this.couriers.get(order.courier)!.profile.name : null;
      return refuse(409, holder ? T(`A colleague just gave this order to ${holder}.`, `همین حالا همکارتان این سفارش را به ${holder} سپرد.`) : T("This order has just changed. Please take another look.", "این سفارش همین حالا تغییر کرد. دوباره نگاه کنید."));
    }
    if (order.status !== "waiting" && order.status !== "assigned") return refuse(409, T("This order is no longer at the hub.", "این سفارش دیگر در انبار نیست."));
    if (order.courier === courierId) return { ok: true };
    const runner = this.runner(courier, now);
    const result = insert(runner, runner.stops, this.job(order), this.travel);
    if (!result) {
      return refuse(422, order.priority === "fresh" && !courier.profile.cold ? T(`${courier.profile.name} has no refrigerator, and this order is perishable.`, `${courier.profile.name} یخچال ندارد و این سفارش فاسدشدنی است.`) : T(`${courier.profile.name} has no room for this order.`, `در خودروی ${courier.profile.name} جا نیست.`));
    }
    if (order.courier) this.unassign(order, now);
    order.courier = courierId;
    this.change(order, "assigned", now, { by: "manager" });
    this.setStops(courier, result.stops.map(this.realStop), now);
    this.schedule(now);
    return { ok: true };
  }

  // ---------------------------------------------------------------- what the courier does

  arrive(courierId: string, now: number): void {
    const courier = this.couriers.get(courierId)!;
    const [stop] = courier.stops;
    if (!stop || courier.arrivedAt !== null) return;
    courier.arrivedAt = now;
    courier.tracker.busy = true;
    courier.tracker.heardAt = Math.max(courier.tracker.heardAt, now);
    if (courier.tracker.fix) courier.tracker.fix = { ...courier.tracker.fix, lng: stop.lng, lat: stop.lat, at: Math.max(now, courier.tracker.fix.at) };
    this.log({ at: now, topic: "order", level: "info", line: "EVENT courier.arrived", courier: courierId, body: { courier: courierId, stop: stop.kind, orders: stop.orders } });
  }

  private leave(courier: Courier, now: number): void {
    if (courier.arrivedAt !== null && courier.stops[0]?.kind === "drop") courier.tally.doorSeconds += (now - courier.arrivedAt) / 1000;
    courier.stops = courier.stops.slice(1);
    courier.arrivedAt = null;
    courier.tracker.busy = false;
    courier.tracker.follow(null);
    this.lead(courier, now);
    this.schedule(now);
  }

  pickup(courierId: string, now: number): Answer {
    const courier = this.couriers.get(courierId)!;
    const [stop] = courier.stops;
    if (stop?.kind !== "pickup") return refuse(409, T("There is nothing to pick up here.", "اینجا چیزی برای تحویل گرفتن نیست."));
    for (const id of stop.orders) {
      const order = this.orders.get(id)!;
      order.pickedUpAt = now;
      this.change(order, "on_board", now);
      this.tell(order, now, T(`Your order from ${order.shop} is on its way. Delivery code: ${digits(order.code)}`, `سفارش شما از ${order.shop} راه افتاد. کد تحویل: ${digits(order.code)}`));
    }
    this.leave(courier, now);
    return { ok: true };
  }

  /**
   * Closes an order at the door. `key` makes a repeated request harmless.
   * Far from the address, the customer's code is the only proof, and a manager still gets to see it.
   */
  deliver(input: { order: string; courier: string; code: string | null; lng: number; lat: number; accuracy: number; key: string }, now: number): Answer<{ flagged: boolean }> {
    const known = this.done.get(input.key);
    if (known) return known;
    const order = this.orders.get(input.order);
    const courier = this.couriers.get(input.courier);
    if (!order || !courier || order.courier !== input.courier) return refuse(404, T("This order is not on this courier’s list.", "این سفارش در فهرست این سفیر نیست."));
    if (order.status !== "on_board") return refuse(409, order.status === "delivered" ? T("This order has already been delivered.", "این سفارش قبلاً تحویل شده است.") : T("This order has been canceled.", "این سفارش لغو شده است."));
    if (order.locked) return refuse(423, T("This order is locked, and only a manager can unlock it.", "این سفارش قفل است و فقط مدیر می‌تواند آن را باز کند."));
    const metres = distance(input.lng, input.lat, order.to.lng, order.to.lat);
    const far = metres > DOOR_METRES + Math.min(input.accuracy, 80);
    const { name } = courier.profile;
    if (input.code === null || input.code !== order.code) {
      const wrong = input.code !== null;
      if (wrong) order.wrongCodes += 1;
      if (far) order.review = T(`${name} tried to mark the order as delivered ${km(metres)} from the address.`, `${name} تحویل را در ${km(metres)} مقصد ثبت کرد.`);
      if (order.wrongCodes >= WRONG_CODE_LIMIT) {
        order.locked = true;
        order.review = T(`The wrong delivery code was entered ${digits(String(WRONG_CODE_LIMIT))} times.`, `کد تحویل ${digits(String(WRONG_CODE_LIMIT))} بار اشتباه وارد شد.`);
      }
      order.version += 1;
      this.log({
        at: now, topic: far || order.locked ? "alert" : "order", level: far || order.locked ? "bad" : "warn", line: `POST /v1/orders/${order.id}/deliver → ${far ? "422" : wrong ? "403" : "428"}`,
        courier: courier.profile.id, order: order.id, body: { order: order.id, metres_from_door: Math.round(metres), code: wrong ? "wrong" : "missing", tries: order.wrongCodes },
        text: far || order.locked ? T(`${order.review} Order ${orderNumber(order.id)} was not closed.`, `${order.review} سفارش ${orderNumber(order.id)} بسته نشد.`) : null,
      });
      if (order.locked) return refuse(423, T("The code was wrong five times. The order is locked, and a manager has been told.", "کد پنج بار اشتباه بود. سفارش قفل شد و مدیر خبر دارد."));
      return far
        ? refuse(422, T(`${wrong ? "The code is wrong, and the address is" : "The address is"} still ${km(metres)} away. The order can’t be closed without the customer’s code.`, `${wrong ? "کد درست نیست و تا مقصد" : "تا مقصد"} ${km(metres)} مانده است. بدون کد مشتری بسته نمی‌شود.`))
        : refuse(wrong ? 403 : 428, wrong ? T(`The code is wrong. ${counted(WRONG_CODE_LIMIT - order.wrongCodes, "try", "tries")} left.`, `کد درست نیست. ${digits(String(WRONG_CODE_LIMIT - order.wrongCodes))} بار دیگر می‌شود امتحان کرد.`) : T("Ask the customer for the delivery code.", "کد تحویل را از مشتری بگیرید."));
    }
    order.closedAt = now;
    order.eta = null;
    if (far) order.review = T(`The code was correct, but it was entered ${km(metres)} from the address.`, `کد درست بود، ولی ${km(metres)} دورتر از مقصد وارد شد.`);
    courier.tally.delivered += 1;
    courier.tally.firstTry += 1;
    if (now > order.promisedAt) courier.tally.late += 1;
    this.change(order, "delivered", now, { metres_from_door: Math.round(metres), late_minutes: Math.max(Math.round((now - order.promisedAt) / 60_000), 0) });
    const answer = { ok: true, flagged: far } as const;
    this.done.set(input.key, answer);
    const index = courier.stops.findIndex((stop) => stop.kind === "drop" && stop.orders[0] === order.id);
    if (index === 0) this.leave(courier, now);
    else if (index > 0) this.setStops(courier, courier.stops.filter((_, i) => i !== index), now);
    this.schedule(now);
    return answer;
  }

  handBack(courierId: string, now: number): void {
    const courier = this.couriers.get(courierId)!;
    const [stop] = courier.stops;
    if (stop?.kind !== "return") return;
    for (const id of stop.orders) {
      const order = this.orders.get(id)!;
      order.closedAt = now;
      courier.tally.returned += 1;
      this.change(order, "returned", now, { hub: stop.hub });
    }
    this.leave(courier, now);
  }

  // ---------------------------------------------------------------- things that go wrong

  /** The customer changes their mind. A parcel that is on the road goes back to the closest hub. */
  cancel(orderId: string, now: number): Answer<{ fee: number; hub: string | null }> {
    const order = this.orders.get(orderId);
    if (!order) return refuse(404, T("This order was not found.", "این سفارش پیدا نشد."));
    if (order.status === "waiting") {
      order.closedAt = now;
      this.change(order, "cancelled", now);
      return { ok: true, fee: 0, hub: null };
    }
    const courier = this.couriers.get(order.courier ?? "");
    if (!courier || (order.status !== "assigned" && order.status !== "on_board")) return refuse(409, T("This order can no longer be canceled.", "این سفارش دیگر قابل لغو نیست."));
    if (order.status === "assigned") {
      order.closedAt = now;
      order.eta = null;
      this.change(order, "cancelled", now);
      this.setStops(courier, this.remove(courier, order.id), now);
      this.schedule(now);
      return { ok: true, fee: 0, hub: null };
    }
    const runner = this.runner(courier, now);
    const hub = [...this.hubs].sort((a, b) => this.travel(runner.node, a.node, runner.kind) - this.travel(runner.node, b.node, runner.kind))[0]!;
    const metres = this.network.route(runner.node, hub.node, runner.kind)?.metres ?? 0;
    order.returnFee = RETURN_BASE + Math.round((metres * RETURN_PER_KM) / 1000 / 10_000) * 10_000;
    order.eta = null;
    const rest = without(runner.stops, order.id, order.units);
    const back: PlanStop = { kind: "return", node: hub.node, hub: hub.id, orders: [order.id], units: -order.units, service: PICKUP_SECONDS, promisedAt: 0, weight: 0 };
    const stops = insertStop({ ...runner, fixed: 0 }, rest, back, this.travel);
    this.change(order, "returning", now, { hub: hub.id, return_fee_rial: order.returnFee });
    this.setStops(courier, stops.map(this.realStop), now);
    this.schedule(now);
    this.log({
      at: now, topic: "alert", level: "warn", line: "EVENT order.cancelled_on_the_road", order: order.id, courier: courier.profile.id,
      body: { order: order.id, hub: hub.id, metres: Math.round(metres), return_fee_rial: order.returnFee },
      text: T(`Order ${orderNumber(order.id)} was canceled on the way. ${courier.profile.name} is taking it back to the ${hub.label}.`, `سفارش ${orderNumber(order.id)} در راه لغو شد. ${courier.profile.name} آن را به ${hub.label} برمی‌گرداند.`),
    });
    this.tell(order, now, T(`Your order was canceled. The return fee is ${money(order.returnFee)}, and the rest will be refunded.`, `سفارش شما لغو شد. هزینهٔ برگشت ${money(order.returnFee)} است و بقیهٔ پول برمی‌گردد.`));
    return { ok: true, fee: order.returnFee, hub: hub.id };
  }

  /** Closes streets (or opens them) and sends everyone who would pass there another way. */
  closeStreets(edges: number[], closed: boolean, now: number): string[] {
    this.network.setClosed(edges, closed);
    const blocked = new Set(edges);
    const moved: string[] = [];
    for (const courier of this.couriers.values()) {
      const { route } = courier.tracker;
      if (!route || courier.arrivedAt !== null) continue;
      const { along } = courier.tracker.estimate(now);
      const hit = closed && route.edges.some((edge, i) => route.metresAt[i + 1]! > along && blocked.has(edge));
      if (hit || !closed) this.lead(courier, now);
      if (hit) moved.push(courier.profile.id);
    }
    this.log({ at: now, topic: "dispatch", level: closed ? "warn" : "info", line: closed ? "EVENT road.closed" : "EVENT road.opened", body: { streets: edges.length, rerouted: moved } });
    this.schedule(now);
    return moved;
  }

  // ---------------------------------------------------------------- the clock

  /** The courier's own pace counts for the next minutes; further ahead the pace of the whole fleet is the better guess. */
  private remaining(tracker: Tracker, now: number): number {
    const seconds = tracker.route!.seconds - secondsTo(tracker.route!, tracker.estimate(now).along);
    const near = Math.min(seconds, 240);
    return near / tracker.pace + (seconds - near) / this.fleetPace;
  }

  /** Works out when everyone arrives, and speaks up early when a promise will not hold. */
  schedule(now: number): void {
    for (const courier of this.couriers.values()) {
      const { stops, tracker, profile } = courier;
      const etas: number[] = [];
      let time = now / 1000;
      stops.forEach((stop, i) => {
        if (i === 0) {
          if (courier.arrivedAt !== null) {
            etas.push(courier.arrivedAt);
            time = Math.max(courier.arrivedAt / 1000 + stop.service, time + 10);
            return;
          }
          if (tracker.route) time += this.remaining(tracker, now);
        } else time += this.travel(stops[i - 1]!.node, stop.node, profile.kind) / this.fleetPace;
        etas.push(time * 1000);
        time += stop.service;
      });
      courier.etas = etas;
      stops.forEach((stop, i) => {
        if (stop.kind !== "drop") return;
        const order = this.orders.get(stop.orders[0]!)!;
        order.eta = etas[i]!;
        if (!order.warned && order.eta > order.promisedAt + 60_000) this.warn(order, courier, now);
      });
    }
  }

  private warn(order: Order, courier: Courier, now: number): void {
    order.warned = true;
    const late = (order.eta! - order.promisedAt) / 1000;
    if (order.priority === "express" && late >= GIFT_AFTER_SECONDS) order.gift = GIFT;
    this.log({
      at: now, topic: "alert", level: "bad", line: "EVENT sla.breach_predicted", order: order.id, courier: courier.profile.id,
      body: { order: order.id, promised_at: iso(order.promisedAt), expected_at: iso(order.eta!), gift_rial: order.gift },
      text: T(`Order ${orderNumber(order.id)} will be about ${inMinutes(late)} late. The customer has been told.`, `سفارش ${orderNumber(order.id)} حدود ${minutes(late)} دیر می‌رسد. به مشتری خبر داده شد.`),
    });
    const gift = order.gift > 0 ? T(` To make up for it, you have ${money(order.gift)} off your next order.`, ` برای جبران، ${money(order.gift)} تخفیف برای خرید بعدی شما ثبت شد.`) : "";
    this.tell(order, now, T(`Sorry, your order is delayed by traffic. It should arrive around ${clock(order.eta!)}.${gift}`, `ببخشید، به خاطر ترافیک سفارش شما حدود ساعت ${digits(clock(order.eta!))} می‌رسد.${gift}`));
  }

  tick(now: number): void {
    const driving = [...this.couriers.values()].filter((courier) => courier.tracker.route && courier.signal === "live");
    if (driving.length > 0) this.fleetPace += (driving.reduce((sum, courier) => sum + courier.tracker.pace, 0) / driving.length - this.fleetPace) * 0.01;
    for (const courier of this.couriers.values()) {
      const { signal, silence } = courier.tracker.estimate(now);
      if (!courier.onDuty || signal === "live" || signal === courier.signal || courier.signal === "lost") continue;
      courier.signal = signal;
      const { name, id } = courier.profile;
      this.log({
        at: now, topic: "alert", level: signal === "lost" ? "bad" : "warn", courier: id, line: `EVENT courier.${signal === "lost" ? "signal_lost" : "dead_reckoning"}`,
        body: { courier: id, silent_seconds: Math.round(silence) },
        text: signal === "lost" ? T(`There has been no word from ${name} for a while. Please call them.`, `از ${name} مدتی است خبری نیست. با او تماس بگیرید.`) : T(`Contact with ${name} was lost. Their position is now estimated from the route and speed.`, `ارتباط ${name} قطع شد. جای او از روی مسیر و سرعتش حدس زده می‌شود.`),
      });
    }
    this.schedule(now);
  }

  // ---------------------------------------------------------------- what the customer may see

  /**
   * The customer sees the courier only while theirs is the next stop.
   * Before that they see how many stops are left, so nobody else's address leaks.
   */
  customerView(orderId: string, now: number) {
    const order = this.orders.get(orderId)!;
    const courier = order.courier ? this.couriers.get(order.courier)! : null;
    const before = courier?.stops.findIndex((stop) => stop.orders.includes(order.id) && stop.kind === "drop") ?? -1;
    const next = order.status === "on_board" && before === 0 && courier !== null;
    const place = next ? courier.tracker.estimate(now) : null;
    return {
      order: order.id, shop: order.shop, status: order.status, to: order.to, eta: order.eta, promisedAt: order.promisedAt, closedAt: order.closedAt,
      code: order.status === "on_board" || order.status === "assigned" ? order.code : null, gift: order.gift, returnFee: order.returnFee,
      courier: courier && order.status !== "waiting" ? { name: courier.profile.name, kind: courier.profile.kind } : null,
      stopsBefore: before < 0 ? null : before, arrived: next && courier.arrivedAt !== null, place,
      route: next ? courier.tracker.route : null,
      message: this.messages.findLast((message) => message.order === order.id) ?? null,
    };
  }
}

const iso = (at: number) => new Date(at).toISOString();
export { DROP_SECONDS };

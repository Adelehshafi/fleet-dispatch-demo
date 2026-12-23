import { createContext, use, useSyncExternalStore } from "react";
import cityFile from "../../data/city.json";
import namesFile from "../../data/names-en.json";
import { readCity, type City, type CityFile } from "../../core/city.ts";
import { Network } from "../../core/network.ts";
import type { LogEntry, Order } from "../../core/types.ts";
import type { Courier, FleetService } from "../../core/service.ts";
import { Theatre } from "../../sim/scenarios.ts";
import { World } from "../../sim/world.ts";

export const SPEEDS = [1, 10, 20, 60] as const;
const KEEP_LOG = 240;

/** Today at 16:40 in Tehran: the evening rush, when a dispatcher has the most to do. */
function startOfShift(): number {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(Date.now());
  return Date.parse(`${parts}T16:40:00+03:30`);
}

/**
 * Runs the simulated city next to the real dispatch code and tells the screens when to look again.
 * Screens read straight from the service; only the clock and the lists they need are kept here.
 */
export class Engine {
  readonly city: City;
  readonly network: Network;
  readonly world: World;
  readonly service: FleetService;
  readonly theatre: Theatre;
  readonly log: LogEntry[] = [];
  readonly alerts: (LogEntry & { seenAt: number })[] = [];
  readonly startedAt: number;
  /** Real milliseconds, renewed with every look at the city. */
  clock = 0;
  /** Messages in the last second of real time. */
  rate = 0;
  speed = 20;
  paused = false;
  /** Lets the centre hand out orders by itself when time gets short. */
  guard = true;
  /** Grows four times a second, and at once after a click. */
  tick = 0;
  private counted = 0;
  private readonly screens = new Set<() => void>();
  private readonly frames = new Set<(now: number) => void>();
  private readonly guards = new Set<(orders: number) => void>();
  private queue: { node: number; kind: "bike" | "van" | "truck" }[] = [];

  constructor(city: City) {
    this.city = city;
    this.network = new Network(city);
    this.world = new World(this.network, startOfShift());
    this.startedAt = this.world.now;
    this.service = this.world.service;
    this.theatre = new Theatre(this.world);
    this.service.listen((entry) => {
      this.counted += 1;
      this.log.push(entry);
      if (this.log.length > KEEP_LOG * 2) this.log.splice(0, this.log.length - KEEP_LOG);
      if (entry.text) this.alerts.unshift({ ...entry, seenAt: performance.now() });
      if (this.alerts.length > 40) this.alerts.pop();
      if (entry.line === "POST /v1/orders" && entry.order) this.ready(this.service.orders.get(entry.order)!);
    });
    this.world.warmUp();
    this.queue.splice(0).forEach(({ node, kind }) => this.network.prepare(node, kind));
    this.alerts.length = 0;
  }

  /** Searches the ways to a new address in quiet moments, so the dispatch button answers at once. */
  private ready(order: Order): void {
    const kinds = order.priority === "fresh" ? (["truck"] as const) : order.units <= 6 ? (["bike", "van", "truck"] as const) : (["van", "truck"] as const);
    kinds.forEach((kind) => this.queue.push({ node: order.to.node, kind }));
  }

  start(): void {
    let last = performance.now();
    let publishedAt = 0;
    let countedAt = last;
    const frame = (now: number) => {
      const seconds = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (!this.paused) {
        for (let left = seconds * this.speed; left > 1e-6; left -= 1) {
          this.world.run(Math.min(left, 1));
          this.theatre.advance();
        }
        const report = this.guard && !this.theatre.run ? this.service.guard(this.now) : null;
        if (report) this.guards.forEach((tell) => { tell(report.assigned.length); });
      }
      const next = this.queue.shift();
      if (next) this.network.prepare(next.node, next.kind);
      this.frames.forEach((draw) => { draw(now); });
      if (now - countedAt >= 1000) {
        this.rate = Math.round((this.counted * 1000) / (now - countedAt));
        this.counted = 0;
        countedAt = now;
      }
      if (now - publishedAt >= 250) {
        publishedAt = now;
        this.publish();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  publish(): void {
    this.tick += 1;
    this.clock = performance.now();
    this.screens.forEach((screen) => { screen(); });
  }

  watch = (screen: () => void): (() => void) => {
    this.screens.add(screen);
    return () => this.screens.delete(screen);
  };

  onFrame(draw: (now: number) => void): () => void {
    this.frames.add(draw);
    return () => this.frames.delete(draw);
  }

  /** Tells how many orders the centre has just handed out by itself. */
  onGuard(tell: (orders: number) => void): () => void {
    this.guards.add(tell);
    return () => this.guards.delete(tell);
  }

  set(change: Partial<Pick<Engine, "speed" | "paused" | "guard">>): void {
    Object.assign(this, change);
    this.publish();
  }

  get now(): number {
    return this.world.now;
  }

  orders(): Order[] {
    return [...this.service.orders.values()];
  }

  couriers(): Courier[] {
    return [...this.service.couriers.values()].filter((courier) => courier.onDuty);
  }
}

export async function createEngine(): Promise<Engine> {
  return new Engine(await readCity(cityFile as unknown as CityFile, namesFile));
}

export const EngineContext = createContext<Engine | null>(null);

/** The engine, and a new look at it four times a second. */
export function useEngine(): Engine {
  const engine = use(EngineContext)!;
  useSyncExternalStore(engine.watch, () => engine.tick);
  return engine;
}

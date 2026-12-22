import { WebSocket } from "ws";
import { distance } from "../core/city.ts";
import { junctionAhead, metresAfter, secondsTo, spotOn, type Network, type Route } from "../core/network.ts";
import { nextFixIn } from "../core/polling.ts";
import { speedAt } from "../core/tracking.ts";
import type { CourierProfile, Packet, Stop } from "../core/types.ts";
import { issue } from "./auth.ts";
import { sampleFleet } from "./city.ts";

/** A courier's phone that talks to the real server and drives along the real streets. */
export class DriverPhone {
  readonly held: Packet[] = [];
  stops: Stop[] = [];
  route: Route | null = null;
  along = 0;
  acked = -1;
  private socket: WebSocket | null = null;
  private seq = Date.now();
  private busyUntil = 0;
  private nextFixAt = 0;
  private closed = false;
  private lng: number;
  private lat: number;
  private readonly at: { url: string; secret: string; network: Network; profile: CourierProfile; code: (order: string) => Promise<string>; clock: () => number };

  constructor(at: DriverPhone["at"], start: { lng: number; lat: number }) {
    this.at = at;
    [this.lng, this.lat] = [start.lng, start.lat];
    this.connect(0);
  }

  private get token(): string {
    return issue({ role: "driver", sub: this.at.profile.id, exp: this.at.clock() + 3_600_000 }, this.at.secret);
  }

  /** Comes back after a broken connection: sooner at first, then less often, never all phones at the same moment. */
  private connect(tries: number): void {
    const socket = new WebSocket(`${this.at.url.replace("http", "ws")}/v1/fleet/couriers/${this.at.profile.id}/location`, ["bearer", this.token]);
    this.socket = socket;
    let opened = false;
    socket.on("open", () => {
      opened = true;
      if (this.held.length > 0) socket.send(JSON.stringify(this.held));
    });
    socket.on("message", (data) => {
      const message = JSON.parse((data as Buffer).toString()) as { type: string; seq?: number; stops?: Stop[] };
      if (message.type === "ack") {
        this.acked = message.seq!;
        this.held.splice(0, this.held.length, ...this.held.filter((packet) => packet.seq > this.acked));
      }
      if (message.type === "stops") this.follow(message.stops!);
    });
    socket.on("error", () => undefined);
    socket.on("close", () => {
      const wait = Math.min(500 * 2 ** (opened ? 0 : tries), 15_000) * (0.5 + Math.random());
      if (!this.closed) setTimeout(() => { if (!this.closed) this.connect(opened ? 0 : tries + 1); }, wait);
    });
  }

  private follow(stops: Stop[]): void {
    const same = this.stops[0]?.node === stops[0]?.node && this.stops[0]?.kind === stops[0]?.kind;
    this.stops = stops;
    if (same && (this.busyUntil > 0 || this.route)) return;
    this.busyUntil = 0;
    this.route = stops[0] ? this.at.network.routeFrom(this.lng, this.lat, stops[0].node, this.at.profile.kind) : null;
    this.along = 0;
  }

  /** `seconds` have passed on the road. */
  async step(seconds: number): Promise<void> {
    const now = this.at.clock();
    const [stop] = this.stops;
    if (this.busyUntil > 0) {
      if (now >= this.busyUntil && stop) await this.finish(stop);
    } else if (stop && this.route) {
      this.along = Math.min(metresAfter(this.route, secondsTo(this.route, this.along) + seconds), this.route.metres);
      [this.lng, this.lat] = [spotOn(this.route, this.along).lng, spotOn(this.route, this.along).lat];
      if (this.along >= this.route.metres - 1) {
        this.route = null;
        this.busyUntil = now + stop.service * 1000;
        await this.post("/v1/me/arrive");
      }
    }
    if (now >= this.nextFixAt) this.send(now);
  }

  private send(now: number): void {
    const speed = this.route ? speedAt(this.route, this.along) : 0;
    this.seq += 1;
    this.held.push({ courier: this.at.profile.id, seq: this.seq, at: now, lng: this.lng, lat: this.lat, accuracy: 8, speed, next: this.route ? junctionAhead(this.route, this.along).node : -1, battery: 80, fuel: 70 });
    this.nextFixAt = now + nextFixIn({ speed, battery: 80, stillFor: this.route ? 0 : 61, metresToStop: this.route ? this.route.metres - this.along : Infinity }) * 1000;
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(this.held.at(-1)));
  }

  private async finish(stop: Stop): Promise<void> {
    this.busyUntil = 0;
    this.stops = this.stops.slice(1);
    if (stop.kind === "pickup") await this.post("/v1/me/pickup");
    else if (stop.kind === "return") await this.post("/v1/me/hand-back");
    else {
      const [id] = stop.orders;
      await this.post(`/v1/orders/${id!}/deliver`, { code: await this.at.code(id!), key: `door-${id!}`, lng: this.lng, lat: this.lat, accuracy: 8 });
    }
  }

  private async post(path: string, body: object = {}): Promise<void> {
    const answer = await fetch(this.at.url + path, { method: "POST", headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!answer.ok) console.error(this.at.profile.id, path, answer.status, await answer.text());
  }

  drop(): void {
    this.socket?.terminate();
  }

  close(): void {
    this.closed = true;
    this.socket?.close();
  }

  /** Metres between this phone and a place. */
  from(place: { lng: number; lat: number }): number {
    return distance(this.lng, this.lat, place.lng, place.lat);
  }
}

if (import.meta.main) {
  const { FLEET_SECRET: secret, SERVER = "http://127.0.0.1:8787" } = process.env;
  if (!secret) throw new Error("FLEET_SECRET has to be the same as the server's.");
  const { network, hubs, couriers } = await sampleFleet();
  // The customer at the door reads the code from their own page.
  const code = async (order: string) => {
    const token = issue({ role: "customer", sub: order, exp: Date.now() + 60_000 }, secret);
    return ((await (await fetch(`${SERVER}/v1/track`, { headers: { authorization: `Bearer ${token}` } })).json()) as { code: string }).code;
  };
  const phones = couriers.map((profile, i) => new DriverPhone({ url: SERVER, secret, network, profile, code, clock: Date.now }, hubs[i % hubs.length]!));
  console.log(`${String(phones.length)} couriers are on the road. Stop with Ctrl+C.`);
  setInterval(() => { phones.forEach((phone) => { void phone.step(1); }); }, 1000);
}

import { randomInt } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { FleetService } from "../core/service.ts";
import type { Network } from "../core/network.ts";
import type { Answer, CourierProfile, Hub, LogEntry } from "../core/types.ts";
import { verify, type Claims, type Role } from "./auth.ts";
import { BadInput, fields, newOrder, number, packet, text } from "./input.ts";
import { Store } from "./store.ts";
import { T } from "../core/lang.ts";

const BODY_LIMIT = 64 * 1024;
const PING_EVERY = 20_000;
/** A screen that cannot keep up skips positions first; far behind, it has to come back later. */
const SLOW_BYTES = 1024 * 1024;
const STUCK_BYTES = 8 * 1024 * 1024;
const MESSAGES_PER_SECOND = 5;

export interface Options {
  network: Network;
  hubs: Hub[];
  couriers: CourierProfile[];
  secret: string;
  database: string;
  clock?: () => number;
  /** Milliseconds between two looks at the clock. */
  every?: number;
}

class Refused extends Error {
  readonly status: number;

  constructor(status: number, reason: string) {
    super(reason);
    this.status = status;
  }
}

interface Client {
  socket: WebSocket;
  claims: Claims;
  alive: boolean;
}

/** HTTP for actions, WebSocket for everything that moves. The rules live in FleetService. */
export class FleetApp {
  readonly service: FleetService;
  readonly store: Store;
  readonly http: Server;
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, handleProtocols: (offered) => (offered.has("bearer") ? "bearer" : false) });
  private readonly clients = new Set<Client>();
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly secret: string;
  private readonly now: () => number;
  private readonly sentStops = new Map<string, number>();
  private savedRevision = -1;

  constructor({ network, hubs, couriers, secret, database, clock = Date.now, every = 1000 }: Options) {
    if (secret.length < 32) throw new Error("FLEET_SECRET must be at least 32 characters long.");
    this.secret = secret;
    this.now = clock;
    this.store = new Store(database);
    this.service = new FleetService(network, hubs);
    this.service.restore(this.store.load(), this.store.positions.last(), this.now());
    for (const profile of couriers) if (!this.service.couriers.has(profile.id)) this.service.addCourier(profile);
    this.service.listen((entry) => { this.announce(entry); });
    this.http = createServer((request, response) => { void this.answer(request, response); });
    this.http.on("upgrade", (request, socket, head) => {
      const claims = this.who(request);
      const url = new URL(request.url ?? "/", "http://fleet");
      if (!claims || !this.mayListen(claims, url.pathname)) {
        socket.end(`HTTP/1.1 ${claims ? "403 Forbidden" : "401 Unauthorized"}\r\nConnection: close\r\n\r\n`);
        return;
      }
      this.sockets.handleUpgrade(request, socket, head, (client) => { this.join(client, claims); });
    });
    this.timers.push(setInterval(() => { this.tick(); }, every), setInterval(() => { this.store.positions.flush(); }, 5000), setInterval(() => { this.ping(); }, PING_EVERY));
  }

  listen(port: number, host = "127.0.0.1"): Promise<number> {
    return new Promise((done) => this.http.listen(port, host, () => { done((this.http.address() as { port: number }).port); }));
  }

  async close(): Promise<void> {
    this.timers.forEach((timer) => { clearInterval(timer); });
    this.clients.forEach(({ socket }) => { socket.terminate(); });
    await new Promise((done) => this.http.close(done));
    this.store.save(this.service.snapshot());
    this.store.close();
  }

  // ---------------------------------------------------------------- who may do what

  /** Browsers cannot set headers for a WebSocket, so there the token travels as a protocol. Never in the address: addresses end up in logs. */
  private who(request: IncomingMessage): Claims | null {
    const header = request.headers.authorization?.replace(/^Bearer /, "") ?? request.headers["sec-websocket-protocol"]?.split(",")[1]?.trim();
    return header ? verify(header, this.secret, this.now()) : null;
  }

  private mayListen(claims: Claims, path: string): boolean {
    return (claims.role === "dispatcher" && path === "/v1/fleet/stream")
      || (claims.role === "driver" && path === `/v1/fleet/couriers/${claims.sub}/location`)
      || (claims.role === "customer" && path === "/v1/track" && this.service.orders.has(claims.sub));
  }

  // ---------------------------------------------------------------- HTTP

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }).end(JSON.stringify(body));
    };
    try {
      const claims = this.who(request);
      if (!claims) throw new Refused(401, T("Please sign in.", "ورود لازم است."));
      const result = this.route(request.method ?? "GET", new URL(request.url ?? "/", "http://fleet").pathname, claims, request.method === "POST" ? await body(request) : {});
      this.keep();
      reply(200, result);
    } catch (error) {
      if (error instanceof Refused) reply(error.status, { reason: error.message });
      else if (error instanceof BadInput) reply(422, { reason: error.message });
      else {
        console.error(error);
        reply(500, { reason: T("Something went wrong on the server.", "خطایی در سرور رخ داد.") });
      }
    }
  }

  private route(method: string, path: string, claims: Claims, input: Record<string, unknown>): unknown {
    const { service } = this;
    const now = this.now();
    const only = (role: Role) => { if (claims.role !== role) throw new Refused(403, T("You are not allowed to do this.", "این کار برای شما مجاز نیست.")); };
    const settle = <T>(answer: Answer<T>): Answer<T> => {
      if (!answer.ok) throw new Refused(answer.status, answer.reason);
      return answer;
    };
    const [, , area, id, action] = path.split("/");
    if (method === "GET" && path === "/v1/fleet") {
      only("dispatcher");
      return this.fleet();
    }
    if (method === "GET" && path === "/v1/track") {
      only("customer");
      return this.track(claims.sub);
    }
    if (method === "POST" && path === "/v1/orders") {
      only("dispatcher");
      const { lng, lat, label, ...order } = newOrder(input, now);
      if (!service.hubs.some((hub) => hub.id === order.hub)) throw new BadInput(T("This hub does not exist.", "این انبار وجود ندارد."));
      const node = service.network.nearest(lng, lat);
      return withoutCode(service.addOrder({ ...order, to: { node, lng, lat, label }, code: String(randomInt(10_000)).padStart(4, "0") }, now));
    }
    if (method === "POST" && path === "/v1/dispatch") {
      only("dispatcher");
      const { assigned, unplaced, ours, nearest, took } = service.dispatch(now);
      return { assigned: assigned.map(({ order, courier }) => ({ order, courier })), unplaced, ours, nearest, took };
    }
    if (method === "POST" && area === "orders" && id && action === "assign") {
      only("dispatcher");
      return settle(service.assign(id, text(input, "courier", 20), number(input, "version", 1, 1e9), now));
    }
    if (method === "POST" && area === "orders" && id && action === "cancel") {
      only("dispatcher");
      return settle(service.cancel(id, now));
    }
    if (method === "POST" && area === "orders" && id && action === "deliver") {
      only("driver");
      return settle(service.deliver({
        order: id, courier: claims.sub, code: input.code === undefined ? null : text(input, "code", 4), key: `${claims.sub}/${text(input, "key", 60)}`,
        lng: number(input, "lng", 44, 64), lat: number(input, "lat", 25, 40), accuracy: number(input, "accuracy", 0, 10_000),
      }, now));
    }
    if (method === "POST" && path === "/v1/me/arrive") {
      only("driver");
      service.arrive(claims.sub, now);
      return { ok: true };
    }
    if (method === "POST" && path === "/v1/me/pickup") {
      only("driver");
      return settle(service.pickup(claims.sub, now));
    }
    if (method === "POST" && path === "/v1/me/hand-back") {
      only("driver");
      service.handBack(claims.sub, now);
      return { ok: true };
    }
    throw new Refused(404, T("This address does not exist.", "این نشانی وجود ندارد."));
  }

  private fleet() {
    const now = this.now();
    return {
      at: now, hubs: this.service.hubs, orders: [...this.service.orders.values()].map(withoutCode),
      couriers: [...this.service.couriers.values()].map((courier) => ({ id: courier.profile.id, name: courier.profile.name, kind: courier.profile.kind, stops: courier.stops, etas: courier.etas, battery: courier.battery, ...this.place(courier.profile.id) })),
    };
  }

  private track(order: string) {
    const { route, ...view } = this.service.customerView(order, this.now());
    return { ...view, way: route ? Array.from(route.line, (degree) => Number(degree.toFixed(5))) : null };
  }

  private place(id: string) {
    const { lng, lat, heading, speed, signal, radius } = this.service.couriers.get(id)!.tracker.estimate(this.now());
    return { lng, lat, heading, speed, signal, radius: Number.isFinite(radius) ? radius : null };
  }

  // ---------------------------------------------------------------- WebSocket

  private join(socket: WebSocket, claims: Claims): void {
    const client: Client = { socket, claims, alive: true };
    this.clients.add(client);
    socket.on("pong", () => { client.alive = true; });
    socket.on("close", () => { this.clients.delete(client); });
    socket.on("error", () => { socket.terminate(); });
    if (claims.role === "dispatcher") this.send(client, { type: "fleet", ...this.fleet() });
    if (claims.role === "customer") this.send(client, { type: "track", ...this.track(claims.sub) });
    if (claims.role !== "driver") return;
    // One phone for one courier: a new connection replaces the old one.
    for (const other of this.clients) if (other !== client && other.claims.role === "driver" && other.claims.sub === claims.sub) other.socket.close(4001, "replaced");
    this.sendStops(client);
    let [allowance, countedAt] = [MESSAGES_PER_SECOND * 4, this.now()];
    socket.on("message", (data) => {
      const now = this.now();
      allowance = Math.min(allowance + ((now - countedAt) / 1000) * MESSAGES_PER_SECOND, MESSAGES_PER_SECOND * 4);
      countedAt = now;
      try {
        const parsed = JSON.parse((data as Buffer).toString()) as unknown;
        // After a tunnel the phone sends everything it stored in one message.
        const list = (Array.isArray(parsed) ? parsed.slice(0, 200) : [parsed]).map((item) => packet(item, claims.sub, now));
        allowance -= 1;
        if (allowance < 0) {
          socket.close(4008, "too many messages");
          return;
        }
        for (const item of list) {
          this.service.receive(item, now);
          this.store.positions.add(item);
        }
        this.send(client, { type: "ack", seq: Math.max(...list.map((item) => item.seq)) });
      } catch (error) {
        this.send(client, { type: "error", reason: error instanceof BadInput ? error.message : T("The message could not be read.", "پیام خوانده نشد.") });
      }
    });
  }

  private send(client: Client, message: object, canSkip = false): void {
    const { socket } = client;
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > STUCK_BYTES) socket.terminate();
    else if (!canSkip || socket.bufferedAmount < SLOW_BYTES) socket.send(JSON.stringify(message));
  }

  private sendStops(client: Client): void {
    const courier = this.service.couriers.get(client.claims.sub);
    if (!courier) return;
    this.sentStops.set(courier.profile.id, courier.way);
    this.send(client, { type: "stops", stops: courier.stops, orders: courier.stops.filter((stop) => stop.kind === "drop").map((stop) => withoutCode(this.service.orders.get(stop.orders[0]!)!)) });
  }

  private announce(entry: LogEntry): void {
    if (entry.topic === "location") return;
    for (const client of this.clients) if (client.claims.role === "dispatcher") this.send(client, { type: "event", ...entry });
  }

  private tick(): void {
    const { service } = this;
    const now = this.now();
    service.tick(now);
    service.guard(now);
    const places = [...service.couriers.keys()].map((id) => ({ id, ...this.place(id), etas: service.couriers.get(id)!.etas }));
    for (const client of this.clients) {
      const { role, sub } = client.claims;
      if (client.claims.exp < now) client.socket.close(4003, "token expired");
      else if (role === "dispatcher") this.send(client, { type: "places", at: now, places }, true);
      else if (role === "customer") this.send(client, { type: "track", ...this.track(sub) }, true);
      else if (service.couriers.get(sub)?.way !== this.sentStops.get(sub)) this.sendStops(client);
    }
    this.keep();
  }

  private keep(): void {
    if (this.savedRevision === this.service.revision) return;
    this.savedRevision = this.service.revision;
    this.store.save(this.service.snapshot());
  }

  private ping(): void {
    for (const client of this.clients) {
      if (!client.alive) client.socket.terminate();
      client.alive = false;
      client.socket.ping();
    }
  }
}

/** Neither managers nor couriers need the customer's code; the courier has to ask for it at the door. */
const withoutCode = <T extends { code: string }>({ code: _code, ...order }: T): Omit<T, "code"> => order;

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    size += (part as Buffer).length;
    if (size > BODY_LIMIT) throw new Refused(413, T("The request is too large.", "درخواست بیش از اندازه بزرگ است."));
    parts.push(part as Buffer);
  }
  if (size === 0) return {};
  try {
    return fields(JSON.parse(Buffer.concat(parts).toString()));
  } catch (error) {
    throw error instanceof BadInput ? error : new BadInput(T("The request body is not valid JSON.", "بدنهٔ درخواست JSON درستی نیست."));
  }
}

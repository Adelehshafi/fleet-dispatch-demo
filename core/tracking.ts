import { distance } from "./city.ts";
import { metresAfter, project, secondsTo, spotOn, type Route } from "./network.ts";
import type { Packet } from "./types.ts";

export type Verdict = "ok" | "old" | "jump" | "blurry" | "off_route";
export type Signal = "live" | "estimated" | "lost";

export interface Estimate {
  lng: number;
  lat: number;
  heading: number;
  /** Metres per second. */
  speed: number;
  /** Metres from the start of the route. */
  along: number;
  signal: Signal;
  /** The courier is somewhere within this many metres. */
  radius: number;
  /** Seconds since the last message. */
  silence: number;
}

/** 160 km/h; nothing in the city is faster, so a bigger step is a GPS error. */
const FASTEST = 160 / 3.6;
const BLURRY = 150;
const OFF_ROUTE = 70;
const SILENT_AFTER = 45;
const LOST_AFTER = 8 * 60;

/**
 * Knows where one courier is, also between messages and without signal.
 *
 * The guess moves along the planned streets at the pace the courier had, not in a straight line,
 * and it says how wrong it may be.
 */
export class Tracker {
  route: Route | null = null;
  fix: Packet | null = null;
  /** Driving pace compared with the plan: 1 is exactly as planned. */
  pace = 1;
  /** The courier stands at a stop until this moment. */
  busy = false;
  /** When the phone last said anything useful. */
  heardAt = 0;
  private along = 0;
  private lastSeq = -1;
  private strays: Packet[] = [];
  private offCount = 0;

  /** A new way to follow; `along` is where on it the courier is. */
  follow(route: Route | null, along = 0, now = 0): void {
    // A parked phone reports once a minute. That is not silence, so the clock starts when it drives off.
    if (!this.route) this.heardAt = Math.max(this.heardAt, now);
    this.route = route;
    this.along = along;
    this.offCount = 0;
  }

  accept(packet: Packet): Verdict {
    if (packet.seq <= this.lastSeq) return "old";
    this.lastSeq = packet.seq;
    const last = this.fix;
    if (packet.accuracy > BLURRY) return "blurry";
    if (last) {
      const seconds = Math.max((packet.at - last.at) / 1000, 1);
      const metres = distance(last.lng, last.lat, packet.lng, packet.lat);
      if (metres > FASTEST * seconds + last.accuracy + packet.accuracy + 30) {
        // One odd point is noise. Three that agree with each other are the truth.
        this.strays = this.strays.filter((stray) => distance(stray.lng, stray.lat, packet.lng, packet.lat) < 400);
        this.strays.push(packet);
        if (this.strays.length < 3) return "jump";
      }
    }
    this.strays = [];
    this.heardAt = packet.at;
    const before = this.along;
    this.fix = packet;
    if (!this.route) return "ok";
    const seconds = last ? (packet.at - last.at) / 1000 : 0;
    const { along, off } = project(this.route, packet.lng, packet.lat, before - 60, before + FASTEST * Math.max(seconds, 5) + 120);
    if (off > OFF_ROUTE + packet.accuracy) {
      this.offCount += 1;
      return this.offCount >= 2 ? "off_route" : "ok";
    }
    this.offCount = 0;
    if (seconds > 3 && seconds < 120) {
      const planned = secondsTo(this.route, along) - secondsTo(this.route, before);
      const pace = Math.min(Math.max(planned / seconds, 0.1), 1.6);
      this.pace += (pace - this.pace) * 0.12;
    }
    this.along = along;
    return "ok";
  }

  // #region estimate
  estimate(now: number): Estimate {
    const { fix, route } = this;
    if (!fix) return { lng: 0, lat: 0, heading: 0, speed: 0, along: 0, signal: "lost", radius: Infinity, silence: Infinity };
    const silence = Math.max((now - Math.max(this.heardAt, this.busy ? fix.at : 0)) / 1000, 0);
    const since = Math.max((now - fix.at) / 1000, 0);
    const signal: Signal = this.busy || !route || silence <= SILENT_AFTER ? (silence > LOST_AFTER ? "lost" : "live") : silence <= LOST_AFTER ? "estimated" : "lost";
    if (!route || this.busy) return { lng: fix.lng, lat: fix.lat, heading: 0, speed: 0, along: this.along, signal, radius: fix.accuracy, silence };
    // Someone who stood at a light keeps standing for a moment.
    const driving = Math.min(fix.speed < 1 ? Math.max(since - 15, 0) : since, LOST_AFTER);
    const start = secondsTo(route, this.along);
    const along = Math.min(metresAfter(route, start + driving * this.pace), route.metres);
    const spot = spotOn(route, along);
    const speed = along >= route.metres ? 0 : fix.speed < 1 && since < 15 ? 0 : speedAt(route, along) * this.pace;
    return { ...spot, speed, along, signal, radius: fix.accuracy + (along - this.along) * 0.25, silence };
  }
  // #endregion
}

/** Planned metres per second at a point of the route. */
export function speedAt(route: Route, along: number): number {
  const seconds = secondsTo(route, along);
  const ahead = Math.min(metresAfter(route, seconds + 4), route.metres);
  const behind = Math.max(metresAfter(route, seconds - 4), 0);
  return Math.max(ahead - behind, 0) / Math.max(secondsTo(route, ahead) - secondsTo(route, behind), 1);
}

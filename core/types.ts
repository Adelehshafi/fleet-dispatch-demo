import type { VehicleKind } from "./network.ts";

/** All times are milliseconds since 1970, all money is whole Rials. */

export type Priority = "express" | "normal" | "fresh";
export type OrderStatus = "waiting" | "assigned" | "on_board" | "delivered" | "cancelled" | "returning" | "returned";

export interface Place {
  node: number;
  lng: number;
  lat: number;
  label: string;
}

export interface Hub extends Place {
  id: string;
  /** Metres; the fence that notices couriers coming and going. */
  radius: number;
}

export interface Order {
  id: string;
  shop: string;
  customer: string;
  hub: string;
  to: Place;
  priority: Priority;
  /** Room it takes: a motorcycle box holds 6. */
  units: number;
  createdAt: number;
  promisedAt: number;
  status: OrderStatus;
  courier: string | null;
  /** Grows with every change, so two managers cannot overwrite each other. */
  version: number;
  /** The customer reads this code to the courier at the door. */
  code: string;
  wrongCodes: number;
  /** Set when only a manager may close the order. */
  locked: boolean;
  /** Why a manager should look at this order, or null. */
  review: string | null;
  pickedUpAt: number | null;
  closedAt: number | null;
  /** Expected arrival, or null while nobody carries it. */
  eta: number | null;
  /** The customer was told about a delay. */
  warned: boolean;
  gift: number;
  returnFee: number;
}

export interface Stop {
  kind: "pickup" | "drop" | "return";
  /** Hub of a pickup or a return. */
  hub: string | null;
  orders: string[];
  node: number;
  lng: number;
  lat: number;
  label: string;
  /** Seconds the courier spends there. */
  service: number;
}

export interface CourierProfile {
  id: string;
  name: string;
  kind: VehicleKind;
  capacity: number;
  maxOrders: number;
  /** Refrigerated box. */
  cold: boolean;
  iban: string;
}

/** One message of a courier's phone. */
export interface Packet {
  courier: string;
  /** Counts up on the phone, so repeats and late arrivals are noticed. */
  seq: number;
  at: number;
  lng: number;
  lat: number;
  /** Metres. */
  accuracy: number;
  /** Metres per second. */
  speed: number;
  /** The junction ahead, from the navigation on the phone; -1 when parked. */
  next: number;
  battery: number;
  fuel: number;
}

export interface LogEntry {
  id: number;
  at: number;
  topic: "location" | "order" | "dispatch" | "alert";
  level: "info" | "good" | "warn" | "bad";
  /** What a developer reads: the channel or the address. */
  line: string;
  body: Record<string, unknown>;
  /** What a manager reads, when there is something to say. */
  text: string | null;
  courier: string | null;
  order: string | null;
}

export type Answer<T = object> = ({ ok: true } & T) | { ok: false; status: number; reason: string };

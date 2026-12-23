import { T } from "../core/lang.ts";
import type { NewOrder } from "../core/service.ts";
import type { Packet, Priority } from "../core/types.ts";

/** Something the sender has to fix; the text goes back to them. */
export class BadInput extends Error {}

type Fields = Record<string, unknown>;

export function fields(value: unknown): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadInput(T("A JSON object is required.", "یک شیء JSON لازم است."));
  return value as Fields;
}

export function number(from: Fields, name: string, least: number, most: number): number {
  const value = from[name];
  if (typeof value !== "number" || !Number.isFinite(value) || value < least || value > most) throw new BadInput(T(`${name} must be a number between ${String(least)} and ${String(most)}.`, `مقدار ${name} باید عددی بین ${String(least)} و ${String(most)} باشد.`));
  return value;
}

export function text(from: Fields, name: string, longest = 80): string {
  const value = from[name];
  if (typeof value !== "string" || value.trim() === "" || value.length > longest) throw new BadInput(T(`${name} must be text of up to ${String(longest)} characters.`, `مقدار ${name} باید متنی تا ${String(longest)} حرف باشد.`));
  return value.trim();
}

export function packet(value: unknown, courier: string, now: number): Packet {
  const from = fields(value);
  return {
    courier, seq: number(from, "seq", 0, Number.MAX_SAFE_INTEGER),
    // A phone may send what it stored during a day without signal, but nothing from the future.
    at: number(from, "at", now - 86_400_000, now + 60_000),
    lng: number(from, "lng", 44, 64), lat: number(from, "lat", 25, 40), accuracy: number(from, "accuracy", 0, 10_000), speed: number(from, "speed", 0, 100),
    next: number(from, "next", -1, 10_000_000), battery: number(from, "battery", 0, 100), fuel: number(from, "fuel", 0, 100),
  };
}

const PRIORITIES: Priority[] = ["express", "normal", "fresh"];

export function newOrder(value: unknown, now: number): Omit<NewOrder, "to" | "code"> & { lng: number; lat: number; label: string } {
  const from = fields(value);
  const priority = PRIORITIES.find((item) => item === from.priority);
  if (!priority) throw new BadInput(T("priority must be express, normal, or fresh.", "مقدار priority باید express، normal یا fresh باشد."));
  return {
    id: text(from, "id", 40), shop: text(from, "shop"), customer: text(from, "customer"), hub: text(from, "hub", 20), priority,
    units: number(from, "units", 1, 36), promisedAt: number(from, "promised_at", now, now + 86_400_000 * 2),
    lng: number(from, "lng", 51.33, 51.49), lat: number(from, "lat", 35.655, 35.822), label: text(from, "address", 160),
  };
}

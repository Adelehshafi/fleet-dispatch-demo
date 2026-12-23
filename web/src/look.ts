import type { Courier } from "../../core/service.ts";
import type { VehicleKind } from "../../core/network.ts";
import type { Hub, Order, Priority } from "../../core/types.ts";
import type { Engine } from "./engine.ts";
import { T } from "../../core/lang.ts";

export type Tone = "route" | "assigned" | "late" | "urgent" | "idle";

export const TONE: Record<Tone, string> = { route: "#34e0a1", assigned: "#62b0ff", late: "#ffb84d", urgent: "#ff6b7a", idle: "#93a5c4" };

export const PRIORITY: Record<Priority, { label: string; short: string; color: string }> = {
  express: { label: T("Express, under 45 minutes", "فوری، زیر ۴۵ دقیقه"), short: T("Express", "فوری"), color: "#ff8f9a" },
  fresh: { label: T("Perishable, refrigerated", "فاسدشدنی، با یخچال"), short: T("Refrigerated", "یخچالی"), color: "#7fd8ff" },
  normal: { label: T("Standard delivery", "ارسال عادی"), short: T("Standard", "عادی"), color: "#c3cfe4" },
};

export const VEHICLE: Record<VehicleKind, string> = { bike: T("Motorcycle", "موتورپیک"), van: T("Van", "وانت‌بار"), truck: T("Refrigerated truck", "کامیونت یخچال‌دار") };

/** The place alone, without the word for hub. */
export const hubName = (hub: Hub): string => hub.label.replace(/^انبار | hub$/, "");

export interface CourierState {
  tone: Tone;
  text: string;
}

/** One word and one colour for what a courier is doing; the most urgent thing wins. */
export function stateOf(engine: Engine, courier: Courier): CourierState {
  const orders = courier.stops.filter((stop) => stop.kind === "drop").map((stop) => engine.service.orders.get(stop.orders[0]!)!);
  const [stop] = courier.stops;
  if (courier.signal === "lost") return { tone: "urgent", text: T("No contact", "بی‌خبر") };
  if (orders.some((order) => order.review !== null)) return { tone: "urgent", text: T("Needs review", "نیاز به بررسی") };
  if (courier.signal === "estimated") return { tone: "late", text: T("No signal, estimated position", "بدون آنتن، جای تخمینی") };
  if (stop?.kind === "return") return { tone: "late", text: T("Returning to the hub", "برگشت به انبار") };
  if (orders.some((order) => isLate(order))) return { tone: "late", text: T("Running late", "دیر می‌رسد") };
  if (!stop) return { tone: "idle", text: T("Available", "آزاد") };
  if (courier.arrivedAt !== null) return stop.kind === "pickup" ? { tone: "assigned", text: T("Picking up at the hub", "تحویل گرفتن در انبار") } : { tone: "route", text: T("At the customer’s door", "دم در مشتری") };
  return stop.kind === "pickup" ? { tone: "assigned", text: T("Heading to the hub", "به سمت انبار") } : { tone: "route", text: T("On the way to a customer", "در راه مشتری") };
}

export const isLate = (order: Order): boolean => order.eta !== null && order.eta > order.promisedAt + 60_000;

export const isOpen = (order: Order): boolean => order.status === "waiting" || order.status === "assigned" || order.status === "on_board" || order.status === "returning";

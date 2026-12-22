import type { Courier } from "../../core/service.ts";
import type { VehicleKind } from "../../core/network.ts";
import type { Order, Priority } from "../../core/types.ts";
import type { Engine } from "./engine.ts";

export type Tone = "route" | "assigned" | "late" | "urgent" | "idle";

export const TONE: Record<Tone, string> = { route: "#34e0a1", assigned: "#62b0ff", late: "#ffb84d", urgent: "#ff6b7a", idle: "#93a5c4" };

export const PRIORITY: Record<Priority, { label: string; short: string; color: string }> = {
  express: { label: "فوری، زیر ۴۵ دقیقه", short: "فوری", color: "#ff8f9a" },
  fresh: { label: "فاسدشدنی، با یخچال", short: "یخچالی", color: "#7fd8ff" },
  normal: { label: "ارسال عادی", short: "عادی", color: "#c3cfe4" },
};

export const VEHICLE: Record<VehicleKind, string> = { bike: "موتورپیک", van: "وانت‌بار", truck: "کامیونت یخچال‌دار" };

export interface CourierState {
  tone: Tone;
  text: string;
}

/** One word and one colour for what a courier is doing; the most urgent thing wins. */
export function stateOf(engine: Engine, courier: Courier): CourierState {
  const orders = courier.stops.filter((stop) => stop.kind === "drop").map((stop) => engine.service.orders.get(stop.orders[0]!)!);
  const [stop] = courier.stops;
  if (courier.signal === "lost") return { tone: "urgent", text: "بی‌خبر" };
  if (orders.some((order) => order.review !== null)) return { tone: "urgent", text: "نیاز به بررسی" };
  if (courier.signal === "estimated") return { tone: "late", text: "بدون آنتن، جای تخمینی" };
  if (stop?.kind === "return") return { tone: "late", text: "برگشت به انبار" };
  if (orders.some((order) => isLate(order))) return { tone: "late", text: "دیر می‌رسد" };
  if (!stop) return { tone: "idle", text: "آزاد" };
  if (courier.arrivedAt !== null) return stop.kind === "pickup" ? { tone: "assigned", text: "تحویل گرفتن در انبار" } : { tone: "route", text: "دم در مشتری" };
  return stop.kind === "pickup" ? { tone: "assigned", text: "به سمت انبار" } : { tone: "route", text: "در راه مشتری" };
}

export const isLate = (order: Order): boolean => order.eta !== null && order.eta > order.promisedAt + 60_000;

export const isOpen = (order: Order): boolean => order.status === "waiting" || order.status === "assigned" || order.status === "on_board" || order.status === "returning";

import type { CourierProfile, Hub } from "../core/types.ts";

/** Everybody here is invented. The account numbers have valid check digits but belong to no bank. */
export const HUBS: (Pick<Hub, "id" | "label" | "radius"> & { at: [number, number] })[] = [
  { id: "HUB-SA", label: "انبار سعادت‌آباد", at: [51.3766, 35.7836], radius: 320 },
  { id: "HUB-VA", label: "انبار ونک", at: [51.4098, 35.7572], radius: 300 },
  { id: "HUB-BA", label: "انبار بازار", at: [51.4215, 35.6765], radius: 320 },
  { id: "HUB-TA", label: "انبار تجریش", at: [51.4335, 35.8045], radius: 300 },
];

export const COURIERS: Omit<CourierProfile, "iban" | "capacity" | "maxOrders" | "cold">[] = [
  { id: "DRV-402", name: "امیر رستگار", kind: "bike" },
  { id: "DRV-405", name: "نازنین فلاح", kind: "bike" },
  { id: "DRV-409", name: "سینا مرادیان", kind: "bike" },
  { id: "DRV-411", name: "پویا کاظمی", kind: "bike" },
  { id: "DRV-414", name: "حسین دلاوری", kind: "bike" },
  { id: "DRV-416", name: "آرش نیک‌فر", kind: "bike" },
  { id: "DRV-418", name: "مهدی سالاری", kind: "bike" },
  { id: "DRV-419", name: "یلدا امینی", kind: "bike" },
  { id: "DRV-421", name: "کاوه شریفی", kind: "van" },
  { id: "DRV-423", name: "بهرام تقوی", kind: "van" },
  { id: "DRV-425", name: "لیلا صدری", kind: "van" },
  { id: "DRV-427", name: "ناصر گودرزی", kind: "truck" },
  { id: "DRV-428", name: "ژاله معتمد", kind: "truck" },
  { id: "DRV-429", name: "رضا یوسفی", kind: "truck" },
];

export const TEST_COURIERS = {
  bike: { id: "DRV-431", name: "سفیر آزمایشی", kind: "bike" },
  van: { id: "DRV-433", name: "وانت آزمایشی", kind: "van" },
} as const;

export const BODY = {
  bike: { capacity: 6, maxOrders: 5, cold: false },
  van: { capacity: 24, maxOrders: 9, cold: false },
  truck: { capacity: 36, maxOrders: 9, cold: true },
} as const;

export const SHOPS: { name: string; priority: "express" | "normal" | "fresh"; units: [number, number] }[] = [
  { name: "داروخانهٔ بهارنارنج", priority: "express", units: [1, 1] },
  { name: "رستوران ایوان", priority: "express", units: [1, 2] },
  { name: "گل‌فروشی یاس", priority: "express", units: [1, 2] },
  { name: "موبایل پارسه", priority: "express", units: [1, 1] },
  { name: "کتاب‌فروشی کاج", priority: "normal", units: [1, 2] },
  { name: "پوشاک نیلوفر", priority: "normal", units: [1, 3] },
  { name: "لوازم خانگی سپهر", priority: "normal", units: [5, 9] },
  { name: "ابزار البرز", priority: "normal", units: [2, 6] },
  { name: "پروتئین دماوند", priority: "fresh", units: [2, 5] },
  { name: "لبنیات چوپان", priority: "fresh", units: [1, 4] },
  { name: "شیرینی نارنجستان", priority: "fresh", units: [1, 2] },
];

export const CUSTOMERS = [
  "سارا احمدی", "علی محمودی", "مریم کریمی", "حمید نوری", "الهام جعفری", "رامین اکبری", "شیوا رحمتی", "کیان موسوی", "پریسا قاسمی", "فرهاد ملکی",
  "نگار صالحی", "بابک هاشمی", "زهرا طاهری", "مانی وحیدی", "ساناز بهرامی", "یاسر عباسی", "هانیه زارع", "سهراب معینی", "مینا شکوهی", "آرمان فتحی",
];

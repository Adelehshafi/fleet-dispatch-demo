import type { CourierProfile, Hub } from "../core/types.ts";
import { T } from "../core/lang.ts";

/** Everybody here is invented. The account numbers have valid check digits but belong to no bank. */
export const HUBS: (Pick<Hub, "id" | "label" | "radius"> & { at: [number, number] })[] = [
  { id: "HUB-SA", label: T("Saadat Abad hub", "انبار سعادت‌آباد"), at: [51.3766, 35.7836], radius: 320 },
  { id: "HUB-VA", label: T("Vanak hub", "انبار ونک"), at: [51.4098, 35.7572], radius: 300 },
  { id: "HUB-BA", label: T("Bazaar hub", "انبار بازار"), at: [51.4215, 35.6765], radius: 320 },
  { id: "HUB-TA", label: T("Tajrish hub", "انبار تجریش"), at: [51.4335, 35.8045], radius: 300 },
];

export const COURIERS: Omit<CourierProfile, "iban" | "capacity" | "maxOrders" | "cold">[] = [
  { id: "DRV-402", name: T("Amir Rastegar", "امیر رستگار"), kind: "bike" },
  { id: "DRV-405", name: T("Nazanin Fallah", "نازنین فلاح"), kind: "bike" },
  { id: "DRV-409", name: T("Sina Moradian", "سینا مرادیان"), kind: "bike" },
  { id: "DRV-411", name: T("Pouya Kazemi", "پویا کاظمی"), kind: "bike" },
  { id: "DRV-414", name: T("Hossein Delavari", "حسین دلاوری"), kind: "bike" },
  { id: "DRV-416", name: T("Arash Nikfar", "آرش نیک‌فر"), kind: "bike" },
  { id: "DRV-418", name: T("Mehdi Salari", "مهدی سالاری"), kind: "bike" },
  { id: "DRV-419", name: T("Yalda Amini", "یلدا امینی"), kind: "bike" },
  { id: "DRV-421", name: T("Kaveh Sharifi", "کاوه شریفی"), kind: "van" },
  { id: "DRV-423", name: T("Bahram Taghavi", "بهرام تقوی"), kind: "van" },
  { id: "DRV-425", name: T("Leila Sadri", "لیلا صدری"), kind: "van" },
  { id: "DRV-427", name: T("Naser Goudarzi", "ناصر گودرزی"), kind: "truck" },
  { id: "DRV-428", name: T("Zhaleh Motamed", "ژاله معتمد"), kind: "truck" },
  { id: "DRV-429", name: T("Reza Yousefi", "رضا یوسفی"), kind: "truck" },
];

export const TEST_COURIERS = {
  bike: { id: "DRV-431", name: T("Test Courier", "سفیر آزمایشی"), kind: "bike" },
  van: { id: "DRV-433", name: T("Test Van", "وانت آزمایشی"), kind: "van" },
} as const;

export const BODY = {
  bike: { capacity: 6, maxOrders: 5, cold: false },
  van: { capacity: 24, maxOrders: 9, cold: false },
  truck: { capacity: 36, maxOrders: 9, cold: true },
} as const;

export const SHOPS: { name: string; priority: "express" | "normal" | "fresh"; units: [number, number] }[] = [
  { name: T("Baharnarenj Pharmacy", "داروخانهٔ بهارنارنج"), priority: "express", units: [1, 1] },
  { name: T("Eyvan Restaurant", "رستوران ایوان"), priority: "express", units: [1, 2] },
  { name: T("Yas Flowers", "گل‌فروشی یاس"), priority: "express", units: [1, 2] },
  { name: T("Parseh Mobile", "موبایل پارسه"), priority: "express", units: [1, 1] },
  { name: T("Kaj Books", "کتاب‌فروشی کاج"), priority: "normal", units: [1, 2] },
  { name: T("Niloufar Clothing", "پوشاک نیلوفر"), priority: "normal", units: [1, 3] },
  { name: T("Sepehr Appliances", "لوازم خانگی سپهر"), priority: "normal", units: [5, 9] },
  { name: T("Alborz Tools", "ابزار البرز"), priority: "normal", units: [2, 6] },
  { name: T("Damavand Meats", "پروتئین دماوند"), priority: "fresh", units: [2, 5] },
  { name: T("Choopan Dairy", "لبنیات چوپان"), priority: "fresh", units: [1, 4] },
  { name: T("Narenjestan Pastries", "شیرینی نارنجستان"), priority: "fresh", units: [1, 2] },
];

export const CUSTOMERS = [
  T("Sara Ahmadi", "سارا احمدی"), T("Ali Mahmoudi", "علی محمودی"), T("Maryam Karimi", "مریم کریمی"), T("Hamid Nouri", "حمید نوری"), T("Elham Jafari", "الهام جعفری"), T("Ramin Akbari", "رامین اکبری"), T("Shiva Rahmati", "شیوا رحمتی"), T("Kian Mousavi", "کیان موسوی"), T("Parisa Ghasemi", "پریسا قاسمی"), T("Farhad Maleki", "فرهاد ملکی"),
  T("Negar Salehi", "نگار صالحی"), T("Babak Hashemi", "بابک هاشمی"), T("Zahra Taheri", "زهرا طاهری"), T("Mani Vahidi", "مانی وحیدی"), T("Sanaz Bahrami", "ساناز بهرامی"), T("Yaser Abbasi", "یاسر عباسی"), T("Hanieh Zare", "هانیه زارع"), T("Sohrab Moeini", "سهراب معینی"), T("Mina Shokouhi", "مینا شکوهی"), T("Arman Fathi", "آرمان فتحی"),
];

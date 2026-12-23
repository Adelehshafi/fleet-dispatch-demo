import { T, isFa } from "./lang.ts";

const locale = T("en-US", "fa-IR");
const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const time = new Intl.DateTimeFormat(locale, { ...(isFa ? { hour: "2-digit", hourCycle: "h23" } : { hour: "numeric" }), minute: "2-digit", timeZone: "Asia/Tehran" });

/** A sample rate, so that visitors from abroad can judge the amounts. */
const RIAL_PER_DOLLAR = 250_000;

export const num = (value: number): string => number.format(value);
export const decimal = (value: number): string => oneDecimal.format(value);
/** «1 order», «2 orders» */
export const counted = (value: number, one: string, many = `${one}s`): string => `${num(value)} ${Math.round(value) === 1 ? one : many}`;
/** The digits of codes and ids as people read them, zeros included: «0429» or «۰۴۲۹». */
export const digits = (text: string): string => (isFa ? text.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]!) : text);
/** «4:40 PM», which stays together at the end of a line, or «۱۶:۴۰». */
export const clock = (at: number): string => time.format(at).replace(/\s/g, "\u00a0");
const whole = (seconds: number) => Math.max(Math.round(seconds / 60), 1);
export const minutes = (seconds: number): string => {
  const all = whole(seconds);
  if (isFa) return `${num(all)} دقیقه`;
  return all < 90 ? `${num(all)} min` : `${num(Math.floor(all / 60))} hr${all % 60 === 0 ? "" : ` ${num(all % 60)} min`}`;
};
/** For whole sentences: «24 minutes». */
export const inMinutes = (seconds: number): string => T(counted(whole(seconds), "minute"), minutes(seconds));
export const km = (metres: number): string => (metres < 10 ? T("less than 10 m", "کمتر از ۱۰ متر") : metres < 950 ? `${num(Math.round(metres / 10) * 10)} ${T("m", "متر")}` : `${decimal(metres / 1000)} ${T("km", "کیلومتر")}`);
/** Rials in. Dollars out in English; Tomans in Persian, because that is how people there read prices. */
export const money = (rial: number): string => (isFa ? `${num(Math.trunc(rial / 10))} تومان` : dollars.format(rial / RIAL_PER_DOLLAR));
/** «ORD-9128» → «9128» */
export const orderNumber = (id: string): string => digits(id.replace("ORD-", ""));

const number = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 });
const time = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" });

export const fa = (value: number): string => number.format(value);
export const faDecimal = (value: number): string => decimal.format(value);
/** Keeps the zeros of codes and ids: «۰۴۲۹». */
export const faDigits = (text: string): string => text.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]!);
export const clock = (at: number): string => time.format(at);
export const minutes = (seconds: number): string => `${fa(Math.max(Math.round(seconds / 60), 1))} دقیقه`;
export const km = (metres: number): string => (metres < 10 ? "کمتر از ۱۰ متر" : metres < 950 ? `${fa(Math.round(metres / 10) * 10)} متر` : `${faDecimal(metres / 1000)} کیلومتر`);
/** Rials in, Tomans out: that is how people read prices. */
export const toman = (rial: number): string => `${fa(Math.trunc(rial / 10))} تومان`;
/** «ORD-9128» → «۹۱۲۸» */
export const orderNumber = (id: string): string => faDigits(id.replace("ORD-", ""));

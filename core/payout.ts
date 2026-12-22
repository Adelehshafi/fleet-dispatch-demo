import type { VehicleKind } from "./network.ts";

export interface Tally {
  delivered: number;
  /** Delivered at the first visit. */
  firstTry: number;
  metres: number;
  /** Seconds at the customers' doors. */
  doorSeconds: number;
  late: number;
  returned: number;
}

export const emptyTally = (): Tally => ({ delivered: 0, firstTry: 0, metres: 0, doorSeconds: 0, late: 0, returned: 0 });

/** Rials. Sample prices; a real company brings its own. */
const PER_DROP: Record<VehicleKind, number> = { bike: 420_000, van: 780_000, truck: 1_250_000 };
const PER_KM: Record<VehicleKind, number> = { bike: 48_000, van: 95_000, truck: 160_000 };
const PLATFORM_PERCENT = 12;

export interface Payout {
  gross: number;
  fee: number;
  net: number;
}

/** What a courier is owed. Everything is a whole number of Rials, so nothing gets lost in rounding. */
export function payout(kind: VehicleKind, tally: Tally): Payout {
  const gross = (tally.delivered + tally.returned) * PER_DROP[kind] + Math.round((tally.metres * PER_KM[kind]) / 1000);
  const fee = Math.floor((gross * PLATFORM_PERCENT) / 100);
  return { gross, fee, net: gross - fee };
}

/** Paya moves money between banks in batches; these are the rounds of a working day. */
export const PAYA_ROUNDS = ["03:45", "09:45", "12:45", "18:45"] as const;
/** The most one online Paya order may carry, since Aban 1405. */
export const PAYA_LIMIT = 3_000_000_000;

export function nextPayaRound(minutesOfDay: number): string {
  const minutes = (round: string) => Number(round.slice(0, 2)) * 60 + Number(round.slice(3));
  return PAYA_ROUNDS.find((round) => minutes(round) > minutesOfDay) ?? PAYA_ROUNDS[0];
}

/** Splits an amount so that no order goes over the Paya limit. */
export function payaOrders(amount: number): number[] {
  const orders: number[] = [];
  for (let left = amount; left > 0; left -= PAYA_LIMIT) orders.push(Math.min(left, PAYA_LIMIT));
  return orders;
}

/** The check digits of an Iranian account number (ISO 13616). */
export function isIban(iban: string): boolean {
  if (!/^IR\d{24}$/.test(iban)) return false;
  const digits = `${iban.slice(4)}1827${iban.slice(2, 4)}`;
  return [...digits].reduce((rest, digit) => (rest * 10 + Number(digit)) % 97, 0) === 1;
}

/** The bank reads this file: one line for each payment. */
export function payaFile(rows: { iban: string; name: string; net: number }[]): string {
  const lines = rows.flatMap((row) => payaOrders(row.net).map((amount) => [row.iban, `"${row.name.replaceAll('"', '""')}"`, String(amount)].join(",")));
  return ["iban,name,amount_rial", ...lines].join("\r\n");
}

import { createHmac, timingSafeEqual } from "node:crypto";

export type Role = "dispatcher" | "driver" | "customer";

export interface Claims {
  role: Role;
  /** The courier or the order this token is for; «*» for a dispatcher. */
  sub: string;
  /** Milliseconds. */
  exp: number;
}

const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest();

export function issue(claims: Claims, secret: string): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}

/** The claims of a genuine token that has not run out, or null. */
export function verify(token: string, secret: string, now: number): Claims | null {
  const [payload = "", signature = "", ...rest] = token.split(".");
  const given = Buffer.from(signature, "base64url");
  const wanted = sign(payload, secret);
  if (rest.length > 0 || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as Claims;
  return claims.exp > now ? claims : null;
}

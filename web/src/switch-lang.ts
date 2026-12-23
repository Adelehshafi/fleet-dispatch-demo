import { T } from "../../core/lang.ts";

/** Remembers the other language and opens the page in it. */
export function switchLang(): void {
  const next = T("fa", "en");
  try { localStorage.setItem("fleetflow-lang", next); } catch { /* The address below still carries the choice. */ }
  const url = new URL(location.href);
  url.searchParams.set("lang", next);
  location.replace(url);
}

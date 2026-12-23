/**
 * English by default, Persian as an option. On the page, the script in web/index.html has set the
 * language before this file loads, and it stays until a reload. The server reads FLEET_LANG.
 */
const page = (globalThis as { document?: Document }).document;
export const isFa = (page ? page.documentElement.lang : (globalThis as { process?: NodeJS.Process }).process?.env.FLEET_LANG) === "fa";

/** The text, or anything else, for the language in use. */
export const T = <A>(en: A, fa: A): A => (isFa ? fa : en);

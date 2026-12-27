// Turns the form in the Help menu into a new issue on GitHub. It opens in the browser, filled in, and the user sends it from there. That way
// the app needs no password or token, and nothing leaves the computer before the user has seen it.

import { REPOSITORY } from "./name.ts";

export const COMPONENTS = ["Block drawing", "Part settings", "Results and charts", "3D view", "Engines", "Opening and saving files", "Installing, starting, and updating", "Other"] as const;
export type Component = (typeof COMPONENTS)[number];

export interface Report { component: Component; text: string; /** What the app adds about itself. */ about: string }

/** Windows opens addresses of up to 2,081 characters. */
const LONGEST = 2000;
const PASTE = "(The description was too long to come along. It is on the clipboard: paste it here.)";

/** `whole` is false if the text didn't fit. Then `body` has to go another way. */
export function issueFor(r: Report): { url: string; body: string; whole: boolean } {
  const text = r.text.trim(), first = text.split(/\r?\n/)[0].trim(), letters = [...first], title = `${r.component}: ${letters.length > 70 ? `${letters.slice(0, 69).join("").trimEnd()}…` : first}`;
  const foot = `\n\n---\nComponent: ${r.component}\n${r.about}`, url = (body: string) => `${REPOSITORY}/issues/new?${new URLSearchParams({ title, body })}`;
  const all = url(text + foot), whole = all.length <= LONGEST;
  return { url: whole ? all : url(PASTE + foot), body: text, whole };
}

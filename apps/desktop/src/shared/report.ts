// Turns the form in the Help menu into a new issue on GitHub. It opens in the browser, filled in, and the user sends it from there. That way
// the app needs no password or token, and nothing leaves the computer before the user has seen it.

import { REPOSITORY } from "./name.ts";

export const CATEGORIES = ["Block drawing", "Part settings", "Results and charts", "3D view", "Engines", "Opening and saving files", "Installing, starting, and updating", "Feature Request", "Other"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Report { category: Category; observed: string; expected: string; about: string }

/** Windows opens addresses of up to 2,081 characters. */
const LONGEST = 2000;
const PASTE = "Paste the report from your clipboard here.";

/** `whole` is false if the text didn't fit. Then `body` has to go another way. */
export function issueFor(r: Report): { url: string; body: string; whole: boolean } {
  const observed = r.observed.trim(), expected = r.expected.trim();
  const first = observed.split(/\r?\n/)[0].trim(), letters = [...first];
  const title = `${r.category}: ${letters.length > 70 ? `${letters.slice(0, 69).join("").trimEnd()}…` : first}`;
  const text = `### Observed behavior\n\n${observed}\n\n### Expected behavior\n\n${expected}`;
  const foot = `\n\n---\nCategory: ${r.category}\n${r.about}`;
  const url = (body: string) => `${REPOSITORY}/issues/new?${new URLSearchParams({ title, body })}`;
  const all = url(text + foot), whole = all.length <= LONGEST;
  return { url: whole ? all : url(PASTE + foot), body: text, whole };
}

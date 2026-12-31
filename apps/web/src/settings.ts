import { isWire, WIRES } from "@app/engines/shared";
import type { Panes, Settings } from "../../desktop/src/shared/protocol.ts";

// The site stores its picker choice under this name across all paths on the origin.
export const themeKey = "k9eo-theme";

function themeCookie() {
  try { return document.cookie.match(/(?:^|;\s*)k9eo-theme=([^;]*)/)?.[1] ?? null; }
  catch { return null; }
}

export function siteTheme(): Settings["theme"] {
  let choice = themeCookie();
  if (choice === null) {
    try { choice = localStorage.getItem(themeKey); } catch { /* Storage is optional. */ }
  }
  if (choice === "classic-dark" || choice === "dark" || choice === "mocha") return "dark";
  if (choice === "classic-light" || choice === "light" || choice === "latte") return "light";
  return "system";
}

// Only remember the settings that work in a browser.
export function restore(first: Settings, value: string | null): Settings {
  const settings: Settings = { ...first, engines: [{ path: "nec2", name: "NEC-2", version: "", included: true }, ...WIRES], engine: "nec2", started: false, autoUpdate: false, keepLocal: false };
  try {
    const { engine, units, region, started, panes } = JSON.parse(value ?? "{}");
    if (isWire(engine)) settings.engine = engine;
    if (units === "metric" || units === "feet") settings.units = units;
    if (region === "us" || region === "global") settings.region = region;
    if (typeof started === "boolean") settings.started = started;
    if (panes) {
      const valid: Panes = {};
      for (const key of ["left", "right", "view", "parts", "checks"] as const) {
        const share = panes[key];
        if (typeof share === "number" && share > 0 && share < 1) valid[key] = share;
      }
      settings.panes = valid;
    }
  } catch { /* Ignore damaged settings. */ }
  return settings;
}

export class Preferences {
  private key: string;
  consent: string;
  constructor(scope: string) {
    this.key = scope + ".settings";
    this.consent = scope + ".keep";
  }

  allowed() {
    try { return localStorage.getItem(this.consent) === "yes"; }
    catch { return false; }
  }

  read(first: Settings) {
    let value = null;
    try { value = localStorage.getItem(this.key); } catch { /* Storage is optional. */ }
    return { ...restore(first, value), theme: siteTheme(), keepLocal: this.allowed() };
  }

  save(patch: Partial<Settings>) {
    const { keepLocal, theme, ...rest } = patch;
    if (theme) {
      // The website reads local storage. Clear a legacy cookie so it cannot mask later changes there.
      if (themeCookie() !== null) document.cookie = `${themeKey}=; Path=/; Max-Age=0`;
      if (theme === "system") localStorage.removeItem(themeKey);
      else localStorage.setItem(themeKey, "classic-" + theme);
    }
    if (keepLocal !== undefined) {
      if (keepLocal) localStorage.setItem(this.consent, "yes");
      else localStorage.removeItem(this.consent);
    }
    if (Object.keys(rest).length) {
      let previous;
      try { previous = JSON.parse(localStorage.getItem(this.key) ?? "{}"); } catch { /* Replace unreadable settings. */ }
      const { engine, units, region, started, panes } = { ...previous, ...rest };
      localStorage.setItem(this.key, JSON.stringify({ engine, units, region, started, panes }));
    }
  }
}

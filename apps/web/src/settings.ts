import type { Panes, Settings } from "../../desktop/src/shared/protocol.ts";

// Only remember the settings that work in a browser.
export function restore(first: Settings, value: string | null): Settings {
  const settings: Settings = { ...first, engine: "nec2", started: false, autoUpdate: true, keepLocal: false };
  try {
    const { units, region, theme, started, autoUpdate, panes } = JSON.parse(value ?? "{}");
    if (units === "metric" || units === "feet") settings.units = units;
    if (region === "us" || region === "global") settings.region = region;
    if (theme === "system" || theme === "light" || theme === "dark") settings.theme = theme;
    if (typeof started === "boolean") settings.started = started;
    if (typeof autoUpdate === "boolean") settings.autoUpdate = autoUpdate;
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
    return { ...restore(first, value), keepLocal: this.allowed() };
  }

  save(patch: Partial<Settings>) {
    const { keepLocal, ...rest } = patch;
    if (keepLocal !== undefined) {
      if (keepLocal) localStorage.setItem(this.consent, "yes");
      else localStorage.removeItem(this.consent);
    }
    if (Object.keys(rest).length) {
      let previous;
      try { previous = JSON.parse(localStorage.getItem(this.key) ?? "{}"); } catch { /* Replace unreadable settings. */ }
      const { units, theme, region, started, autoUpdate, panes } = { ...previous, ...rest };
      localStorage.setItem(this.key, JSON.stringify({ units, theme, region, started, autoUpdate, panes }));
    }
  }
}

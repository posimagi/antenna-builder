// What the menus offer, and the keys that do the same. The menu bar, the keyboard, and the list of shortcuts are all made from this.

import { web } from "./platform.ts";
import type { Settings } from "../shared/protocol.ts";
import { deleteSelection, duplicateSelection } from "./diagram/Diagram.tsx";
import { showEngines } from "./panels/Engines.tsx";
import { changeSettings, isUnsaved, newAntenna, openDialog, openProject, redo, saveProject, type State, undo, useApp, zoomDrawing } from "./store.ts";

export interface Command {
  label: string;
  run(): void;
  /** As shown in the menu. "Ctrl" stands for the Command key on a Mac. */
  keys?: string;
  /** Other keys that do the same. */
  also?: string[];
  /** Works while typing in a field too. */
  always?: boolean;
  /** Leaves a field that is being typed in as it is. */
  aside?: boolean;
  off?: (s: State) => boolean;
  /** For choices and switches: whether this one is on. */
  on?: (s: State) => boolean;
  /** A switch on its own, not one of several choices. */
  toggle?: boolean;
  hint?: string;
}
/** Commands between two lines of a menu. With a title, it is a choice between them. */
export interface Section { title?: string; items: Command[] }
export interface Menu { label: string; sections: Section[] }

const choice = <K extends keyof Settings>(key: K, label: string, value: Settings[K], hint?: string): Command => ({ label, run: () => void changeSettings({ [key]: value }), on: (s) => s.settings[key] === value, ...(hint ? { hint } : {}) });

/** One step of the zoom buttons. */
export const ZOOM_STEP = 1.3;
/** Whether the drawing is on screen. */
const drawing = (s: State) => !s.choosing && (!s.big || s.big === "blocks");
export const mac = navigator.platform.startsWith("Mac");

const desktop = (section: Section) => web ? [] : [section];

// Browser shortcuts belong to the browser. The View menu scales the whole editor.
const pageScales = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
function zoomPage(step: number) {
  const { settings } = useApp.getState();
  const zoom = step ? pageScales[pageScales.indexOf(settings.zoom) + step] : 1;
  useApp.setState({ settings: { ...settings, zoom } });
}

const zoomCommands: Command[] = web ? [
  { label: "Zoom in", run: () => zoomPage(1), off: s => s.settings.zoom >= pageScales[pageScales.length - 1] },
  { label: "Zoom out", run: () => zoomPage(-1), off: s => s.settings.zoom <= pageScales[0] },
  { label: "Reset zoom", run: () => zoomPage(0), off: s => s.settings.zoom === 1 },
] : [
  { label: "Zoom in", keys: "Ctrl+Plus", also: ["Ctrl+Shift+Plus", "Ctrl+="], always: true, aside: true, run: () => zoomDrawing(ZOOM_STEP), off: s => !drawing(s) || s.view.zoom >= s.most, hint: `Makes the drawing larger. ${mac ? "⌘" : "Ctrl"} and the mouse wheel do the same` },
  { label: "Zoom out", keys: "Ctrl+Minus", always: true, aside: true, run: () => zoomDrawing(1 / ZOOM_STEP), off: s => !drawing(s) || s.view.zoom <= 1 },
  { label: "Reset zoom", keys: "Ctrl+0", always: true, aside: true, run: () => zoomDrawing(0), off: s => !drawing(s) || s.view.zoom <= 1, hint: "Shows all of it" },
];

export const MENUS: Menu[] = [
  { label: "File", sections: [
    { items: [{ label: "New…", keys: web ? undefined : "Ctrl+N", always: true, run: newAntenna }, { label: "Open…", keys: "Ctrl+O", always: true, run: () => void openProject() }] },
    ...(web ? [{ items: [{ label: "Recent files and drafts…", run: () => openDialog("local") }] }] : []),
    { items: [{ label: "Save", keys: "Ctrl+S", always: true, run: () => void saveProject(), off: (s) => s.path !== null && !isUnsaved(s) }, { label: "Save as…", keys: "Ctrl+Shift+S", always: true, run: () => void saveProject(true) }] },
    { items: [{ label: "Engine input…", run: () => openDialog("deck"), off: (s) => !s.compiled.ok || !s.compiled.ports.length || s.engine?.id === "manual", hint: "What the engine is given, to look at or to save for another program" }] },
    ...desktop({ items: [{ label: mac ? "Quit" : "Exit", keys: mac ? "Ctrl+Q" : "Alt+F4", run: () => window.app.exit() }] }),
  ] },
  { label: "Edit", sections: [
    { items: [{ label: "Undo", keys: "Ctrl+Z", run: undo, off: (s) => !s.past.length && (!s.gesture || s.gesture === s.project) }, { label: "Redo", keys: mac ? "Ctrl+Shift+Z" : "Ctrl+Y", also: [mac ? "Ctrl+Y" : "Ctrl+Shift+Z"], run: redo, off: (s) => !s.future.length }] },
    { items: [{ label: "Add a part…", keys: "/", run: () => openDialog("add") }] },
    { items: [
      { label: "Duplicate", keys: "Ctrl+D", run: duplicateSelection, off: (s) => !s.selected || s.project.blocks.find((b) => b.id === s.selected)?.type === "radio", hint: "Copies the selected part" },
      { label: "Delete", keys: "Delete", also: ["Backspace"], run: deleteSelection, off: (s) => !s.selected && s.line === null, hint: "Removes the selected part or line" },
    ] },
  ] },
  { label: "View", sections: [{ items: zoomCommands }, ...desktop({ title: "Interface scaling", items: [0.8, 1, 1.25, 1.5, 2].map((z) => choice("zoom", `${z * 100}%`, z)) }),
    ...desktop({ title: "Theme", items: [choice("theme", "System", "system", "Follows the system setting"), choice("theme", "Light", "light"), choice("theme", "Dark", "dark")] }),
    { items: [{ label: "Reset interface…", run: () => openDialog("reset"), hint: web ? "Restore the original pane sizes" : "The panes, the window, and the interface scaling" }] }] },
  { label: "Config", sections: [
    { title: "Units", items: [choice("units", "Metric", "metric"), choice("units", "Feet and inches", "feet")] },
    { title: "Band plan", items: [choice("region", "US", "us", "Hides the bands that aren't amateur bands in the US"), choice("region", "Global", "global", "All amateur bands of the three ITU regions")] },
    { items: [{ label: "Engines…", run: showEngines }] },
  ] },
  { label: "Help", sections: [
    { items: [{ label: "Keyboard shortcuts", keys: "?", run: () => openDialog("keys") }] },
    ...desktop({ items: [{ label: "Check for updates", run: () => openDialog("updates") }, { label: "Check for updates automatically", toggle: true, on: (s) => s.settings.autoUpdate, run: () => void changeSettings({ autoUpdate: !useApp.getState().settings.autoUpdate }) }] }),
    { items: [{ label: "Report an issue…", run: () => openDialog("report") }] },
    { items: [{ label: "About", run: () => openDialog("about") }] },
  ] },
];

/** Keys as this computer writes them. */
export const shown = (keys: string) => (mac ? keys.replace("Ctrl+Shift+", "⇧⌘").replace("Ctrl+", "⌘").replace("Plus", "+").replace("Minus", "−") : keys);

/** What was pressed, written as in the list above. Signs such as / and ? count as they are, whatever it takes to type them. */
const pressed = (e: KeyboardEvent) => { const k = e.key === "+" ? "Plus" : e.key === "-" ? "Minus" : e.key.length === 1 ? e.key.toUpperCase() : e.key; return e.ctrlKey || e.metaKey ? `Ctrl+${e.shiftKey ? "Shift+" : ""}${k}` : k; };
const all = MENUS.flatMap((m) => m.sections.flatMap((s) => s.items));

/** Runs the command that belongs to a key, if there is one. In a field that is idle, only keys with Ctrl count, and while typing only the commands meant for that. */
export function runKey(e: KeyboardEvent, field: "typing" | "idle" | null): boolean {
  if (e.altKey) return false;
  const keys = pressed(e), c = all.find((x) => (x.keys === keys || x.also?.includes(keys)) && (x.always || !field || (field === "idle" && (e.ctrlKey || e.metaKey))));
  if (!c) return false;
  e.preventDefault();
  const el = e.target as HTMLElement, typing = field === "typing" && !c.aside;
  if (typing) el.blur(); // applies what was typed
  if (!c.off?.(useApp.getState())) c.run();
  if (typing) requestAnimationFrame(() => { if (el.isConnected && document.activeElement === document.body) el.focus({ preventScroll: true }); }); // and typing goes on, after saving for example
  return true;
}

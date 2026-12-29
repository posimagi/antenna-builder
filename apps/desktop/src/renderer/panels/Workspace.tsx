import { useEffect, useState } from "react";
import { web } from "../platform.ts";
import { type Pane, useApp } from "../store.ts";

type Page = Pane | "parts" | "inspector";
const layout = () => !web || (innerWidth >= 1000 && innerHeight >= 560) ? "wide" : innerWidth >= 720 && innerHeight >= 500 ? "tablet" : "phone";

/** The same panes stay mounted as the browser changes size, keeping the camera, chart and edits. */
export function useWorkspace() {
  const [size, setSize] = useState(layout), [page, setPage] = useState<Page>("blocks");
  const choosing = useApp(s => s.choosing), selected = useApp(s => !!s.selected || s.line !== null);
  const compact = size !== "wide", phone = size === "phone";
  const pane = !phone && (page === "parts" || page === "inspector") ? "blocks" : page;
  useEffect(() => {
    if (!web) return;
    const resize = () => setSize(layout());
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (!compact) return;
    useApp.setState({ big: null });
    return useApp.subscribe((s, old) => {
      if (s.opened !== old.opened || s.choosing !== old.choosing) setPage("blocks");
      else if (s.project !== old.project && s.selected && s.selected !== old.selected) {
        setPage(page => page === "parts" ? "blocks" : page);
      }
      if (!s.selected && s.line === null && (old.selected || old.line !== null)) setPage(page => page === "inspector" ? "blocks" : page);
    });
  }, [compact]);
  useEffect(() => {
    if (!phone) return;
    const move = (e: KeyboardEvent) => {
      const s = useApp.getState(), el = e.target as Element;
      if (s.dialog || s.question || !s.selected || !el.closest) return;
      if (e.key === "Enter" && el.closest(".diagram [data-block]")?.getAttribute("data-block") === s.selected) {
        setPage("inspector");
        requestAnimationFrame(() => document.querySelector<HTMLElement>(".fields .field :is(input,select)")?.focus());
      } else if (e.key === "Escape" && el.closest(".inspector") && !s.gesture && !el.hasAttribute("data-draft")) {
        setPage("blocks");
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`.diagram [data-block="${CSS.escape(s.selected!)}"][tabindex]`)?.focus());
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", move, true);
    return () => window.removeEventListener("keydown", move, true);
  }, [phone]);
  const tab = (value: Page, label: string) => <button data-pane={value} aria-pressed={pane === value} disabled={value === "inspector" && !selected} onClick={() => setPage(value)}>{label}</button>;
  const nav = compact && <nav className="pane-nav" aria-label="Workspace">
    {tab("blocks", choosing ? "New" : "Blocks")}
    {phone && <>{tab("parts", "Parts")}{tab("inspector", "Settings")}</>}
    {tab("view", "3D view")}{tab("results", "Results")}
  </nav>;
  return { compact, nav, pane, size, editPart: phone && selected && <button className="link" onClick={() => setPage("inspector")}>Edit selection</button> };
}

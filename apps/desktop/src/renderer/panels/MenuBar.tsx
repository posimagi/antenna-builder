// The menu bar. It is part of the window, not of the system, so that it follows the theme.
// It works like the menus of other desktop programs: Alt or F10 goes to it, Alt with a letter opens a menu, and arrow keys move around.
// On a Mac, that key is for typing special characters, so there it is only F10.

import { useEffect, useRef, useState } from "react";
import { type Command, mac, type Menu, MENUS, shown } from "../commands.ts";
import { useApp } from "../store.ts";

const buttons = (from: Element | null) => [...(from?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]") ?? [])];
const blocked = () => { const s = useApp.getState(); return !!s.dialog || !!s.question; };

export function MenuBar() {
  const bar = useRef<HTMLDivElement>(null), before = useRef<HTMLElement | SVGElement | null>(null);
  // A click that follows the pointer into another menu should leave that menu open.
  const followed = useRef<number | null>(null);
  const [open, setOpen] = useState<number | null>(null), [letters, setLetters] = useState(false);
  const tops = () => [...bar.current!.querySelectorAll<HTMLButtonElement>(".top")];
  /** Where the focus was, unless that is a field: going back there would start another round of typing. */
  const remember = () => { const el = document.activeElement; if (!bar.current?.contains(el)) before.current = el && !/^(INPUT|TEXTAREA|SELECT|BODY)$/.test(el.tagName) ? (el as HTMLElement) : null; };
  const close = (back = true) => {
    followed.current = null;
    setOpen(null); setLetters(false);
    if (!back) return;
    if (before.current?.isConnected) before.current.focus({ preventScroll: true }); else (document.activeElement as HTMLElement | null)?.blur();
  };
  /** Opens a menu from the keyboard, with its first or last command selected. */
  const show = (i: number, last = false) => { setOpen(i); requestAnimationFrame(() => buttons(bar.current?.querySelector(".drop") ?? null).at(last ? -1 : 0)?.focus()); };
  const choose = (c: Command) => { if (c.off?.(useApp.getState())) return; close(); c.run(); };

  useEffect(() => {
    let alone = false; // Alt counts when it is pressed and let go without anything in between
    const down = (e: KeyboardEvent) => {
      const alt = !mac && e.key === "Alt" && !e.ctrlKey && !e.shiftKey;
      alone = alt && (alone || !e.repeat);
      if (blocked()) return;
      if (alt) { e.preventDefault(); setLetters(true); return; }
      const i = !mac && e.altKey && !e.ctrlKey && !e.metaKey ? MENUS.findIndex((m) => m.label[0].toLowerCase() === e.key.toLowerCase()) : -1;
      if (i < 0 && (e.key !== "F10" || e.shiftKey)) return;
      e.preventDefault(); e.stopPropagation(); remember(); setLetters(true);
      if (i >= 0) show(i); else tops()[0].focus();
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== "Alt") return;
      e.preventDefault();
      if (!alone || blocked()) { if (!bar.current?.contains(document.activeElement)) setLetters(false); }
      else if (bar.current?.contains(document.activeElement)) close();
      else { remember(); tops()[0].focus(); }
      alone = false;
    };
    const outside = (e: PointerEvent) => { alone = false; if (!bar.current?.contains(e.target as Node)) { setOpen(null); setLetters(false); } };
    const away = () => { alone = false; setOpen(null); setLetters(false); };
    window.addEventListener("keydown", down, true); window.addEventListener("keyup", up, true); window.addEventListener("pointerdown", outside, true); window.addEventListener("blur", away);
    return () => { window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up, true); window.removeEventListener("pointerdown", outside, true); window.removeEventListener("blur", away); };
  }, []);

  const keys = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) { close(); return; } // the shortcut itself still counts
    if (e.altKey || e.key === "Alt" || e.key === "F10") return;
    if (e.key === "Tab" && open === null && !letters) return; // reached with Tab, so it goes on from here
    e.stopPropagation(); // a "/" or Delete in here is not meant for the drawing
    const top = tops(), here = document.activeElement as HTMLButtonElement, now = open ?? top.indexOf(here), list = buttons(bar.current!.querySelector(".drop")), at = list.indexOf(here);
    const side = (d: number) => { const i = (now + d + top.length) % top.length; if (open === null) top[i].focus(); else show(i); };
    const go = (i: number) => list[(i + list.length) % list.length]?.focus();
    const act = { ArrowRight: () => side(1), ArrowLeft: () => side(-1), Escape: () => { if (open === null) close(); else { setOpen(null); top[open].focus(); } }, Tab: () => close(),
      ArrowDown: () => (open === null ? show(now) : go(at + 1)), ArrowUp: () => (open === null ? show(now, true) : go(at < 0 ? -1 : at - 1)), Home: () => (open === null ? top[0].focus() : go(0)), End: () => (open === null ? top.at(-1)!.focus() : go(-1)) }[e.key];
    if (act) { e.preventDefault(); act(); return; }
    if (e.key.length !== 1 || e.key === " ") return;
    // A letter goes to the next command that starts with it, or opens a menu.
    const from = open === null ? top : list, start = from.indexOf(here), hit = from.map((_, i) => from[(start + 1 + i + from.length) % from.length]).find((x) => x.dataset.label!.toLowerCase().startsWith(e.key.toLowerCase()));
    if (hit && open === null) show(top.indexOf(hit)); else hit?.focus();
  };

  return (
    <div className={`menubar ${letters ? "letters" : ""}`} role="menubar" aria-label="Menus" ref={bar} onKeyDown={keys}>
      {MENUS.map((m, i) => (
        <div key={m.label} className="entry" onPointerEnter={e => {
          if (e.pointerType === "mouse" && open !== null && open !== i) {
            followed.current = i;
            setOpen(i);
            tops()[i].focus();
          }
        }} onPointerLeave={() => { followed.current = null; }}>
          <button className="top" role="menuitem" data-label={m.label} aria-haspopup="menu" aria-expanded={open === i} tabIndex={i ? -1 : 0} onPointerDown={remember}
            onClick={e => {
              const justOpened = e.detail > 0 && followed.current === i;
              followed.current = null;
              if (justOpened) return;
              if (open === i) close(); else if (e.detail === 0) show(i); else setOpen(i);
            }}><span>{m.label[0]}</span>{m.label.slice(1)}</button>
          {open === i && <Drop menu={m} choose={choose} />}
        </div>
      ))}
    </div>
  );
}

function Drop({ menu, choose }: { menu: Menu; choose: (c: Command) => void }) {
  const s = useApp();
  return (
    <div className="drop" role="menu" aria-label={menu.label}>
      {menu.sections.map((x, i) => (
        <div key={i} role="group" aria-label={x.title}>
          {x.title && <div className="heading" aria-hidden="true">{x.title}</div>}
          {x.items.map((c) => (
            <button key={c.label} data-label={c.label} tabIndex={-1} title={c.hint} role={c.toggle ? "menuitemcheckbox" : c.on ? "menuitemradio" : "menuitem"} {...(c.on ? { "aria-checked": c.on(s) } : {})}
              aria-disabled={c.off?.(s) ?? false} {...(c.keys ? { "aria-keyshortcuts": c.keys.replace("Ctrl", "Control") } : {})} onPointerMove={e => { if (e.pointerType === "mouse") e.currentTarget.focus(); }} onClick={() => choose(c)}>
              <i aria-hidden="true">{c.on?.(s) ? (c.toggle ? "✓" : "●") : ""}</i><span>{c.label}</span>{c.keys && <kbd aria-hidden="true">{shown(c.keys)}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

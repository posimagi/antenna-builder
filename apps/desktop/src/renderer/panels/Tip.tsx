import { useEffect, useRef } from "react";
import { web } from "../platform.ts";
import { pageScale } from "../store.ts";

/** Native tooltips cover the mouse. Show the same help for keyboard focus and touch. */
export function Tip() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let clicked = false; // a field that was clicked counts as reached by keyboard, but the mouse shows its own tooltip
    let away = false, next = 0; // whether another window has the keyboard. A list that is open is one, too
    const el = box.current!, hide = () => { cancelAnimationFrame(next); if (el.matches(":popover-open")) el.hidePopover(); };
    const show = (e: FocusEvent) => { hide(); const t = e.target as Element; if (away) away = false; else next = requestAnimationFrame(() => { if (document.activeElement === t) open(t); }); }; // a list that is just opening has to finish first
    const open = (t: Element, touch = false) => {
      const around = t.closest?.("label"), about = t.getAttribute("title") || t.getAttribute("aria-description") || around?.title;
      if (!about || (!touch && (!t.matches?.(":focus-visible") || (clicked && t.matches("input,textarea,select"))))) return;
      el.textContent = about;
      el.showPopover();
      const at = (around ?? t).getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = el;
      const scale = pageScale(), left = at.left / scale, bottom = at.bottom / scale;
      el.style.left = `${Math.max(8, Math.min(left, innerWidth / scale - w - 8))}px`;
      el.style.top = `${bottom + 6 + h < innerHeight / scale ? bottom + 6 : Math.max(8, at.top / scale - h - 6)}px`;
    };
    const key = (e: KeyboardEvent) => { clicked = false; if (e.key === "Escape") hide(); }, press = () => { clicked = true; hide(); }, leave = () => { away = document.activeElement !== null && document.activeElement !== document.body; hide(); };
    addEventListener("focusin", show); addEventListener("focusout", hide); addEventListener("keydown", key, true); addEventListener("scroll", hide, true); addEventListener("pointerdown", press, true); addEventListener("input", hide, true); addEventListener("blur", leave);
    const stopTouch = web ? touchHelp(open) : undefined;
    return () => { stopTouch?.(); removeEventListener("focusin", show); removeEventListener("focusout", hide); removeEventListener("keydown", key, true); removeEventListener("scroll", hide, true); removeEventListener("pointerdown", press, true); removeEventListener("input", hide, true); removeEventListener("blur", leave); };
  }, []);
  return <div ref={box} popover="manual" className="tip-box" aria-hidden="true" />;
}

// Tap a reading or field label. Hold a button to read its hint without activating it.
function touchHelp(open: (target: Element, touch: boolean) => void) {
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  let held: { target: Element; id: number; x: number; y: number; start: number } | undefined;
  let skipClick = false;
  addEventListener("pointerdown", e => {
    held = undefined;
    skipClick = false;
    if (e.pointerType !== "touch" || !e.isPrimary || !(e.target instanceof Element)) return;
    if (e.target.closest("input, select, textarea, a, dialog, .diagram")) return;
    const target = e.target.closest("[title], [aria-description]");
    const button = e.target.closest("button");
    if (!target || (button && target !== button)) return;
    if (!target.matches("button, .tile, .field label, output, .losses tr, .losses td, .all-bands small")) return;
    held = { target, id: e.pointerId, x: e.clientX, y: e.clientY, start: e.timeStamp };
  }, options);
  addEventListener("pointermove", e => {
    if (held?.id === e.pointerId && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 10) held = undefined;
  }, options);
  addEventListener("pointercancel", () => { held = undefined; }, options);
  addEventListener("scroll", () => { held = undefined; }, options);
  addEventListener("contextmenu", e => { if (held) e.preventDefault(); }, options);
  addEventListener("pointerup", e => {
    if (!held || held.id !== e.pointerId) return;
    const { target, start } = held;
    held = undefined;
    if (!target.isConnected || (target.matches("button") && e.timeStamp - start < 450)) return;
    skipClick = true;
    // Let the browser finish its focus changes before showing the help.
    requestAnimationFrame(() => { if (skipClick && target.isConnected) open(target, true); });
  }, options);
  addEventListener("click", e => {
    if (!skipClick || !e.detail) return;
    e.preventDefault();
    e.stopPropagation();
  }, options);
  return () => listeners.abort();
}

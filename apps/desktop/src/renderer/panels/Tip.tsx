import { useEffect, useRef } from "react";

/** Shows the tooltip of whatever the keyboard goes to, until something is done there. The browser shows them only for the mouse. */
export function Tip() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let clicked = false; // a field that was clicked counts as reached by keyboard, but the mouse shows its own tooltip
    let away = false, next = 0; // whether another window has the keyboard. A list that is open is one, too
    const el = box.current!, hide = () => { cancelAnimationFrame(next); if (el.matches(":popover-open")) el.hidePopover(); };
    const show = (e: FocusEvent) => { hide(); const t = e.target as Element; if (away) away = false; else next = requestAnimationFrame(() => { if (document.activeElement === t) open(t); }); }; // a list that is just opening has to finish first
    const open = (t: Element) => {
      const around = t.closest?.("label"), about = t.matches?.(":focus-visible") && (t.getAttribute("title") || t.getAttribute("aria-description") || around?.title);
      if (!about || (clicked && t.matches("input,textarea,select"))) return;
      el.textContent = about;
      el.showPopover();
      const at = (around ?? t).getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = el;
      el.style.left = `${Math.max(8, Math.min(at.left, innerWidth - w - 8))}px`;
      el.style.top = `${at.bottom + 6 + h < innerHeight ? at.bottom + 6 : Math.max(8, at.top - h - 6)}px`;
    };
    const key = (e: KeyboardEvent) => { clicked = false; if (e.key === "Escape") hide(); }, press = () => { clicked = true; hide(); }, leave = () => { away = document.activeElement !== null && document.activeElement !== document.body; hide(); };
    addEventListener("focusin", show); addEventListener("focusout", hide); addEventListener("keydown", key, true); addEventListener("scroll", hide, true); addEventListener("pointerdown", press, true); addEventListener("input", hide, true); addEventListener("blur", leave);
    return () => { removeEventListener("focusin", show); removeEventListener("focusout", hide); removeEventListener("keydown", key, true); removeEventListener("scroll", hide, true); removeEventListener("pointerdown", press, true); removeEventListener("input", hide, true); removeEventListener("blur", leave); };
  }, []);
  return <div ref={box} popover="manual" className="tip-box" aria-hidden="true" />;
}

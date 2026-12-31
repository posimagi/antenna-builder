import { useRef, useState } from "react";
import { changeSettings, useApp } from "../store.ts";

const themes = ["system", "light", "dark"] as const;

export function ThemePicker() {
  const theme = useApp(s => s.settings.theme);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const items = () => [...menu.current!.querySelectorAll("button")];
  const move = (e: React.KeyboardEvent) => {
    if (e.key === "Tab") {
      // Let the browser move focus before the menu disappears.
      requestAnimationFrame(() => menu.current?.hidePopover());
      return;
    }
    const list = items(), at = list.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    list[(next + list.length) % list.length].focus();
  };
  return <div className="theme-picker">
    <button ref={toggle} className="theme-toggle" aria-label="Theme" aria-haspopup="menu" aria-expanded={open} aria-controls="theme-menu" popoverTarget="theme-menu"
      onKeyDown={e => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          menu.current!.showPopover({ source: e.currentTarget });
        }
      }}>
      <svg className="grayline" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <defs><clipPath id="gl-clip"><circle cx="12" cy="12" r="9" /></clipPath></defs>
        <g clipPath="url(#gl-clip)">
          <rect className="gl-day" width="24" height="24" />
          <path className="gl-night" d="M2 7L9.5 7C12 7 12 17 14.5 17L22 17L22 -4L2 -4Z" />
          <path className="gl-term" d="M2 7L9.5 7C12 7 12 17 14.5 17L22 17" />
        </g>
        <circle className="gl-globe" cx="12" cy="12" r="9" />
      </svg>
    </button>
    <div id="theme-menu" className="theme-menu" ref={menu} popover="auto" role="menu" aria-label="Theme" onKeyDown={move}
      onToggle={e => {
        setOpen(e.newState === "open");
        if (e.newState === "open") items()[themes.indexOf(theme)].focus();
      }}>
      {themes.map(value => <button key={value} role="menuitemradio" aria-checked={value === theme} tabIndex={-1} data-theme-choice={value}
        onClick={() => {
          void changeSettings({ theme: value });
          menu.current!.hidePopover();
          toggle.current!.focus({ preventScroll: true });
        }}>
        <span className="theme-swatch" aria-hidden="true" />{value[0].toUpperCase() + value.slice(1)}
      </button>)}
    </div>
  </div>;
}

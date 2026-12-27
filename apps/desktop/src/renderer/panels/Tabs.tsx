/** Arrow keys go from tab to tab, as everywhere else. */
function step(e: React.KeyboardEvent<HTMLButtonElement>) {
  const all = [...e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>("[role=tab]")], at = all.indexOf(e.currentTarget), to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  const next = all[(to + all.length) % all.length];
  next.focus(); next.click();
}

/** Tabs for what the element with the id `panel` shows. That one is labelled by `tab-` and the name of the tab. */
export function Tabs<T extends string>({ all, now, onPick, panel, label }: { all: readonly (readonly [T, string])[]; now: T; onPick: (tab: T) => void; panel: string; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {all.map(([k, l]) => <button key={k} role="tab" id={`tab-${k}`} aria-selected={now === k} aria-controls={panel} tabIndex={now === k ? 0 : -1} onClick={() => onPick(k)} onKeyDown={step}>{l}</button>)}
    </div>
  );
}

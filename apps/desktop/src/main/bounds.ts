// How large the window is, and where. Pure, so it can be tested without a screen.

export interface Place { width: number; height: number; x?: number; y?: number; maximized?: boolean }
export interface Area { x: number; y: number; width: number; height: number }

export const LEAST = { width: 1000, height: 640 };
/** Room for all parts without scrolling, with the settings below them, and for the results. */
const USUAL = { width: 1760, height: 1080 };

/** A new window takes most of a small screen, and no more than it needs of a large one. */
export const usual = (screen: Area): Place => ({
  width: Math.max(LEAST.width, Math.min(USUAL.width, Math.floor(screen.width * 0.95))),
  height: Math.max(LEAST.height, Math.min(USUAL.height, Math.floor(screen.height * 0.95))),
});

/** The window as it was left, or a new one. It keeps its place only where enough of it can be seen to take hold of it. */
export function placeOf(saved: unknown, screens: Area[], main: Area): Place {
  const s = saved as Partial<Place> | null | undefined, n = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!s || !n(s.width) || !n(s.height)) return usual(main);
  const size = { width: Math.max(LEAST.width, Math.round(s.width)), height: Math.max(LEAST.height, Math.round(s.height)), ...(s.maximized === true ? { maximized: true } : {}) };
  const { x, y } = s;
  if (!n(x) || !n(y)) return size;
  const seen = screens.some((a) => Math.min(x + size.width, a.x + a.width) - Math.max(x, a.x) >= 200 && y >= a.y - 10 && y < a.y + a.height - 60);
  return seen ? { ...size, x: Math.round(x), y: Math.round(y) } : size;
}

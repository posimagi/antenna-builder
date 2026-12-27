import { useEffect, useRef, useState } from "react";
import type { Answer } from "@app/analysis";

/**
 * The last answer with all of its band in it, for what is said about the band as a whole. A change first brings one frequency, and then the rest.
 * Until then, the one before stays, but no longer than a second. `late` says that it took longer. `on` is off while nothing is being calculated.
 */
export function useWhole(answer: Answer | undefined, on = true): { whole: Answer | null; late: boolean } {
  const last = useRef<Answer | null>(null), [late, setLate] = useState(false), waiting = on && !answer?.whole;
  if (!answer) last.current = null;
  else if (answer.whole) last.current = answer;
  else if (last.current?.band !== answer.band) last.current = null;
  useEffect(() => {
    if (!waiting) { setLate(false); return; }
    const t = setTimeout(() => setLate(true), 1000);
    return () => clearTimeout(t);
  }, [waiting]);
  return { whole: waiting && late ? null : last.current, late: waiting && late };
}

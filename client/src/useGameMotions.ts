import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GameMotion } from "../../shared/types.js";

const MOTION_LIFETIME = 850;

export function useGameMotions(history: readonly GameMotion[], connected: boolean): readonly GameMotion[] {
  const [active, setActive] = useState<GameMotion[]>([]);
  const lastSeen = useRef(history.at(-1)?.id ?? 0);
  const wasConnected = useRef(connected);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useLayoutEffect(() => {
    const newest = history.at(-1)?.id ?? 0;
    if (!connected || !wasConnected.current) {
      wasConnected.current = connected;
      lastSeen.current = newest;
      setActive((motions) => motions.length > 0 ? [] : motions);
      return;
    }
    if (newest <= lastSeen.current) return;
    const after = lastSeen.current;
    lastSeen.current = newest;
    const incoming = history.filter(({ id }) => id > after);
    setActive((motions) => [...motions, ...incoming]);

    const pending = timers.current;
    const timer = setTimeout(() => {
      pending.delete(timer);
      setActive((motions) => motions.filter(({ id }) => id <= after || id > newest));
    }, MOTION_LIFETIME);
    pending.add(timer);
  }, [history, connected]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  return active;
}

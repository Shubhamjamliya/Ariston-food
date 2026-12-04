import { useCallback, useEffect, useRef, useState } from "react";

export const COLLAPSE_DURATION_MS = 250;
const TOP_EXPAND_Y = 40;
const COLLAPSE_MIN_Y = 80;
const DOWN_THRESHOLD = 36;
const UP_THRESHOLD = 28;
const SCROLL_STOP_MS = 1000;

/**
 * Drives snap-in (collapsed) / snap-out (expanded) state for floating bottom cards
 * from window scroll events with hysteresis to avoid flicker.
 */
export function useScrollCollapse({ active = true, resetKey = null } = {}) {
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  const lastScrollYRef = useRef(typeof window !== "undefined" ? window.scrollY : 0);
  const downAccRef = useRef(0);
  const upAccRef = useRef(0);
  const stopTimerRef = useRef(null);

  const setCollapsedSafe = useCallback((next) => {
    if (collapsedRef.current === next) return;
    collapsedRef.current = next;
    setCollapsed(next);
  }, []);

  const expand = useCallback(() => {
    downAccRef.current = 0;
    upAccRef.current = 0;
    clearTimeout(stopTimerRef.current);
    setCollapsedSafe(false);
  }, [setCollapsedSafe]);

  useEffect(() => {
    expand();
  }, [resetKey, expand]);

  useEffect(() => {
    if (!active || typeof window === "undefined") {
      clearTimeout(stopTimerRef.current);
      return undefined;
    }

    lastScrollYRef.current = Math.max(0, window.scrollY || 0);

    const onScroll = () => {
      const y = Math.max(0, window.scrollY || 0);
      const lastY = lastScrollYRef.current;
      const delta = y - lastY;
      lastScrollYRef.current = y;

      clearTimeout(stopTimerRef.current);

      if (y <= TOP_EXPAND_Y) {
        downAccRef.current = 0;
        upAccRef.current = 0;
        setCollapsedSafe(false);
        return;
      }

      if (delta > 0) {
        downAccRef.current += delta;
        upAccRef.current = 0;
        if (y >= COLLAPSE_MIN_Y && downAccRef.current >= DOWN_THRESHOLD) {
          setCollapsedSafe(true);
        }
      } else if (delta < 0) {
        upAccRef.current += -delta;
        downAccRef.current = 0;
        if (upAccRef.current >= UP_THRESHOLD) {
          setCollapsedSafe(false);
        }
      }

      stopTimerRef.current = setTimeout(() => {
        downAccRef.current = 0;
        upAccRef.current = 0;
        setCollapsedSafe(false);
      }, SCROLL_STOP_MS);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(stopTimerRef.current);
    };
  }, [active, setCollapsedSafe]);

  return { collapsed, expand };
}

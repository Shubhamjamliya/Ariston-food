import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeBrowseScroll } from '@food/utils/browseScrollMemory';

export const COLLAPSE_DURATION_MS = 250;
const TOP_EXPAND_Y = 40;
const COLLAPSE_MIN_Y = 80;
const DOWN_THRESHOLD = 36;
const UP_THRESHOLD = 28;
const SCROLL_STOP_MS = 1000;

/**
 * Drives snap-in (collapsed) / snap-out (expanded) state for floating bottom cards
 * from the active browse screen's scroll position with hysteresis to avoid flicker.
 */
export function useScrollCollapse({ active = true, scrollPath = '/food/user', resetKey = null } = {}) {
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  const lastScrollYRef = useRef(0);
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
    if (!active) {
      clearTimeout(stopTimerRef.current);
      return undefined;
    }

    const handleScrollY = (y) => {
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

    const unsub = subscribeBrowseScroll(scrollPath, handleScrollY);
    return () => {
      unsub();
      clearTimeout(stopTimerRef.current);
    };
  }, [active, scrollPath, setCollapsedSafe]);

  return { collapsed, expand };
}

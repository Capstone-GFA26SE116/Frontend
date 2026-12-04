/**
 * Shared constants + hooks for the admin area.
 *
 * Kept apart from `admin-shared.tsx` to follow the rule
 * `react-refresh/only-export-components` (a component file only exports components).
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** Toast state shown on Admin pages. */
export interface AdminToastState {
  visible: boolean;
  message: string;
  tone: "success" | "error" | "info";
}

/** Empty toast value — used as the initial state. */
export const EMPTY_TOAST: AdminToastState = {
  visible: false,
  message: "",
  tone: "info",
};

/**
 * Small hook: copy to clipboard + notify on copy.
 */
export function useCopyToClipboard() {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setCopied(null);
    }
  }, []);

  return { copied, copy };
}

/**
 * Hook: close a menu when clicking outside.
 */
export function useOutsideClick<T extends HTMLElement>(
  onOutside: () => void,
): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onOutside();
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [onOutside]);

  return ref;
}

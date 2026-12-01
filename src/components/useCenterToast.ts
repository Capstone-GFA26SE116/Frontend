import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type ToastKind = "success" | "error" | "info";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  detail?: string;
}

interface ToastApi {
  show: (kind: ToastKind, title: string, detail?: string) => void;
  success: (title: string, detail?: string) => void;
  error: (title: string, detail?: string) => void;
  info: (title: string, detail?: string) => void;
  /** Tự đóng 1 toast theo id (dùng cho nút onDismiss của <CenterToasts>). */
  dismiss: (id: number) => void;
}

/* ===========================================================
 * Hook: useCenterToast
 * Trả về [toasts, api] — api.success()/error()/info() để bắn toast,
 * api.dismiss(id) để đóng thủ công, toasts để render.
 * Toast tự ẩn sau 3.2s, tự dismiss được bằng click.
 * =========================================================== */
export function useCenterToast(): [ToastItem[], ToastApi] {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (kind: ToastKind, title: string, detail?: string) => {
      const id = ++seq.current;
      setToasts((prev) => [...prev, { id, kind, title, detail }]);
      /*
       * Thời gian tự ẩn:
       *  - `error` → 8s (lỗi cần đọc kỹ, không nên biến mất sau 3 giây).
       *  - `success` / `info` → 3.2s.
       */
      const ttl = kind === "error" ? 8000 : 3200;
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, ttl);
      timers.current.push(timer);
    },
    []
  );

  const api = useMemo<ToastApi>(() => ({
    show,
    success: (title, detail) => show("success", title, detail),
    error: (title, detail) => show("error", title, detail),
    info: (title, detail) => show("info", title, detail),
    dismiss,
  }), [show, dismiss]);

  return [toasts, api];
}

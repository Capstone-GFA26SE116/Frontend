import { useCallback, useEffect, useRef, useState } from "react";
import { reviewMemoryApi } from "../../lib/api-client";
import { feedbackChanges, memoryRequest, readMemory, validMemory, writeMemory, type MemoryAction, type MemorySnapshot, type Vote } from "./review-memory";

type ErrorKind = "offline" | "conflict" | "write" | "cleanup" | null;

export function useReviewMemory(id?: string) {
  const [snapshot, setSnapshot] = useState<MemorySnapshot | null>(null);
  const [problem, setProblem] = useState<ErrorKind>(null);
  const [receipt, setReceipt] = useState<{ version: string | null; lines: string[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const sequence = useRef(0);
  const invalidate = useCallback(() => ++sequence.current, []);
  const state = snapshot?.userId === id ? snapshot : null;

  const reload = useCallback(async (): Promise<MemorySnapshot | null> => {
    if (!id || writing.current) return null;
    const generation = invalidate();
    const result = await reviewMemoryApi<MemorySnapshot>(AbortSignal.timeout(4000)).catch(() => null);
    if (generation !== sequence.current) return null;
    if (!result?.ok || !validMemory(result.data, id)) {
      setSnapshot(null);
      setProblem("offline");
      return null;
    }
    setSnapshot(result.data);
    setProblem(null);
    return result.data;
  }, [id, invalidate]);

  useEffect(() => {
    const refresh = () => { void reload(); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      invalidate();
      window.removeEventListener("focus", refresh);
    };
  }, [reload, invalidate]);

  async function change(action: MemoryAction, votes: Vote[] = []) {
    if (!id || !state || writing.current) return false;
    writing.current = true;
    setSaving(true);
    const generation = invalidate();
    try {
      const result = await reviewMemoryApi<MemorySnapshot>(AbortSignal.timeout(8000),
        memoryRequest(state, action, votes));
      if (generation !== sequence.current) return false;
      if (!result.ok || !validMemory(result.data, id)) {
        // A timeout may have happened after commit. Don't resubmit automatically.
        setSnapshot(null);
        setProblem(!result.ok && result.status === 409 ? "conflict" : "write");
        return false;
      }
      setReceipt(action === "append" ? {
        version: result.data.version, lines: feedbackChanges(state, result.data),
      } : null);
      setSnapshot(result.data);
      const clearLocal = action === "disable" || (action === "enable" && votes.length > 0);
      setProblem(clearLocal && readMemory(id) && !writeMemory(id, null) ? "cleanup" : null);
      return true;
    } catch {
      if (generation === sequence.current) {
        setSnapshot(null);
        setProblem("write");
      }
      return false;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return { state, problem, saving, reload, change,
    dismissReceipt: () => setReceipt(null),
    changes: state?.enabled && receipt?.version === state.version ? receipt.lines : [],
    legacy: id && state?.version === null ? readMemory(id) : null };
}

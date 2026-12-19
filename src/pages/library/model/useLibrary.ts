import { useEffect, useRef, useState } from "react";
import { writeQueue } from "../../../shared/lib/writeQueue";
import { type Conversation, create, load, rename } from "./storage";

type State = "idle" | "pending" | "failed" | "saved";

export function useLibrary() {
  const [rows, setRows] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState<State>("pending");
  const [creating, setCreating] = useState<State>("saved");
  const [draft, setDraft] = useState("");
  const [errors, setErrors] = useState(new Set<string>());
  const busy = useRef(false);

  useEffect(() => {
    if (loading !== "pending") return;
    let active = true;
    load().then(
      (result) => {
        if (!active) return;
        setRows(result);
        setLoading("saved");
      },
      () => {
        console.error("Library read failed");
        if (active) setLoading("failed");
      },
    );
    return () => {
      active = false;
    };
  }, [loading]);

  async function add() {
    if (busy.current || !draft.trim()) return;
    busy.current = true;
    setCreating("pending");
    try {
      const row = await create(draft);
      setRows((current) => [...current, row]);
      setDraft("");
      setCreating("saved");
    } catch {
      console.error("Conversation creation failed");
      setCreating("failed");
    } finally {
      busy.current = false;
    }
  }

  function markError(id: string, failed: boolean) {
    setErrors((previous) => {
      const next = new Set(previous);
      if (failed) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return {
    rows,
    loading,
    creating,
    draft,
    setDraft,
    add,
    markError,
    failed: errors.size > 0 || creating === "failed",
    reload: () => setLoading("pending"),
    open: () => setCreating("idle"),
    cancel: () => {
      setDraft("");
      setCreating("saved");
    },
  };
}

export function useTitle(row: Conversation, markError: (id: string, failed: boolean) => void) {
  const [title, setTitle] = useState(row.title);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<State>("saved");
  const [queue] = useState(() =>
    writeQueue<string>(
      (value) => rename(row.id, value),
      (state) => {
        setStatus(state);
        if (state === "failed") console.error("Conversation rename failed");
        if (state !== "pending") markError(row.id, state === "failed");
      },
    ),
  );

  function change(value: string) {
    setTitle(value);
    if (value.trim()) queue.submit(value);
  }

  return { title, editing, setEditing, status, change, retry: queue.retry };
}

import { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import { type Chat, feed, pause } from "../../../entities/library";

export function useFeed(id: string) {
  const [rows, setRows] = useState<Chat[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (failed) return;
    const subscription = liveQuery(() => feed(id)).subscribe({
      next: setRows,
      error: () => {
        console.error("Feed read failed");
        setFailed(true);
      },
    });
    return () => subscription.unsubscribe();
  }, [id, failed]);
  const [pauseFailed, setPauseFailed] = useState(false);
  async function toggle(chat: Chat) {
    setPauseFailed(false);
    try {
      await pause(chat, (chat.pausedUntil ?? 0) <= Date.now());
    } catch {
      console.error("Pause failed");
      setPauseFailed(true);
    }
  }
  return { rows, toggle, pauseFailed, failed, retry: () => setFailed(false) };
}

import { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import { type Chat, feed } from "../../../entities/library";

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
  return { rows, failed, retry: () => setFailed(false) };
}

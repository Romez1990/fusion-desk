import { liveQuery } from "dexie";
import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { type Chat, type Conversation, find, load, pause, save } from "../../../entities/library";
import type { Source } from "../../../shared/lib/chat";
import { key } from "../../../shared/lib/chat";

type State = { tab: number; source: Source; choices: Conversation[]; chat?: Chat };

async function inspect(): Promise<State> {
  const [active] = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = active?.id;
  if (tab === undefined) throw new Error("Missing tab");
  const source: Source | null = await browser.tabs.sendMessage(tab, { kind: "inspect" });
  if (!source) throw new Error("Unconfirmed source");
  return { tab, source, choices: await load(), chat: await find(source) };
}
export function useConnection() {
  const [state, setState] = useState<State>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState(false);
  const [conversation, select] = useState("");
  const [title, rename] = useState("");
  const source = state?.source;
  useEffect(() => {
    if (!source) return;
    const subscription = liveQuery(() => find(source)).subscribe({
      next: (chat) => setState((old) => (old && old.source === source ? { ...old, chat } : old)),
      error: () => setError(true),
    });
    return () => subscription.unsubscribe();
  }, [source]);
  async function control(paused: boolean) {
    if (!state?.chat || busy) return;
    setBusy(true);
    setError(false);
    try {
      const current = await inspect();
      if (current.tab !== state.tab || key(current.source) !== key(state.source))
        throw new Error("Source changed");
      await pause(state.source, paused);
      await browser.tabs.sendMessage(state.tab, {
        kind: "refresh",
        expected: paused ? undefined : state.source,
      });
    } catch {
      console.error("Synchronization command failed");
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    inspect()
      .then(setState, () => {
        // Unsupported tabs have no content script.
        setError(true);
      })
      .finally(() => setBusy(false));
  }, []);
  async function connect() {
    if (!state || busy) return;
    setBusy(true);
    setError(false);
    try {
      const rows = await browser.tabs.sendMessage(state.tab, {
        kind: "inspect",
        expected: state.source,
        manual: true,
      });
      if (!rows) throw new Error("Chat unavailable");
      const chat = await save(state.source, rows, { conversation, title });
      setState({ ...state, chat });
    } catch {
      console.error("Chat connection failed");
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return {
    state,
    busy,
    error,
    editing,
    edit: () => setEditing(true),
    conversation,
    select,
    title,
    rename,
    connect,
    control,
  };
}

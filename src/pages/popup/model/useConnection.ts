import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { type Chat, type Conversation, find, load, save } from "../../../entities/library";
import type { Source } from "../../../shared/lib/chat";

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
  };
}

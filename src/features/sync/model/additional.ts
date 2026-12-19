import { identifier, type Message, message, messages, record } from "../../../shared/lib/chat";

export async function geminiAccount(page: Document) {
  const identities = new Set<string>();
  for (const link of page.querySelectorAll(
    'a[href*="accounts.google.com/SignOutOptions"], a[href*="accounts.google.com/AccountChooser"]',
  )) {
    const email = link.getAttribute("aria-label")?.match(/[^\s()<>]+@[^\s()<>]+/u)?.[0];
    if (email) identities.add(email.toLowerCase());
  }
  const [email] = identities;
  if (!email || identities.size !== 1) throw new Error("Unconfirmed Gemini account");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function geminiRows(page: Document, chat: string) {
  const selected = page.querySelector(
    'a.selected[href*="/app/"], a[aria-current="page"][href*="/app/"], a.conversation.selected',
  );
  if (
    !selected ||
    selected.getAttribute("href")?.split(/[?#]/)[0]?.replace(/\/$/, "").split("/").pop() !== chat
  )
    throw new Error("Unconfirmed Gemini chat");
  const rows: Message[] = [];
  for (const turn of page.querySelectorAll(".conversation-container")) {
    const id = identifier(turn.id || turn.getAttribute("data-turn-id"));
    const prompt = turn.querySelector<HTMLElement>("user-query .query-text");
    if (!prompt?.textContent.trim()) throw new Error("Incomplete Gemini prompt");
    rows.push(message(`user-${id}`, "user", prompt.textContent));
    const answer = turn.querySelector<HTMLElement>("model-response message-content");
    if (answer?.textContent.trim()) {
      const row = message(answer.id || `assistant-${id}`, "assistant", answer.textContent);
      row.parent = `user-${id}`;
      if (answer.getAttribute("aria-busy") === "true") row.status = "generating";
      rows.push(row);
    }
  }
  return messages(rows);
}

export function branch(data: Record<string, unknown>, chat: string) {
  if ((data.conversation_id ?? data.id) !== chat) throw new Error("Unexpected conversation");
  const mapping = record(data.mapping);
  const seen = new Set<string>();
  const rows: Message[] = [];
  let cursor = data.current_node;
  while (cursor !== null) {
    const id = identifier(cursor);
    if (seen.has(id)) throw new Error("Circular branch");
    seen.add(id);
    const node = record(mapping[id]);
    cursor = node.parent;
    if (!node.message) continue;
    const entry = record(node.message);
    const role = record(entry.author).role;
    if (role !== "user" && role !== "assistant") continue;
    if (entry.metadata && record(entry.metadata).is_visually_hidden_from_conversation === true)
      continue;
    const parts = record(entry.content).parts;
    if (!Array.isArray(parts)) continue;
    const text = parts.filter((part) => typeof part === "string").join("\n");
    if (!text.trim()) continue;
    const row = message(entry.id, role, text);
    if (typeof entry.create_time === "number") row.exact = entry.create_time * 1000;
    if (role === "assistant") {
      if (entry.status === "in_progress") row.status = "generating";
      if (entry.status === "finished_successfully") row.status = "complete";
      if (entry.status === "finished_partial_completion") row.status = "interrupted";
      if (entry.status === "failed") row.status = "error";
    }
    rows.push(row);
  }
  rows.reverse();
  rows.forEach((row, index) => {
    const parent = rows[index - 1];
    if (parent) row.parent = parent.id;
  });
  return messages(rows);
}

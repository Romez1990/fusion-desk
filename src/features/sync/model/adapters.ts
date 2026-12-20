import {
  identifier,
  key,
  type Message,
  message,
  messages,
  record,
  type Source,
} from "../../../shared/lib/chat";
import { branch, geminiAccount, geminiRows } from "./additional";

// Bound stalled reads so a later observation can retry.
const requestTimeout = 15_000;

export function route(href: string, cookies: string) {
  const url = new URL(href);
  const gemini = url.origin === "https://gemini.google.com";
  if (gemini || url.origin === "https://chatgpt.com") {
    const chat = (
      gemini ? /^\/(?:u\/\d+\/)?app\/([\w-]+)\/?$/ : /^\/(?:g\/[\w-]+\/)?c\/([\w-]+)\/?$/
    ).exec(url.pathname)?.[1];
    if (!chat) return;
    return {
      chat,
      claude: false,
      identity: url.pathname,
      service: gemini ? ("Gemini" as const) : ("ChatGPT" as const),
    };
  }
  const cookie = (name: string) =>
    cookies
      .split(/;\s*/)
      .find((pair) => pair.startsWith(`${name}=`))
      ?.slice(name.length + 1);
  const claude = url.origin === "https://claude.ai";
  if (!claude && url.origin !== "https://grok.com") return;
  const chat = (claude ? /^\/chat\/([\w-]+)\/?$/ : /^\/c\/([\w-]+)\/?$/).exec(url.pathname)?.[1];
  const identity = cookie(claude ? "lastActiveOrg" : "x-userid");
  if (!chat || !identity) return;
  return { chat, claude, identity: identifier(identity) };
}

export async function identify(): Promise<Source> {
  const current = route(location.href, document.cookie);
  if (!current || document.hidden) throw new Error("Unavailable chat");
  const { chat, identity, claude } = current;
  if (current.service) {
    const account =
      current.service === "Gemini"
        ? await geminiAccount(document)
        : identifier(record((await request("/api/auth/session")).user).id);
    if (document.hidden || location.pathname !== identity) throw new Error("Navigation");
    return { service: current.service, chat, account, org: "" };
  }
  if (!claude) return { service: "Grok", account: identity, chat, org: "" };
  const profile = await request("/api/account");
  const account = identifier(profile.uuid);
  const latest = route(location.href, document.cookie);
  if (document.hidden || latest?.chat !== chat || latest.identity !== identity)
    throw new Error("Navigation");
  return { service: "Claude", account, org: identity, chat };
}

async function request(path: string, body?: unknown, token?: string) {
  const response = await fetch(
    token || path === "/api/auth/session" ? new URL(path, "https://chatgpt.com") : path,
    {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(requestTimeout),
      headers: token
        ? { Authorization: `Bearer ${token}` }
        : path.startsWith("/rest/")
          ? { "x-xai-request-id": crypto.randomUUID(), "Content-Type": "application/json" }
          : {},
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
    },
  );
  if (!response.ok) throw new Error("Chat read failed");
  return record(await response.json());
}

export async function readChat(
  source: Source,
  manual = false,
  current = () => true,
  known: string[] = [],
) {
  if (source.service === "Gemini") return geminiRows(document, source.chat);
  if (source.service === "ChatGPT") {
    const session = await request("/api/auth/session");
    if (
      record(session.user).id !== source.account ||
      typeof session.accessToken !== "string" ||
      !current() ||
      location.origin !== "https://chatgpt.com"
    )
      throw new Error("Source changed");
    return branch(
      await request(
        `/backend-api/conversation/${identifier(source.chat)}`,
        undefined,
        session.accessToken,
      ),
      source.chat,
    );
  }
  if (source.service === "Claude") {
    const data = await request(
      `/api/organizations/${source.org}/chat_conversations/${source.chat}?tree=False&rendering_mode=messages`,
    );
    if (data.uuid !== source.chat || !Array.isArray(data.chat_messages))
      throw new Error("Invalid Claude chat");
    const rows = data.chat_messages.map((value) => {
      const row = record(value);
      const text = Array.isArray(row.content)
        ? row.content
            .map(record)
            .filter((block) => block.type === "text" && typeof block.text === "string")
            .map((block) => block.text)
            .join("\n")
        : "";
      const result = message(
        row.uuid,
        row.sender === "human" ? "user" : row.sender,
        text || row.text || "",
      );
      if (typeof row.created_at === "string" && Number.isFinite(Date.parse(row.created_at)))
        result.exact = Date.parse(row.created_at);
      if (
        row.parent_message_uuid &&
        row.parent_message_uuid !== "00000000-0000-4000-8000-000000000000" &&
        row.parent_message_uuid !== "00000000-0000-0000-0000-000000000000"
      )
        result.parent = identifier(row.parent_message_uuid);
      if (result.author === "assistant") {
        if (row.stop_reason === "end_turn" || row.stop_reason === "stop_sequence")
          result.status = "complete";
        else if (row.stop_reason === "cancelled" || row.stop_reason === "max_tokens")
          result.status = "interrupted";
        else if (row.stop_reason === "error") result.status = "error";
        else if (row.is_streaming === true) result.status = "generating";
      }
      return result;
    });
    // Resolve links before messages() filters out empty turns.
    const empty = new Map<string, string>();
    for (const row of rows) {
      if (row.author === "assistant" && !row.text.trim() && row.parent)
        empty.set(row.id, row.parent);
    }
    for (const row of rows) {
      if (!row.text.trim()) continue;
      const seen = new Set<string>();
      while (row.parent && empty.has(row.parent)) {
        if (seen.has(row.parent)) throw new Error("Circular Claude history");
        seen.add(row.parent);
        row.parent = empty.get(row.parent);
      }
    }
    return messages(rows);
  }
  const path = `/rest/app-chat/conversations/${source.chat}`;
  const tree = await request(`${path}/response-node?includeThreads=true`);
  const nodes = tree.responseNodes ?? tree.nodes;
  if (!nodes || typeof nodes !== "object") throw new Error("Missing response nodes");
  let responseIds = Object.entries(nodes).map(([id, node]) =>
    identifier(record(node).responseId ?? id),
  );
  if (!responseIds.length) throw new Error("Empty chat");
  // Keep automatic multi-request imports disabled until account switching is verified.
  const batchSize = 50;
  if (!manual && responseIds.length > batchSize) {
    const saved = new Set(known);
    const fresh = responseIds.filter((id) => !saved.has(id));
    if (fresh.length >= batchSize) throw new Error("Manual import required");
    const recent = new Set([...known.slice(fresh.length - batchSize), ...fresh]);
    responseIds = responseIds.filter((id) => recent.has(id));
  }
  const rows = new Map<string, Message>();
  for (let offset = 0; offset < responseIds.length; offset += batchSize) {
    if (!current() || (offset && key(await identify()) !== key(source)))
      throw new Error("Navigation");
    const batch = responseIds.slice(offset, offset + batchSize);
    const data = await request(`${path}/load-responses`, { responseIds: batch });
    if (!Array.isArray(data.responses)) throw new Error("Missing responses");
    const pending = new Set(batch);
    for (const value of data.responses) {
      const row = record(value);
      const id = identifier(row.responseId);
      if (
        !pending.delete(id) ||
        rows.has(id) ||
        (row.conversationId && row.conversationId !== source.chat)
      )
        throw new Error("Unexpected response");
      const item = message(
        id,
        row.sender === "human" ? "user" : row.sender === "grok" ? "assistant" : row.sender,
        row.message,
      );
      if (typeof row.createTime === "string" && Number.isFinite(Date.parse(row.createTime)))
        item.exact = Date.parse(row.createTime);
      if (row.parentResponseId) item.parent = identifier(row.parentResponseId);
      rows.set(id, item);
    }
    if (pending.size) throw new Error("Incomplete batch");
  }
  const ordered = messages(responseIds.map((id) => rows.get(id)));
  if (ordered.every((row) => row.exact !== undefined))
    ordered.sort((a, b) => (a.exact ?? 0) - (b.exact ?? 0));
  return ordered;
}

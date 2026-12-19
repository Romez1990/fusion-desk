import { identifier, message, messages, record, type Source } from "../../../shared/lib/chat";

// Bound stalled reads so a later observation can retry.
const requestTimeout = 15_000;

export function route(href: string, cookies: string) {
  const url = new URL(href);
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
  if (!claude) return { service: "Grok", account: identity, chat, org: "" };
  const profile = await request("/api/account");
  const account = identifier(profile.uuid);
  const latest = route(location.href, document.cookie);
  if (document.hidden || latest?.chat !== chat || latest.identity !== identity)
    throw new Error("Navigation");
  return { service: "Claude", account, org: identity, chat };
}

async function request(path: string, body?: unknown) {
  const response = await fetch(path, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(requestTimeout),
    headers: path.startsWith("/rest/")
      ? { "x-xai-request-id": crypto.randomUUID(), "Content-Type": "application/json" }
      : {},
    method: body ? "POST" : "GET",
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("Chat read failed");
  return record(await response.json());
}

export async function readChat(source: Source) {
  if (source.service === "Claude") {
    const data = await request(
      `/api/organizations/${source.org}/chat_conversations/${source.chat}?tree=False&rendering_mode=messages`,
    );
    if (data.uuid !== source.chat || !Array.isArray(data.chat_messages))
      throw new Error("Invalid Claude chat");
    return messages(
      data.chat_messages.map((value) => {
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
      }),
    );
  }
  const path = `/rest/app-chat/conversations/${source.chat}`;
  const tree = await request(`${path}/response-node?includeThreads=true`);
  const nodes = tree.responseNodes ?? tree.nodes;
  if (!nodes || typeof nodes !== "object") throw new Error("Missing response nodes");
  const responseIds = Object.entries(nodes).map(([id, node]) =>
    identifier(record(node).responseId ?? id),
  );
  if (!responseIds.length) throw new Error("Empty chat");
  const data = await request(`${path}/load-responses`, { responseIds });
  if (!Array.isArray(data.responses)) throw new Error("Missing responses");
  return messages(
    data.responses
      .map(record)
      .sort((a, b) => Date.parse(String(a.createTime)) - Date.parse(String(b.createTime)))
      .map((row) => {
        if (
          !responseIds.includes(identifier(row.responseId)) ||
          (row.conversationId && row.conversationId !== source.chat)
        )
          throw new Error("Unexpected response");
        return message(
          row.responseId,
          row.sender === "human"
            ? "user"
            : row.sender === "assistant" || row.sender === "grok"
              ? "assistant"
              : row.sender,
          row.message,
        );
      }),
  );
}

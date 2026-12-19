import type { Chat } from "../../../entities/library";

export function timeline(chats: Chat[]) {
  return chats
    .flatMap((chat) =>
      chat.rows.map((message) => ({ chat, message, time: message.exact ?? message.estimated })),
    )
    .sort((a, b) => {
      const byTime = (a.time ?? Infinity) - (b.time ?? Infinity);
      if (byTime) return byTime;
      if (a.message.exact === undefined || b.message.exact === undefined)
        return Number(a.message.exact === undefined) - Number(b.message.exact === undefined);
      return a.message.id.localeCompare(b.message.id) || a.chat.id.localeCompare(b.chat.id);
    });
}

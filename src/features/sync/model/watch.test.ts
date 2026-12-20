import { expect, it, vi } from "vitest";
import { key, type Source } from "../../../shared/lib/chat";
import { watcher } from "./watch";

const a: Source = { service: "Claude", account: "a", chat: "chat", org: "team" };
const b: Source = { ...a, account: "b" };

function setup() {
  const connected = new Set([key(a)]);
  const saved = new Map<string, unknown>();
  const inspect = vi.fn(async (_tab: number): Promise<Source | null> => a);
  const read = vi.fn(async (tab: number) => `Marker ${tab}`);
  const failed = vi.fn(async (_source: Source) => {});
  const sync = watcher({
    failed,
    linked: async (chat) => chat === a.chat,
    find: async (source) => connected.has(key(source)),
    inspect,
    read,
    write: async (source, rows, current) => {
      if (current()) saved.set(key(source), rows);
    },
    now: () => 0,
  });
  return { failed, sync, saved, inspect, read, connected };
}

it("integration: never reads messages from an unlinked chat or account", async () => {
  const { sync, saved, inspect, read } = setup();
  await sync.watch(1, "other", true);
  expect(inspect).not.toHaveBeenCalled();
  inspect.mockResolvedValue(b);
  await sync.watch(1, a.chat, true);
  expect(read).not.toHaveBeenCalled();
  expect(saved.size).toBe(0);
});

it("integration: isolates two accounts even when their chat IDs match", async () => {
  const { sync, saved, inspect, connected, read } = setup();
  connected.add(key(b));
  read.mockResolvedValueOnce("Marker A").mockResolvedValueOnce("Marker B");
  await sync.watch(1, a.chat, true);
  sync.release(1);
  inspect.mockResolvedValue(b);
  await sync.watch(1, b.chat, true);
  expect(saved.get(key(a))).toBe("Marker A");
  expect(saved.get(key(b))).toBe("Marker B");
});

it("integration: ignores a closed tab's late result when the other tab takes over", async () => {
  const { sync, read, saved } = setup();
  const pending = Promise.withResolvers<string>();
  const started = Promise.withResolvers<void>();
  read.mockImplementationOnce(() => {
    started.resolve();
    return pending.promise;
  });
  const first = sync.watch(1, a.chat, true);
  await started.promise;
  await sync.watch(2, a.chat, true);
  expect(read).toHaveBeenCalledTimes(1);
  sync.release(1);
  await sync.watch(2, a.chat, true);
  pending.resolve("Late");
  await first;
  expect(saved.get(key(a))).toBe("Marker 2");
});

it("integration: cancels pending identification when a tab navigates away and back", async () => {
  const { sync, inspect, saved, read } = setup();
  const pending = Promise.withResolvers<Source>();
  const started = Promise.withResolvers<void>();
  inspect.mockImplementationOnce(() => {
    started.resolve();
    return pending.promise;
  });
  const first = sync.watch(1, a.chat, true);
  await started.promise;
  sync.release(1);
  await sync.watch(1, a.chat, true);
  pending.resolve(a);
  await first;
  expect(read).toHaveBeenCalledTimes(1);
  expect(saved.get(key(a))).toBe("Marker 1");
});

it("integration: reports a failed read only for the confirmed source", async () => {
  const { sync, read, failed } = setup();
  read.mockRejectedValueOnce(new Error("Failed"));
  await expect(sync.watch(1, a.chat, true)).rejects.toThrow("Failed");
  expect(failed).toHaveBeenCalledWith(a);
  await sync.watch(1, a.chat, true);
  expect(failed).toHaveBeenCalledTimes(1);
});

it("integration: discards pre-restore reads and checks the account again after replacement", async () => {
  const { sync, read, inspect, saved, failed } = setup();
  const pending = Promise.withResolvers<string>();
  const started = Promise.withResolvers<void>();
  read.mockImplementationOnce(() => {
    started.resolve();
    return pending.promise;
  });
  const first = sync.watch(1, a.chat, true);
  await started.promise;
  await sync.suspend(async () => {
    expect(await sync.watch(2, a.chat, true)).toBe(false);
  });
  pending.resolve("Late");
  await first;
  expect(saved.size).toBe(0);
  expect(failed).not.toHaveBeenCalled();
  expect(await sync.watch(1, a.chat, false)).toBe(false);
  inspect.mockResolvedValueOnce(b);
  await sync.watch(1, a.chat, true);
  expect(saved.size).toBe(0);
  await sync.watch(2, a.chat, true);
  expect(saved.get(key(a))).toBe("Marker 2");
});

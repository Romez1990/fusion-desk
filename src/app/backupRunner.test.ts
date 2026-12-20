import { expect, it, vi } from "vitest";
import { type BackupState, type Snapshot, sunday } from "../entities/library";
import { backupRunner } from "./backupRunner";
import { problems } from "./problems";

const hour = 3600000;
const due = new Date(2026, 11, 20, 4).getTime();
const manual = { action: "start", epoch: "session" } as const;
function setup() {
  let now = due + hour;
  const state: BackupState = {
    epoch: "session",
    libraryId: "library",
    schedule: { next: due, failures: 0 },
  };
  const api: Parameters<typeof backupRunner>[0] = {
    now: () => now,
    load: async () => structuredClone(state),
    save: async (next) => {
      delete state.active;
      Object.assign(state, structuredClone(next));
    },
    file: async () => "blob:test",
    download: vi.fn(async () => 9),
    inspect: async () => ({ result: "pending" }),
    close: vi.fn(async () => {}),
    alarm: vi.fn(async () => {}),
    notify: vi.fn(async () => {}),
    read: vi.fn(),
    replace: vi.fn(),
  };
  return {
    state,
    api,
    run: backupRunner(api),
    at: (time: number) => {
      now = time;
    },
  };
}
it("unit: uses the next local Sunday at four including the exact boundary", () => {
  expect(sunday(due - 1)).toBe(due);
  expect(sunday(due)).toBe(new Date(2026, 11, 27, 4).getTime());
  expect(sunday(due + 6 * 24 * hour)).toBe(new Date(2026, 11, 27, 4).getTime());
});
it("integration: coalesces missed weeks and two alarms into one download, then recovers after restart", async () => {
  const { state, api, at, run } = setup();
  const late = due + 22 * 24 * hour;
  at(late);
  await Promise.all([run(), run()]);
  expect(await run(manual)).toBe(false);
  expect(api.download).toHaveBeenCalledTimes(1);
  expect(state.schedule.last).toBeUndefined();
  expect(state.active).toMatchObject({ kind: "automatic", id: 9, url: "blob:test" });
  const restarted = backupRunner(api);
  await restarted();
  expect(state.active).toBeDefined();
  api.inspect = async () => ({ result: "complete", time: late + 3000 });
  await restarted();
  expect(state.schedule).toEqual({ last: late + 3000, next: sunday(late), failures: 0 });
  expect(state.active).toBeUndefined();
  expect(api.notify).not.toHaveBeenCalled();
  expect(api.download).toHaveBeenCalledTimes(1);
});
it("integration: counts three failures from completion and shows one retry issue even without notifications", async () => {
  const { state, api, at, run } = setup();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    api.notify = vi.fn(async () => {
      throw new Error("Disabled");
    });
    api.inspect = async () => ({ result: "space" });
    let now = api.now();
    for (let n = 1; n <= 3; n++) {
      await run();
      now += 1000;
      at(now);
      await run();
      const when = n === 3 ? sunday(now) : now + 12 * hour;
      expect(state.schedule.next).toBe(when);
      expect(state.schedule.error).toEqual({ attempt: n, reason: "space", time: now });
      expect(api.alarm).toHaveBeenLastCalledWith(when);
      const issues = problems([], [], now, [], state).filter((i) => i.backup);
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({
        time: now,
        error: true,
        backup: { busy: false, epoch: "session" },
      });
      expect(issues[0].text).toContain(`№ ${n}`);
      expect(issues[0].text).toContain("места");
      at(when - 1);
      await run();
      expect(api.download).toHaveBeenCalledTimes(n);
      now = when;
      at(now);
    }
    expect(api.notify).toHaveBeenCalledTimes(3);
  } finally {
    log.mockRestore();
  }
});
it("integration: keeps automatic retries after a manual interruption and clears them on success", async () => {
  const { api, state, run } = setup();
  api.inspect = async () => ({ result: "canceled" });
  await run();
  await run();
  const { next } = state.schedule;
  expect(next).toBe(api.now() + 12 * hour);
  api.inspect = async () => ({ result: "interrupted" });
  await run(manual);
  await run();
  expect(state.schedule).toEqual({
    next,
    failures: 1,
    error: { time: api.now(), reason: "interrupted" },
  });
  api.inspect = async () => ({ result: "complete" });
  await run(manual);
  await run();
  expect(state.schedule).toEqual({ next: sunday(api.now()), failures: 0, last: api.now() });
  expect(problems([], [], api.now(), [], state).some((i) => i.backup)).toBe(false);
  expect(api.notify).toHaveBeenCalledTimes(2);
});
it("integration: disables scheduled retries and still accepts unique manual downloads", async () => {
  const { api, state, run } = setup();
  api.inspect = async () => ({ result: "interrupted" });
  await run();
  await run();
  await run({ ...manual, action: "configure", enabled: false });
  expect(state.schedule.next).toBeUndefined();
  expect(state.schedule.failures).toBe(0);
  expect(api.alarm).toHaveBeenLastCalledWith(undefined);
  api.inspect = async () => ({ result: "complete" });
  await Promise.all([run(manual), run(manual)]);
  await run();
  expect(state.schedule.next).toBeUndefined();
  const names = vi.mocked(api.download).mock.calls.map(([name]) => name);
  expect(names).toHaveLength(2);
  expect(new Set(names).size).toBe(2);
  for (const name of names) expect(name).toMatch(/^Fusion Desk backups\/[^/:]+\.json$/);
  await run({ ...manual, action: "configure", enabled: true });
  expect(state.schedule.next).toBe(sunday(api.now()));
});
it("integration: blocks replacement during a download and rejects stale commands", async () => {
  const { run, api } = setup();
  expect(await run({ ...manual, epoch: "old" })).toBe(false);
  expect(api.download).not.toHaveBeenCalled();
  await run(manual);
  const restore = { ...manual, action: "restore", url: "blob:file" } as const;
  expect(await run(restore)).toBe(false);
  expect(api.read).not.toHaveBeenCalled();
  api.inspect = async () => ({ result: "complete" });
  await run();
  const file: Snapshot = {
    libraryId: "new",
    version: 1,
    kind: "manual",
    created: due,
    schedule: { failures: 0 },
    conversations: [],
    chats: [],
    archives: [],
    failedTitles: [],
    memory: { blocks: [], orders: {}, templates: [], revision: 0 },
  };
  vi.mocked(api.read).mockResolvedValue(file);
  vi.mocked(api.replace).mockResolvedValue({
    epoch: "new",
    libraryId: "new",
    schedule: file.schedule,
  });
  expect(await run(restore)).toBe(true);
  expect(api.replace).toHaveBeenCalledWith(file, api.now());
  expect(api.alarm).toHaveBeenLastCalledWith(undefined);
});

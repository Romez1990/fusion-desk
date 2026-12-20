import {
  type BackupKind,
  type BackupState,
  configure,
  type Download,
  type Failure,
  failureText,
  finished,
  type Snapshot,
  sunday,
} from "../entities/library";
import type { BackupCommand } from "../shared/lib/backup";

type Request = BackupCommand & { epoch: string };
type Result = "complete" | "pending" | Failure["reason"];
type Dependencies = {
  now: () => number;
  load: () => Promise<BackupState>;
  save: (state: BackupState) => Promise<void>;
  file: (kind: BackupKind) => Promise<string>;
  download: (name: string, url: string) => Promise<number>;
  inspect: (active: Download) => Promise<{ result: Result; time?: number }>;
  close: () => Promise<void>;
  alarm: (time?: number) => Promise<void>;
  notify: (message: string) => Promise<void>;
  read: (url: string) => Promise<Snapshot>;
  replace: (file: Snapshot, now: number) => Promise<BackupState>;
};
// Recover when Chrome loses a completion event or the worker stops between writes.
const recoveryDelay = 60_000;

export function backupRunner(api: Dependencies) {
  let queue = Promise.resolve();
  let requested = false;
  function run(request?: Request) {
    if (request && requested) return Promise.resolve(false);
    if (request) requested = true;
    const task = queue.then(() => process(request));
    queue = task.then(
      () => {},
      () => {},
    );
    return task.finally(() => {
      if (request) requested = false;
    });
  }
  async function process(request?: Request) {
    const state = await api.load();
    if (request && state.epoch !== request.epoch) return false;
    if (request?.action === "configure") {
      state.schedule = configure(state.schedule, request.enabled, api.now());
      await api.save(state);
    } else if (request?.action === "restore") {
      if (state.active) return false;
      const file = await api.read(request.url);
      const restored = await api.replace(file, api.now());
      await api.alarm(restored.schedule.next);
      return true;
    } else if (request?.action === "start") {
      if (state.active) return false;
      await start(state, "manual");
    } else if (state.active) {
      const { result, time } = await api.inspect(state.active);
      if (result !== "pending") await finish(state, result, time);
    } else {
      const { next, failures } = state.schedule;
      const now = api.now();
      if (next !== undefined && next <= now) await start(state, "automatic");
      else if (next !== undefined && !failures && next !== sunday(now)) {
        // The local time zone may have changed since the alarm was registered.
        state.schedule.next = sunday(now);
        await api.save(state);
      }
    }
    await api.alarm(state.active ? api.now() + recoveryDelay : state.schedule.next);
    return true;
  }
  async function start(state: BackupState, kind: BackupKind) {
    const date = new Date(api.now()).toISOString().replaceAll(":", "-");
    const name = `Fusion Desk backups/${date}-${crypto.randomUUID()}.json`;
    const active: Download = { kind, name };
    state.active = active;
    await api.alarm(api.now() + recoveryDelay);
    await api.save(state);
    try {
      active.url = await api.file(kind);
      // A restart before Chrome returns the ID can still recover by the unique blob URL.
      await api.save(state);
      active.id = await api.download(name, active.url);
    } catch (error) {
      console.error("Backup preparation or download failed");
      const quota = error instanceof Error && error.name === "QuotaExceededError";
      await finish(state, quota ? "space" : active.url ? "download" : "snapshot");
      return;
    }
    await api.save(state);
  }
  async function finish(state: BackupState, result: Exclude<Result, "pending">, time = api.now()) {
    const active = state.active;
    if (!active) return;
    const reason = result === "complete" ? undefined : result;
    state.schedule = finished(state.schedule, active.kind, time, reason);
    delete state.active;
    await api.save(state);
    await api.close().catch(() => console.error("Backup document cleanup failed"));
    if (reason)
      await api
        .notify(failureText(state.schedule))
        .catch(() => console.error("Backup notification failed"));
  }
  return run;
}

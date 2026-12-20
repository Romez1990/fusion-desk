import { key, type Source } from "../../../shared/lib/chat";
import { writers } from "./session";

type Dependencies = {
  failed?: (source: Source) => Promise<void>;
  linked: (chat: string) => Promise<boolean>;
  find: (source: Source) => Promise<boolean>;
  inspect: (tab: number) => Promise<Source | null>;
  read: (tab: number, source: Source) => Promise<unknown>;
  write: (source: Source, rows: unknown, current: () => boolean) => Promise<unknown>;
  now: () => number;
};

// Allow two missed heartbeats before another visible tab takes over.
const leaseTimeout = 9000;

export function watcher(api: Dependencies) {
  let leases = writers(leaseTimeout);
  let suspended = false;
  const pending = new Map<number, symbol>();
  async function suspend<T>(task: () => Promise<T>) {
    suspended = true;
    pending.clear();
    leases = writers(leaseTimeout);
    try {
      return await task();
    } finally {
      suspended = false;
    }
  }
  function release(tab: number) {
    pending.delete(tab);
    leases.release(tab);
  }
  async function watch(tab: number, chat: string, changed: boolean) {
    if (suspended) return false;
    const session = leases;
    if (!changed) return leases.renew(tab, api.now());
    // A tab can return to the same source while a prior request is still in flight.
    const token = Symbol();
    pending.set(tab, token);
    const active = () => pending.get(tab) === token;
    try {
      if (!(await api.linked(chat)) || !active()) return true;
      const source = await api.inspect(tab);
      if (!source || source.chat !== chat || !(await api.find(source))) {
        if (active()) release(tab);
        return false;
      }
      const id = key(source);
      if (!active() || !leases.claim(tab, id, api.now())) return false;
      const current = () => active() && leases.owns(tab, id);
      let written = false;
      try {
        const rows = await api.read(tab, source);
        if (!rows || !current()) return false;
        await api.write(source, rows, current);
        written = true;
      } finally {
        if (!written && leases === session) await api.failed?.(source);
      }
      return true;
    } finally {
      if (active()) pending.delete(tab);
    }
  }
  return { watch, release, suspend };
}

import { key, type Source } from "../../../shared/lib/chat";

export async function confirmed<T>(
  source: Source,
  read: () => Promise<T>,
  identify: () => Promise<Source>,
) {
  if (key(await identify()) !== key(source)) throw new Error("Source changed");
  const result = await read();
  if (key(await identify()) !== key(source)) throw new Error("Source changed");
  return result;
}

// A tab renews its claim on each visible heartbeat. See docs/sync.md.
export function writers(timeout: number) {
  const owners = new Map<string, { tab: number; time: number }>();
  function release(tab: number) {
    for (const [id, owner] of owners) if (owner.tab === tab) owners.delete(id);
  }
  function claim(tab: number, id: string, now: number) {
    const owner = owners.get(id);
    if (owner && owner.tab !== tab && now - owner.time < timeout) return false;
    release(tab);
    owners.set(id, { tab, time: now });
    return true;
  }
  function renew(tab: number, now: number) {
    for (const owner of owners.values()) {
      if (owner.tab === tab) {
        owner.time = now;
        return true;
      }
    }
    return false;
  }
  return { claim, release, renew, owns: (tab: number, id: string) => owners.get(id)?.tab === tab };
}

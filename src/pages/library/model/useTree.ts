import { useState } from "react";
import {
  arrange,
  type Folder,
  folderChange,
  type Memory,
  path,
  place,
} from "../../../entities/library";
import type { Controls } from "./useMemory";

export function useTree(api: Controls | undefined, scope: string) {
  const [selected, select] = useState("");
  const [branch, expand] = useState(true);
  const [closed, collapse] = useState<string[]>([]);
  const [drag, dragging] = useState<{ folder?: Folder; item?: string }>();
  const [over, highlight] = useState<string>();
  const data: Partial<Memory> = api?.data ?? {};
  const folders = (data.folders ?? [])
    .filter((f) => f.scope === scope)
    .sort((a, b) => a.title.localeCompare(b.title, "ru"));
  const current = folders.some((f) => f.id === selected) ? selected : "";
  const root = { id: "", title: "Корень", scope, parent: "" };
  const list = [root, ...folders]
    .map((f) => ({ ...f, route: path(data, scope, f.id) }))
    .sort((a, b) => {
      for (const [i, x] of a.route.entries()) {
        const y = b.route[i];
        if (!y) return 1;
        if (x !== y) return folders.indexOf(x) - folders.indexOf(y);
      }
      return a.route.length - b.route.length;
    });
  function parent(id: string) {
    return place(data, scope, id).parent;
  }
  function open(id: string, include = false) {
    select(id);
    expand(include);
    collapse((c) => c.filter((k) => !path(data, scope, id).some((x) => x.id === k)));
  }
  function filter<T extends { id: string }>(items: T[]) {
    return items
      .filter(
        (x) =>
          parent(x.id) === current ||
          (branch && (!current || path(data, scope, parent(x.id)).some((f) => f.id === current))),
      )
      .sort((a, b) => place(data, scope, a.id).rank - place(data, scope, b.id).rank);
  }
  function move(id: string, destination: string) {
    return api?.save((m) => arrange(m, scope, id, destination));
  }
  function stop() {
    dragging(undefined);
    highlight(undefined);
  }
  function reorder(ids: string[], id: string, target: string) {
    if (id === target || parent(id) !== parent(target)) return;
    const order = ids.filter((k) => parent(k) === parent(id));
    const at = order.indexOf(target);
    if (at < 0 || !order.includes(id)) return;
    order.splice(order.indexOf(id), 1);
    order.splice(at, 0, id);
    return api?.save((m) => arrange(m, scope, id, parent(id), order));
  }
  return {
    scope,
    list,
    current,
    branch,
    closed,
    parent,
    filter,
    open,
    move,
    reorder,
    drag,
    over,
    highlight,
    stop,
    dragging,
    toggle: (id: string) =>
      collapse((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])),
    drop: (id: string) => {
      stop();
      if (drag?.item) return move(drag.item, id);
      const f = drag?.folder;
      if (f) return api?.save((m) => folderChange(m, { ...f, parent: id }));
    },
    add: (m: Memory, id: string) => arrange(m, scope, id, current),
  };
}
export type Tree = ReturnType<typeof useTree>;

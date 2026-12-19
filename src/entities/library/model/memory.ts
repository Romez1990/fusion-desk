export type Used = { key: string; hash: string };
export type Version = {
  number: number;
  date: number;
  text: string;
  used: Used[];
  dialog?: string;
  deleted?: boolean;
};
export type ActionName = "Контекст" | "Копирование" | "Обновление" | "Часть" | "Объединение";
export type Prompt = { id: string; action: ActionName; template?: string; local?: string };
export type Job = {
  step: string;
  base: number;
  dialog: string;
  used: Used[];
  parts: string[];
  answers: string[];
  limit: number;
  merge: boolean;
  note: string;
  words: string;
  instructions: Record<ActionName, string>;
};
export type Block = {
  id: string;
  owner: string;
  title: string;
  links: string[];
  versions: Version[];
  prompts: Prompt[];
  deleted?: boolean;
  job?: Job;
};
export type Memory = {
  revision: number;
  blocks: Block[];
  templates: { id: string; title: string; text: string }[];
  orders: Record<string, string[]>;
};
export class Changed extends Error {}
export function current(block: Block) {
  const version = block.versions.find((v) => !v.deleted);
  if (!version) throw new Changed();
  return version;
}
export function applyVersion(block: Block, base: number, text: string, date: number, job?: Job) {
  if (current(block).number !== base || (job && (job !== block.job || job.base !== base)))
    throw new Changed();
  block.versions.unshift({
    number: (block.versions[0]?.number ?? 0) + 1,
    text,
    date,
    used: job?.used ?? [],
    ...(job ? { dialog: job.dialog } : {}),
  });
  if (job) delete block.job;
}
export function toggleVersion(block: Block, number: number) {
  const item = block.versions.find((v) => v.number === number);
  if (!item || (!item.deleted && block.versions.filter((v) => !v.deleted).length === 1))
    throw new Changed();
  item.deleted = !item.deleted;
}
export function emptyBlock(owner: string, title: string): Block {
  return {
    id: crypto.randomUUID(),
    owner,
    title,
    links: [],
    versions: [{ number: 1, date: Date.now(), text: "", used: [] }],
    prompts: [],
  };
}

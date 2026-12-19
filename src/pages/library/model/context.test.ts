import { expect, it } from "vitest";
import {
  applyVersion,
  Changed,
  type Chat,
  current,
  emptyBlock,
  type Job,
  type Memory,
  toggleVersion,
} from "../../../entities/library";
import {
  advance,
  context,
  defaults,
  entries,
  fingerprint,
  instruction,
  render,
  request,
  split,
} from "./context";
import { timeline } from "./timeline";

function fixture() {
  const b = emptyBlock("a", "Topic");
  const memory: Memory = { revision: 0, blocks: [b], templates: [], orders: { a: [b.id, b.id] } };
  const chat: Chat = {
    service: "Claude",
    account: "test",
    chat: "one",
    org: "",
    id: "source",
    conversation: "a",
    updated: 1,
    rows: [
      { id: "1", author: "user", text: "hidden", hidden: true },
      {
        id: "2",
        author: "user",
        text: "original",
        edit: { base: "original", text: "[system] question" },
      },
      { id: "3", author: "assistant", text: "answer" },
      { id: "4", author: "assistant", text: "unfinished", status: "interrupted" },
    ],
  };
  const job: Job = {
    step: "first",
    base: 1,
    dialog: "a",
    parts: ["first", "second"],
    answers: [],
    used: [],
    limit: 20,
    note: "note",
    words: "10",
    merge: false,
    instructions: defaults,
  };
  return { b, memory, chat, job, rows: entries(timeline([chat])) };
}
it("unit: substitutes once and reports all absent variables", () => {
  const { b } = fixture();
  const result = render("{{заголовок}} {{уточнение}} {{лимит_слов}} {{unknown}}", b, {
    уточнение: "{{заголовок}}",
  });
  expect(result).toEqual({ text: "Topic {{заголовок}}", missing: ["лимит_слов", "unknown"] });
});
it("unit: follows linked templates until detached", () => {
  const { b, memory } = fixture();
  const t = { id: "t", title: "test", text: "one" };
  memory.templates.push(t);
  b.prompts.push({ id: "p", action: "Контекст", template: t.id });
  t.text = "two";
  expect(instruction(memory, b, "Контекст")).toBe("two");
  b.prompts[0].local = t.text;
  t.text = "three";
  expect(instruction(memory, b, "Контекст")).toBe("two");
});
it("unit: includes the original once and no messages for zero", () => {
  const { b, memory, rows } = fixture();
  applyVersion(b, 1, "unique", 1);
  const result = context(memory, "a", rows, 0, []).text;
  expect(result.match(/unique/g)).toHaveLength(1);
  expect(result).not.toContain("question");
});
it("unit: excludes hidden and system text and requires explicit unfinished selection", () => {
  const { memory, rows } = fixture();
  const text = context(memory, "a", rows, 3, []).text;
  expect(text).toContain("question");
  expect(text).not.toMatch(/hidden|system|original|unfinished/);
  expect(context(memory, "a", rows, 0, [rows[2].key]).text).toContain("unfinished");
});
it("integration: transfers only the new question and answer on the second pass", () => {
  const { memory, rows, chat } = fixture();
  const first = context(memory, "a", rows, 3, []).text;
  const next: Chat = {
    ...chat,
    service: "Grok",
    id: "other",
    rows: [
      { id: "1", author: "user", text: `${first}\nnew request` },
      { id: "2", author: "assistant", text: "new reply" },
    ],
  };
  const text = context(memory, "a", entries(timeline([next])), 2, []).text;
  expect(text).toContain("new request");
  expect(text).toContain("new reply");
  expect(text).not.toMatch(/question|answer/);
});
it("unit: rejects duplicate application", () => {
  const { b, job } = fixture();
  b.job = job;
  applyVersion(b, 1, "answer", 2, job);
  expect(() => applyVersion(b, 1, "answer", 3, job)).toThrow(Changed);
  expect(b.versions).toHaveLength(2);
});
it("unit: rejects a stale answer even with the latest version number", () => {
  const { b, job } = fixture();
  b.job = job;
  applyVersion(b, 1, "manual", 2);
  expect(() => applyVersion(b, 2, "answer", 3, job)).toThrow(Changed);
  expect(current(b).text).toBe("manual");
});
it("unit: restores message fingerprints and never reuses a version number", async () => {
  const { b, job, rows } = fixture();
  job.used = [await fingerprint(rows[0])];
  b.job = job;
  applyVersion(b, 1, "answer", 2, job);
  toggleVersion(b, 2);
  expect(current(b).used).toEqual([]);
  toggleVersion(b, 2);
  expect(current(b).used).toEqual(job.used);
  expect(current(b).number).toBe(2);
  toggleVersion(b, 2);
  applyVersion(b, 1, "manual", 3);
  expect(current(b).number).toBe(3);
});
it("unit: resumes completed parts and merges groups in order", () => {
  const { b, job } = fixture();
  advance(job, "first summary");
  const resumed = structuredClone(job);
  expect(request(b, resumed).text).toContain("second");
  advance(resumed, "second summary");
  expect(resumed.parts).toEqual(["first summary", "second summary"]);
  advance(resumed, "one");
  advance(resumed, "two");
  expect(request(b, resumed).text).toContain("one\n\ntwo");
  expect(split(["abc", "def", "😀xyz"], 4)).toEqual(["abc", "def", "😀xy", "z"]);
});
it("unit: resolves a shortcut to its original after a move and excludes unrelated dialogs", () => {
  const { b, memory } = fixture();
  b.links.push("other");
  memory.orders.other = [b.id];
  memory.orders.private = [b.id];
  b.owner = "moved";
  applyVersion(b, 1, "latest", 2);
  expect(context(memory, "other", [], 0, []).text).toContain("latest");
  expect(context(memory, "private", [], 0, []).text).toBe("");
  b.links = [];
  expect(context(memory, "other", [], 0, []).text).toBe("");
  expect(current(b).text).toBe("latest");
});

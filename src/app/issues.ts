import { browser } from "wxt/browser";
import {
  type BackupState,
  type Chat,
  type FailedTitle,
  observeBackup,
  observeChats,
  observeTitles,
  pause,
  rename,
} from "../entities/library";
import { requestBackup } from "../shared/lib/backup";
import { chatLinks } from "../shared/lib/chat";
import { type Issue, problems } from "./problems";

export function subscribeIssues(update: (issues: Issue[]) => void) {
  let revision = 0;
  let chats: Chat[] = [];
  let titles: FailedTitle[] = [];
  let backup: BackupState | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const times = new Map<string, number>();
  function refresh() {
    const ticket = ++revision;
    void browser.tabs
      .query({})
      .then((tabs) => {
        if (ticket !== revision) return;
        const now = Date.now();
        const issues = problems(tabs, chats, now, titles, backup);
        for (const id of times.keys())
          if (!issues.some((issue) => issue.id === id)) times.delete(id);
        for (const issue of issues)
          if (!issue.title && !issue.chat && !issue.dialog && !issue.backup) {
            issue.time = times.get(issue.id) ?? now;
            times.set(issue.id, issue.time);
          }
        update(issues);
        clearTimeout(timer);
        const until = Math.min(
          ...chats.map((chat) => chat.pausedUntil ?? 0).filter((time) => time > now),
        );
        if (Number.isFinite(until)) timer = setTimeout(refresh, until - now);
      })
      .catch(() => console.error("Tab inspection failed"));
  }
  const events = [
    browser.tabs.onCreated,
    browser.tabs.onRemoved,
    browser.tabs.onUpdated,
    browser.tabs.onAttached,
    browser.tabs.onReplaced,
  ];
  for (const event of events) event.addListener(refresh);
  const backups = observeBackup.subscribe({
    next(state) {
      backup = state;
      refresh();
    },
    error: () => console.error("Backup inspection failed"),
  });
  const writes = observeTitles.subscribe({
    next: (rows) => {
      titles = rows;
      refresh();
    },
    error: () => console.error("Title inspection failed"),
  });
  const subscription = observeChats.subscribe({
    next: (rows) => {
      chats = rows;
      refresh();
    },
    error: () => console.error("Issue inspection failed"),
  });
  return () => {
    revision++;
    clearTimeout(timer);
    writes.unsubscribe();
    backups.unsubscribe();
    subscription.unsubscribe();
    for (const event of events) event.removeListener(refresh);
  };
}
export async function focusTab(tab: Issue["tabs"][number]) {
  await browser.windows.update(tab.windowId, { focused: true });
  await browser.tabs.update(tab.id, { active: true });
}
export async function resolveIssue(issue: Issue) {
  if (issue.backup) {
    if ((await requestBackup(issue.backup.epoch, { action: "start" })) !== true)
      throw new Error("Backup unavailable");
    return;
  }
  if (issue.title) return rename(issue.title.id, issue.title.title, issue.title.time);
  if (issue.dialog)
    return browser.tabs.create({
      url: `${browser.runtime.getURL("/library.html")}#${encodeURIComponent(issue.dialog)}`,
    });
  if (issue.open) return browser.tabs.create({ url: issue.open, windowId: issue.windowId });
  const source = issue.chat;
  if (!source) return;
  const url = chatLinks[source.service] + encodeURIComponent(source.chat);
  const tab = issue.tabs.find((item) => new URL(item.url).pathname.endsWith(`/${source.chat}`));
  if (issue.resume) await pause(source, false);
  if (!tab) return browser.tabs.create({ url });
  await browser.tabs.sendMessage(tab.id, { kind: "refresh", expected: source });
  await focusTab(tab);
}

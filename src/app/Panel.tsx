import { Alert, Button, Stack } from "@mui/material";
import { useEffect, useState } from "react";
import { Busy } from "../shared/ui/Busy";
import { focusTab, resolveIssue, subscribeIssues } from "./issues";
import type { Issue } from "./problems";

export function Panel() {
  const [issues, set] = useState<Issue[]>([]);
  const [failed, fail] = useState(false);
  const [starting, start] = useState(false);
  useEffect(() => subscribeIssues(set), []);
  const [first, ...rest] = issues;
  if (!first) return null;
  const errors = issues.filter((issue) => issue.error).length;
  function run(action: Promise<unknown>) {
    fail(false);
    void action.catch(() => {
      console.error("Issue action failed");
      fail(true);
    });
  }
  function entry(issue: Issue) {
    return (
      <Alert
        key={issue.id}
        severity={issue.error ? "error" : "warning"}
        sx={{ overflowWrap: "anywhere" }}
      >
        {issue.error ? "Ошибка" : "Предупреждение"} · {new Date(issue.time).toLocaleString("ru")}
        <br />
        {issue.text}
        <Stack sx={{ alignItems: "start" }}>
          {issue.backup && (
            <Stack direction="row" sx={{ alignItems: "center" }}>
              <Button
                disabled={starting || issue.backup.busy}
                onClick={() => {
                  start(true);
                  run(resolveIssue(issue).finally(() => start(false)));
                }}
              >
                Повторить сейчас
              </Button>
              {(starting || issue.backup.busy) && <Busy />}
            </Stack>
          )}
          {issue.tabs.map((tab, index) => (
            <Button key={tab.id} onClick={() => run(focusTab(tab))}>
              {tab.service} · Вкладка {index + 1}
            </Button>
          ))}
          {(issue.title || issue.open || issue.chat || issue.dialog) && (
            <Button onClick={() => run(resolveIssue(issue))}>
              {issue.open
                ? "Открыть"
                : issue.dialog
                  ? "Разрешить конфликт"
                  : issue.resume
                    ? "Возобновить"
                    : "Повторить сейчас"}
            </Button>
          )}
        </Stack>
      </Alert>
    );
  }
  return (
    <Stack sx={{ maxWidth: "100vw" }}>
      {failed && (
        <Alert severity="error">
          Действие не выполнено. Проверьте вкладку и повторите попытку.
        </Alert>
      )}
      {entry(first)}
      {rest.length > 0 && (
        <details>
          <summary>
            Ошибки — {errors} · Предупреждения — {issues.length - errors}
          </summary>
          {rest.map(entry)}
        </details>
      )}
    </Stack>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  type BackupState,
  InvalidBackup,
  observeBackup,
  parseBackup,
  type Snapshot,
  UnsupportedBackup,
} from "../../../entities/library";
import { type BackupCommand, requestBackup } from "../../../shared/lib/backup";

export function useBackups() {
  const [state, set] = useState<BackupState>();
  const [preview, show] = useState<Snapshot>();
  const [failed, fail] = useState(false);
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    if (failed) return;
    const subscription = observeBackup.subscribe({
      next: set,
      error() {
        console.error("Backup settings unavailable");
        fail(true);
      },
    });
    return () => subscription.unsubscribe();
  }, [failed]);
  async function run(task: () => Promise<void>, failure: string) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    report("");
    try {
      await task();
    } catch (error) {
      if (error instanceof UnsupportedBackup)
        report("Версия бэкапа не поддерживается. Выберите другой файл.");
      else if (error instanceof InvalidBackup)
        report("Файл повреждён или содержит несвязанные данные. Выберите другой бэкап.");
      else {
        console.error("Backup action failed");
        report(failure);
      }
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  async function command(request: BackupCommand) {
    if (!state || (await requestBackup(state.epoch, request)) !== true)
      throw new Error("Command rejected");
  }
  function inspect(file: File) {
    return run(async () => {
      const bytes = await file.arrayBuffer();
      const json = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      show(parseBackup(json));
    }, "Не удалось прочитать файл. Выберите доступный бэкап JSON в кодировке UTF-8.");
  }
  function restore() {
    if (!preview) return;
    return run(async () => {
      // Restore the exact data that was previewed, even if the original file changed.
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(preview)], { type: "application/json" }),
      );
      try {
        await command({ action: "restore", url });
      } finally {
        URL.revokeObjectURL(url);
      }
    }, "Не удалось восстановить библиотеку. Проверьте свободное место и повторите попытку.");
  }
  return {
    state,
    preview,
    busy,
    error,
    failed,
    inspect,
    restore,
    retry: () => fail(false),
    cancel: () => {
      show(undefined);
      report("");
    },
    start: () =>
      run(
        () => command({ action: "start" }),
        "Не удалось запустить бэкап. Проверьте текущие загрузки и повторите попытку.",
      ),
    configure: (enabled: boolean) =>
      run(
        () => command({ action: "configure", enabled }),
        "Не удалось сохранить расписание. Повторите изменение.",
      ),
  };
}

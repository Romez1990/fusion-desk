import { useEffect, useRef, useState } from "react";
import {
  Changed,
  Conflict,
  type Memory,
  observeMemory,
  writeMemory,
} from "../../../entities/library";

export function useMemory() {
  const [data, set] = useState<Memory>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    const subscription = observeMemory.subscribe({
      next: set,
      error: () => {
        console.error("Memory read failed");
        fail("Не удалось открыть память. Перезагрузите страницу.");
      },
    });
    return () => subscription.unsubscribe();
  }, []);
  async function run(task: () => Promise<unknown>) {
    if (lock.current) return false;
    lock.current = true;
    wait(true);
    fail("");
    try {
      await task();
      return true;
    } catch (e) {
      if (e instanceof Conflict) fail(e.message);
      else if (e instanceof Changed)
        fail("Данные изменились. Проверьте актуальную версию и повторите действие.");
      else {
        console.error("Memory operation failed");
        fail(
          "Не удалось выполнить действие. Проверьте доступ к хранилищу и буферу обмена и повторите попытку.",
        );
      }
      return false;
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return { data, error, busy, run };
}
export function controls(data: Memory, run: ReturnType<typeof useMemory>["run"]) {
  return {
    data,
    save: (edit: (m: Memory) => void) => run(() => writeMemory(data, edit)),
    copy: (text: string) => run(() => navigator.clipboard.writeText(text)),
  };
}
export type Controls = ReturnType<typeof controls>;

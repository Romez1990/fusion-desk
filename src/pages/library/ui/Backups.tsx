import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  Typography,
} from "@mui/material";
import { useRef } from "react";
import { failureText, type Snapshot } from "../../../entities/library";
import { Busy } from "../../../shared/ui/Busy";
import { useBackups } from "../model/useBackups";

export function Backups() {
  const input = useRef<HTMLInputElement>(null);
  const { state, preview, busy, error, failed, retry, inspect, restore, cancel, start, configure } =
    useBackups();
  if (failed)
    return (
      <Alert severity="error" action={<Button onClick={retry}>Повторить</Button>}>
        Не удалось открыть настройки бэкапов.
      </Alert>
    );
  if (!state) return <Busy />;
  const { schedule, active } = state;
  const disabled = busy || !!active;
  return (
    <Stack spacing={1}>
      <Typography component="h3" variant="h6">
        Бэкапы
      </Typography>
      <FormControlLabel
        label="Автоматические бэкапы"
        control={
          <Checkbox
            checked={schedule.next !== undefined}
            disabled={busy}
            onChange={(_, on) => configure(on)}
          />
        }
      />
      <Typography variant="body2">По воскресеньям в 04:00 по местному времени</Typography>
      <div role="status">
        Последний успешный бэкап —{" "}
        {schedule.last === undefined ? "ещё не создан" : date(schedule.last)}
        <br />
        Ближайший запуск — {schedule.next === undefined ? "Отключено" : date(schedule.next)}
      </div>
      <Typography variant="body2" color="text.secondary">
        Файлы JSON содержат переписку и сохраняются без шифрования в папке «Fusion Desk backups» в
        загрузках Chrome.
      </Typography>
      {schedule.error && <Alert severity="error">{failureText(schedule)}</Alert>}
      {!preview && error && <Alert severity="error">{error}</Alert>}
      <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center", gap: 1 }}>
        <Button variant="outlined" disabled={disabled} onClick={start}>
          Создать бэкап
        </Button>
        <input
          ref={input}
          hidden
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void inspect(file);
          }}
        />
        <Button disabled={disabled} onClick={() => input.current?.click()}>
          Восстановить из бэкапа
        </Button>
        {disabled && !preview && <Busy />}
      </Stack>
      {active && (
        <div role="status">Бэкап создаётся. Отменить скачивание можно в загрузках Chrome.</div>
      )}
      {preview && (
        <Dialog open fullWidth onClose={busy ? undefined : cancel}>
          <DialogTitle>Заменить библиотеку из бэкапа?</DialogTitle>
          <DialogContent>
            <Summary file={preview} />
            <Alert severity="warning">
              Все текущие диалоги, память, корзина и настройки будут заменены. Несохранённые правки
              во всех открытых вкладках будут потеряны. Отменить замену нельзя.
            </Alert>
            {active && (
              <Alert severity="info">
                Дождитесь завершения скачивания бэкапа или отмените его в Chrome.
              </Alert>
            )}
            {error && <Alert severity="error">{error}</Alert>}
          </DialogContent>
          <DialogActions>
            {busy && <Busy />}
            <Button disabled={busy} onClick={cancel}>
              Отмена
            </Button>
            <Button color="error" variant="contained" disabled={disabled} onClick={restore}>
              Заменить библиотеку
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}
function date(time: number) {
  return new Date(time).toLocaleString("ru-RU");
}
function Summary({ file }: { file: Snapshot }) {
  const blocks = file.memory.blocks;
  const trash =
    (file.memory.trash?.length ?? 0) +
    blocks.reduce(
      (n, b) => n + Number(!!b.deleted) + b.versions.filter((v) => v.deleted).length,
      0,
    );
  return (
    <Stack spacing={1} sx={{ mb: 2 }}>
      <strong>
        {file.kind === "manual" ? "Ручной" : "Автоматический"} бэкап · {date(file.created)}
      </strong>
      <div>
        Диалогов — {file.conversations.length} · Источников — {file.chats.length} · Сообщений —{" "}
        {file.chats.reduce((n, c) => n + c.rows.length, 0)}
      </div>
      <div>
        Блоков памяти — {blocks.length} · Версий —{" "}
        {blocks.reduce((n, b) => n + b.versions.length, 0)} · Шаблонов —{" "}
        {file.memory.templates.length}
      </div>
      <div>
        Объектов корзины в снимке — {trash}. Истёкшие сроки хранения сохраняются, просроченные
        объекты будут удалены.
      </div>
    </Stack>
  );
}

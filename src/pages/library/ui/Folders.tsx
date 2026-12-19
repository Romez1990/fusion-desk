import AccountTree from "@mui/icons-material/AccountTree";
import Home from "@mui/icons-material/Home";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Menu,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
} from "@mui/material";
import { type ReactNode, useState } from "react";
import { type Folder, folderChange, removeFolder } from "../../../entities/library";
import type { Controls } from "../model/useMemory";
import type { Tree } from "../model/useTree";

function options(tree: Tree, exclude?: string) {
  return tree.list
    .filter((f) => !f.route.some((x) => x.id === exclude))
    .map((f) => (
      <option key={f.id} value={f.id}>
        {f.route.map((x) => x.title).join(" / ") || "Корень"}
      </option>
    ));
}
export function Folders({ tree, api, error }: { tree: Tree; api: Controls; error: string }) {
  const [menu, show] = useState<{ anchor: HTMLElement; f: Folder }>();
  const [form, set] = useState<Folder>();
  const [title, name] = useState("");
  const [parent, choose] = useState("");
  function edit(f: Folder) {
    show(undefined);
    set(f);
    name(f.title);
    choose(f.parent);
  }
  return (
    <Stack sx={{ maxHeight: "50vh", overflow: "auto", width: "100%", maxWidth: 300 }}>
      {tree.list.map(({ route, ...f }) => {
        const active = tree.current === f.id;
        const closed = tree.closed.includes(f.id);
        if (route.slice(0, -1).some((x) => tree.closed.includes(x.id))) return null;
        return (
          <Stack
            key={f.id}
            direction="row"
            sx={{
              pl: Math.max(0, route.length - 1) * 2,
              bgcolor: tree.over === f.id ? "action.selected" : undefined,
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              show({ anchor: e.currentTarget, f });
            }}
            onDragOver={(e) => {
              if (tree.drag) {
                e.preventDefault();
                tree.highlight(f.id);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              tree.drop(f.id);
            }}
          >
            {f.id && tree.list.some((x) => x.parent === f.id) && (
              <Button
                aria-label={(closed ? "Раскрыть " : "Свернуть ") + f.title}
                aria-expanded={!closed}
                sx={{ minWidth: 32 }}
                onClick={() => tree.toggle(f.id)}
              >
                {closed ? "▸" : "▾"}
              </Button>
            )}
            <Tooltip title={f.title}>
              <Button
                draggable={!!f.id}
                onDragStart={() => tree.dragging({ folder: f })}
                onDragEnd={tree.stop}
                sx={{ flex: 1, overflowWrap: "anywhere", justifyContent: "start" }}
                variant={active ? "outlined" : "text"}
                aria-pressed={active}
                onClick={() => tree.open(f.id, active && !tree.branch)}
              >
                {f.id ? (
                  f.title
                ) : (
                  <>
                    <Home /> Корень
                  </>
                )}{" "}
                {active && tree.branch && (
                  <>
                    <AccountTree fontSize="small" /> С подпапками
                  </>
                )}
              </Button>
            </Tooltip>
            <Tooltip title="Действия с папкой">
              <Button
                sx={{ minWidth: 32 }}
                aria-label={`Действия с папкой ${f.title}`}
                onClick={(e) => show({ anchor: e.currentTarget, f })}
              >
                ⋯
              </Button>
            </Tooltip>
          </Stack>
        );
      })}
      <Menu open={!!menu} anchorEl={menu?.anchor} onClose={() => show(undefined)}>
        {menu && (
          <MenuItem
            onClick={() => edit({ scope: tree.scope, parent: menu.f.id, id: "", title: "" })}
          >
            Новая подпапка
          </MenuItem>
        )}
        {menu?.f.id && (
          <MenuItem onClick={() => edit(menu.f)}>Переименовать или переместить</MenuItem>
        )}
        {menu?.f.id && (
          <MenuItem
            onClick={() => {
              show(undefined);
              api.save((m) => removeFolder(m, menu.f));
            }}
          >
            В корзину
          </MenuItem>
        )}
      </Menu>
      {form && (
        <Dialog open onClose={() => set(undefined)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await api.save((m) =>
                  folderChange(
                    m,
                    { ...form, id: form.id || crypto.randomUUID(), parent, title },
                    !form.id,
                  ),
                )
              )
                set(undefined);
            }}
          >
            <DialogTitle>{form.id ? "Изменить папку" : "Новая подпапка"}</DialogTitle>
            <DialogContent>
              <TextField
                margin="dense"
                label="Название папки"
                fullWidth
                value={title}
                onChange={(e) => name(e.target.value)}
              />
              <label>
                Расположение{" "}
                <select value={parent} onChange={(e) => choose(e.target.value)}>
                  {options(tree, form.id)}
                </select>
              </label>
              {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => set(undefined)}>Отменить изменения</Button>
              <Button disabled={!title.trim()} type="submit">
                {form.id ? "Сохранить" : "Создать"}
              </Button>
            </DialogActions>
          </form>
        </Dialog>
      )}
    </Stack>
  );
}
export function Located({
  tree,
  id,
  ids,
  children,
  manual = true,
}: {
  tree: Tree;
  id: string;
  ids: string[];
  children: ReactNode;
  manual?: boolean;
}) {
  const at = ids.filter((k) => tree.parent(k) === tree.parent(id));
  const i = at.indexOf(id);
  const item = tree.drag?.item;
  const allowed = manual && item && item !== id && at.includes(item);
  return (
    <Stack
      onDragOver={(e) => {
        if (allowed) {
          e.preventDefault();
          tree.highlight(id);
        }
      }}
      onDrop={(e) => {
        if (allowed) {
          e.preventDefault();
          tree.stop();
          tree.reorder(ids, item, id);
        }
      }}
      sx={{
        transition: "padding 150ms",
        "@media (prefers-reduced-motion: reduce)": { transition: "none" },
        ...(allowed && tree.over === id
          ? at.indexOf(item) > i
            ? { pt: 2, borderTop: 2 }
            : { pb: 2, borderBottom: 2 }
          : {}),
      }}
    >
      <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "center" }}>
        <Stack
          component="span"
          draggable
          onDragStart={() => tree.dragging({ item: id })}
          onDragEnd={tree.stop}
          style={{ cursor: "grab", padding: 8 }}
        >
          ⠿
        </Stack>
        <label>
          Папка{" "}
          <select
            style={{ maxWidth: "15em" }}
            value={tree.parent(id)}
            onChange={(e) => tree.move(id, e.target.value)}
          >
            {options(tree)}
          </select>
        </label>
        {manual && at.length > 1 && (
          <>
            <Button disabled={!i} onClick={() => tree.reorder(ids, id, at[i - 1])}>
              Выше
            </Button>
            <Button disabled={i === at.length - 1} onClick={() => tree.reorder(ids, id, at[i + 1])}>
              Ниже
            </Button>
          </>
        )}
      </Stack>
      {children}
    </Stack>
  );
}

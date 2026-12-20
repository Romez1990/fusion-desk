import { Panel } from "./Panel";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import { CssBaseline, createTheme, ThemeProvider, useMediaQuery } from "@mui/material";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { bindPage, observeBackup } from "../entities/library";

export function mount(page: ReactNode) {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing root");
  const app = createRoot(root);
  let ready = false;
  observeBackup.subscribe({
    next(state) {
      if (!bindPage(state?.epoch ?? "")) {
        location.reload();
        return;
      }
      if (ready) return;
      ready = true;
      app.render(<Theme>{page}</Theme>);
    },
    error() {
      console.error("Library session unavailable");
      app.render(
        <div role="alert">
          Не удалось открыть библиотеку.{" "}
          <button type="button" onClick={() => location.reload()}>
            Повторить
          </button>
        </div>,
      );
    },
  });
}

function Theme({ children }: { children: ReactNode }) {
  const dark = useMediaQuery("(prefers-color-scheme: dark)");
  const theme = createTheme({
    palette: {
      mode: dark ? "dark" : "light",
      primary: { main: "#3b5bdb" },
      error: { main: dark ? "#FCA5A5" : "#B91C1C" },
      warning: { main: dark ? "#FBBF24" : "#924F00" },
      success: { main: dark ? "#86EFAC" : "#15803D" },
      info: { main: dark ? "#93C5FD" : "#1D4ED8" },
      secondary: { main: dark ? "#D8B4FE" : "#7E22CE" },
    },
    shape: { borderRadius: 10 },
    typography: { button: { textTransform: "none" } },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          ":focus-visible": { outline: "2px solid currentColor", outlineOffset: 2 },
          "@media (prefers-reduced-motion: reduce)": {
            "*": { transitionDuration: "0s !important", animationDuration: "0s !important" },
          },
        },
      },
    },
  });
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Panel />
      {children}
    </ThemeProvider>
  );
}

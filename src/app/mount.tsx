import { Panel } from "./Panel";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import { CssBaseline, createTheme, ThemeProvider, useMediaQuery } from "@mui/material";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";

export function mount(page: ReactNode) {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing root");
  createRoot(root).render(<Theme>{page}</Theme>);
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

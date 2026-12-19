import { CircularProgress } from "@mui/material";

export function Busy() {
  return (
    <CircularProgress
      size={18}
      aria-label="Выполняется"
      sx={{
        animationDelay: "200ms",
        visibility: "hidden",
        "@keyframes reveal": { to: { visibility: "visible" } },
        animation: "reveal 0s 200ms forwards",
      }}
    />
  );
}

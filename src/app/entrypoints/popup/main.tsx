import { Button, Stack, Typography } from "@mui/material";
import { Connection } from "../../../pages/popup";
import { mount } from "../../mount";

mount(
  <Stack spacing={2} sx={{ p: 3, width: 280 }}>
    <Typography variant="h6" component="h1">
      Fusion Desk
    </Typography>
    <Connection />
    <Button variant="contained" href="./library.html" target="_blank" rel="noopener">
      Открыть библиотеку
    </Button>
  </Stack>,
);

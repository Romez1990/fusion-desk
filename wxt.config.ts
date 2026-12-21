import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "wxt";

import { generateIcons } from "./scripts/generate-icons";

const chromeProfile = resolve(".chrome-profile");
mkdirSync(chromeProfile, { recursive: true });

export default defineConfig({
  srcDir: "src",
  entrypointsDir: "app/entrypoints",
  modules: ["@wxt-dev/module-react"],
  hooks: {
    ready: ({ config }) => generateIcons(config.root, config.publicDir),
    // Keep library dependencies out of the production popup.
    "entrypoints:grouped": ({ config }, groups) => {
      if (config.mode !== "production") return;
      for (const group of groups) {
        if (!Array.isArray(group) || group.length < 2) continue;
        const index = group.findIndex((entry) => entry.type === "popup");
        if (index < 0) continue;
        groups.push(group.splice(index, 1));
        break;
      }
    },
  },
  dev: { server: { host: "127.0.0.1" } },
  manifest: {
    permissions: ["alarms", "downloads", "notifications", "offscreen"],
    host_permissions: [
      "https://claude.ai/*",
      "https://grok.com/*",
      "https://chatgpt.com/*",
      "https://gemini.google.com/*",
    ],
    name: "Fusion Desk",
    description: "Объединяет переписку из разных сервисов в локальной библиотеке.",
    key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAzvrqP/z+Noz6fRf4f7s608m5EHPvIjBD+FxwgYd2rqMpbwLtDTOCuPgE/TgC3twaJou+mfmQpuSI7e4quXgJOQ206iCqTRWRv3lJ8fFWk8q+ITUxtFe/cFnjcxPe/8FQvf8dVgRMXi7+O6CGhEtVSgzovqnlWDXxqHAbveeZ79uxNQOgPVCkMkB8oQyT1r06wuW9EG+4OZEw3Qb5uCH28/PGuVwFUTRAvThpMYQWOiXHx7Ak0qjX/Mgb7L5Nk9qFUxy7DkbDnwFgGJERg/7rmHssSNk5e4OkoCnblHqB53yIRpOVylR9qDDNvAxovWX4thPw29ow7AamOB+Qdb0NrwIDAQAB",
  },
  webExt: {
    chromiumProfile: chromeProfile,
    keepProfileChanges: true,
  },
});

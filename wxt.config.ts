import { resolve } from "node:path";
import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "src",
  entrypointsDir: "app/entrypoints",
  modules: ["@wxt-dev/module-react"],
  manifest: ({ mode }) => ({
    name: "Fusion Desk",
    ...(mode === "development" && {
      key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAzvrqP/z+Noz6fRf4f7s608m5EHPvIjBD+FxwgYd2rqMpbwLtDTOCuPgE/TgC3twaJou+mfmQpuSI7e4quXgJOQ206iCqTRWRv3lJ8fFWk8q+ITUxtFe/cFnjcxPe/8FQvf8dVgRMXi7+O6CGhEtVSgzovqnlWDXxqHAbveeZ79uxNQOgPVCkMkB8oQyT1r06wuW9EG+4OZEw3Qb5uCH28/PGuVwFUTRAvThpMYQWOiXHx7Ak0qjX/Mgb7L5Nk9qFUxy7DkbDnwFgGJERg/7rmHssSNk5e4OkoCnblHqB53yIRpOVylR9qDDNvAxovWX4thPw29ow7AamOB+Qdb0NrwIDAQAB",
    }),
  }),
  webExt: {
    chromiumProfile: resolve(".chrome-profile"),
    keepProfileChanges: true,
  },
});

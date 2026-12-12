import { createUnplugin } from "unplugin";

import { transform as transformCode } from "./core";

const MODULE_SOURCE = "ts-nameof-proxy";
const SUPPORTED_ID = /\.[cm]?[jt]sx?(?:[?#].*)?$/i;
const NODE_MODULES_PATTERN = /(?:^|[\\/])node_modules(?:[\\/]|$)/;

export const unplugin = createUnplugin(() => {
  return {
    name: "unplugin-ts-nameof-proxy",
    enforce: "pre",
    transform: {
      filter: {
        id: {
          include: SUPPORTED_ID,
          exclude: NODE_MODULES_PATTERN,
        },
        code: MODULE_SOURCE,
      },
      handler(code, id) {
        return transformCode(code, id);
      },
    },
  };
});

export default unplugin;

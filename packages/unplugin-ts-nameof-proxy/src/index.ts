import { createUnplugin } from "unplugin";

import { transform as transformCode } from "./core";

const MODULE_SOURCE = "ts-nameof-proxy";
const SUPPORTED_EXTENSIONS = /\.[cm]?[jt]sx?$/i;
const NODE_MODULES_PATTERN = /(?:^|[\\/])node_modules(?:[\\/]|$)/;

function stripQueryAndHash(id: string): string {
  return id.replace(/[?#].*$/, "");
}

export const unplugin = createUnplugin(() => {
  return {
    name: "unplugin-ts-nameof-proxy",
    enforce: "pre",
    transformInclude(id) {
      const cleanId = stripQueryAndHash(id);
      return !NODE_MODULES_PATTERN.test(cleanId) && SUPPORTED_EXTENSIONS.test(cleanId);
    },
    transform(code, id) {
      if (!code.includes(MODULE_SOURCE)) {
        return null;
      }
      return transformCode(code, stripQueryAndHash(id));
    },
  };
});

export default unplugin;

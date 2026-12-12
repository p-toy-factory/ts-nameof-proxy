/** @jsx h */
import { nameOf } from "ts-nameof-proxy";

import { helperPath } from "./helper.mts";
import { getUntouchedMarker } from "./untouched.ts";

type User = { name: string };

function h(tag: string, props: Record<string, unknown> | null) {
  return { tag, field: props?.["data-field"] };
}

namespace h {
  export namespace JSX {
    export interface IntrinsicElements {
      div: { "data-field": string };
    }
  }
}

export const tsxResult = {
  view: <div data-field={nameOf<User>((user) => user.name)} />,
  transformedToken: "SOURCEMAP_TRANSFORMED_MARKER",
  helperPath,
  untouched: getUntouchedMarker(),
};

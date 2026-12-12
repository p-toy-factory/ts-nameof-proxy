import { type NameSelector, nameOf, namesOf, pathOf, pathsOf } from "ts-nameof-proxy";
import {
  pathStringOf as strictPathStringOf,
  pathStringsOf as strictPathStringsOf,
} from "ts-nameof-proxy/strict";

type Item = {
  id: string;
  "it's": string;
  nested: { title: string; "a'b": string }[];
};

const dynamicIndex = 0;
const dynamicSelector: NameSelector<Item> = (item) => item.id;

function shadowCall(nameOf: (selector: (item: Item) => unknown) => string) {
  return nameOf((item) => item.id);
}

let emptyErrorMessage = "";
try {
  nameOf<Item>((item) => item as unknown as string);
} catch (error) {
  emptyErrorMessage = error instanceof Error ? error.message : String(error);
}

let symbolErrorMessage = "";
const sym = Symbol("hidden");
try {
  pathsOf<Record<symbol, string>>((item) => item[sym]);
} catch (error) {
  symbolErrorMessage = error instanceof Error ? error.message : String(error);
}

const outerObj = { fixed: "value" };

export const mixedResults = {
  folded: nameOf<Item>((item) => item.id),
  dynamicIndex: pathOf<Item>((item) => item.nested[dynamicIndex]!.title),
  blockBodyArrow: namesOf<Item>((item) => {
    return item.id;
  }),
  variableSelector: nameOf<Item>(dynamicSelector),
  shadowed: shadowCall(() => "shadowed-result"),
  outerRef: pathOf<Item>(() => outerObj.fixed),
  emptyErrorMessage,
  symbolErrorMessage,
  strictFolded: strictPathStringOf<Item>((item) => item["it's"]),
  strictDynamic: strictPathStringsOf<Item>((item) => item.nested[dynamicIndex]!["a'b"]),
};

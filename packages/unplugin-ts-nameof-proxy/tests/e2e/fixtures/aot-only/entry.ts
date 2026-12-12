import * as defaultNs from "ts-nameof-proxy";
import {
  nameOf as fieldName,
  type NameSelector,
  namesOf,
  pathOf,
  pathStringOf,
  pathStringsOf,
  pathsOf,
} from "ts-nameof-proxy";
import * as strictNs from "ts-nameof-proxy/strict";
import {
  pathStringOf as strictPathStringOf,
  pathStringsOf as strictPathStringsOf,
} from "ts-nameof-proxy/strict";

import { cjsResults } from "./cjs-require.cjs";
import { extensionAliasMarker } from "./extension-alias.js";

type Profile = {
  id: string;
  profile: {
    name: string;
    "full-name": string;
    "it's": string;
    "a\\b": string;
    "e\nf\r": string;
    中文键: string;
    tags: string[];
  };
};

function runtimeValueMustNotBeEvaluated(): Profile {
  throw new Error("RUNTIME_VALUE_MUST_NOT_BE_EVALUATED");
}

const selectorFromType: NameSelector<Profile> = (user) => user.id;
void selectorFromType;

export const results = {
  singleArg: fieldName<Profile>((u) => u.profile.name),
  twoArgUnused: fieldName<Profile>(runtimeValueMustNotBeEvaluated(), (u) => u.profile["full-name"]),
  fnAsFirstArg: fieldName((() => ({ id: "x" })) as unknown as Profile, (u) => u.id),
  computedIndex: fieldName<Profile>((u) => u.profile.tags[0]),
  unicodeAndQuoteKeys: namesOf<Profile>((u) => (u.profile["中文键"], u.profile["it's"])),
  singleInPluralNames: namesOf<Profile>((u) => u.profile.name),
  sequenceInSingularName: fieldName<Profile>((u) => (u.profile.name, u.id)),
  pathSingle: pathOf<Profile>(runtimeValueMustNotBeEvaluated(), (u) => u.profile.tags[0]),
  pathsSingleExpr: pathsOf<Profile>((u) => u.profile.name),
  pathsSequence: pathsOf<Profile>((u) => (u.profile.name, u.id)),
  pathStringSingle: pathStringOf<Profile>((u) => u.profile["full-name"]),
  pathStringsMultiple: pathStringsOf<Profile>(
    runtimeValueMustNotBeEvaluated(),
    (u) => (u.profile.name, u.id),
  ),
  strictPathString: strictPathStringOf<Profile>((u) => u.profile["it's"]),
  strictPathStrings: strictPathStringsOf<Profile>(
    runtimeValueMustNotBeEvaluated(),
    (u) => (u.profile["a\\b"], u.profile["e\nf\r"]),
  ),
  nsDefaultName: defaultNs.nameOf<Profile>((u) => u.profile.name),
  nsStrictPathString: strictNs.pathStringOf<Profile>((u) => u.profile["it's"]),
  cjsResults,
  extensionAliasMarker,
};

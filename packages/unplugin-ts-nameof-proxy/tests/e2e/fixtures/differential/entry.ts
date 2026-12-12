import * as defaultNs from "ts-nameof-proxy";
import {
  nameOf as fieldName,
  namesOf,
  pathOf,
  pathStringOf,
  pathStringsOf,
  pathsOf,
} from "ts-nameof-proxy";
import * as strictNs from "ts-nameof-proxy/strict";
import {
  nameOf as strictNameOf,
  pathStringOf as strictPathStringOf,
  pathStringsOf as strictPathStringsOf,
} from "ts-nameof-proxy/strict";

type Account = {
  id: string;
  profile: {
    "first-name": string;
    "it's": string;
    "a\\b": string;
    "e\nf\r": string;
    "a']['b": string;
    中文: string;
    tags: string[];
  };
  strictMatrix: {
    "it's": {
      "a\\b": {
        "e\nf\r": string;
      };
    };
  };
};

const runtimeAccount: Account = {
  id: "acc-1",
  profile: {
    "first-name": "Ada",
    "it's": "ok",
    "a\\b": "slash",
    "e\nf\r": "breaks",
    "a']['b": "split",
    中文: "测试",
    tags: ["core"],
  },
  strictMatrix: {
    "it's": {
      "a\\b": {
        "e\nf\r": "matrix",
      },
    },
  },
};

export const parity = {
  nameSingle: fieldName<Account>((a) => a.profile["first-name"]),
  nameTwoArg: fieldName(runtimeAccount, (a) => a.profile.tags[0]),
  nameSeq: fieldName<Account>((a) => (a.profile["中文"], a.id)),
  namesMulti: namesOf<Account>((a) => (a.profile["中文"], a.profile["it's"], a.id)),
  namesSingle: namesOf(runtimeAccount, (a) => a.id),
  pathSingle: pathOf<Account>((a) => a.profile.tags[0]),
  pathTwoArg: pathOf(runtimeAccount, (a) => a.profile["first-name"]),
  pathsSingle: pathsOf<Account>((a) => a.id),
  pathsSeq: pathsOf(runtimeAccount, (a) => (a.profile.tags[0], a.id)),
  pathStringSingle: pathStringOf<Account>((a) => a.profile["first-name"]),
  pathStringsSeq: pathStringsOf(runtimeAccount, (a) => (a.profile["中文"], a.id)),
  strictName: strictNameOf<Account>((a) => a.profile["it's"]),
  strictPathStringSingle: strictPathStringOf<Account>((a) => a.profile["it's"]),
  strictPathStringEscapes: strictPathStringOf(
    runtimeAccount,
    (a) => a.strictMatrix["it's"]["a\\b"]["e\nf\r"],
  ),
  strictPathStringsSeq: strictPathStringsOf<Account>((a) => (a.profile["a']['b"], a.id)),
  nsDefaultPathString: defaultNs.pathStringOf<Account>((a) => a.profile["it's"]),
  nsStrictPathString: strictNs.pathStringOf<Account>((a) => a.profile["it's"]),
  nsStrictPathStrings: strictNs.pathStringsOf(
    runtimeAccount,
    (a) => (a.profile["e\nf\r"], a.profile["a\\b"]),
  ),
};

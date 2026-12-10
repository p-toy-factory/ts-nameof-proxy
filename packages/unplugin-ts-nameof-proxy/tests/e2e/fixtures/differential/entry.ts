import {
  nameOf as fieldName,
  namesOf,
  pathOf,
  pathStringOf,
  pathStringsOf,
  pathsOf,
} from "ts-nameof-proxy";

type Account = {
  id: string;
  profile: {
    "first-name": string;
    "it's": string;
    中文: string;
    tags: string[];
  };
};

const runtimeAccount: Account = {
  id: "acc-1",
  profile: {
    "first-name": "Ada",
    "it's": "ok",
    中文: "测试",
    tags: ["core"],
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
};

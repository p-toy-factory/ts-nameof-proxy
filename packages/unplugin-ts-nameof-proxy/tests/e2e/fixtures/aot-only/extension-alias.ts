import { nameOf } from "ts-nameof-proxy";

type AliasMeta = { version: number };

export const extensionAliasMarker = `extension-alias:${nameOf<AliasMeta>((m) => m.version)}`;

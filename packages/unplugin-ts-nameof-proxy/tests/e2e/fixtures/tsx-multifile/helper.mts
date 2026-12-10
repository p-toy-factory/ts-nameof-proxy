import { pathOf } from "ts-nameof-proxy";

type Meta = { route: { segment: string } };

export const helperPath = pathOf<Meta>((meta) => meta.route.segment);

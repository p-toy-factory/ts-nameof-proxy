declare module "ts-nameof-proxy" {
  export type NameSelector<T> = (obj: T) => void;
  export function nameOf<T>(selector: NameSelector<T>): string;
  export function nameOf<T>(obj: T, selector: NameSelector<T>): string;
  export function namesOf<T>(selector: NameSelector<T>): string[];
  export function namesOf<T>(obj: T, selector: NameSelector<T>): string[];
  export function pathOf<T>(selector: NameSelector<T>): string[];
  export function pathOf<T>(obj: T, selector?: NameSelector<T>): string[];
  export function pathsOf<T>(selector: NameSelector<T>): string[][];
  export function pathsOf<T>(obj: T, selector?: NameSelector<T>): string[][];
  export function pathStringOf<T>(selector: NameSelector<T>): string;
  export function pathStringOf<T>(obj: T, selector: NameSelector<T>): string;
  export function pathStringsOf<T>(selector: NameSelector<T>): string[];
  export function pathStringsOf<T>(obj: T, selector: NameSelector<T>): string[];
}

declare module "unplugin-ts-nameof-proxy" {
  export const unplugin: import("unplugin").UnpluginInstance<unknown, boolean>;
  export default unplugin;
}

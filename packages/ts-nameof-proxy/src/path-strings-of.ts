import { pathsOf } from "./paths-of.ts";
import type { NameSelector } from "./types.ts";

/**
 * @example
 * pathStringsOf(student, (s) => (s.name, s.name.firstName[0])); // ["['name']", "['name']['firstName']['0']"]
 * pathStringsOf<Student>((s) => (s.name, s.name.firstName[0])); // ["['name']", "['name']['firstName']['0']"]
 */
export function pathStringsOf<T>(selector: NameSelector<T>): string[];
export function pathStringsOf<T>(obj: T, selector: NameSelector<T>): string[];

export function pathStringsOf<T>(
  objOrSelector: T | NameSelector<T>,
  selectorOrNil?: NameSelector<T>,
): string[] {
  return pathsOf<T>(objOrSelector as T, selectorOrNil as NameSelector<T>).map(mapper);
}

function mapper(separatedPath: string[]): string {
  let result = "";
  for (const segment of separatedPath) {
    result += `['${segment}']`;
  }
  return result;
}

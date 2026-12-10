import { pathsOf } from "../paths-of.ts";
import type { NameSelector } from "../types.ts";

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

function escapeSegment(segment: string): string {
  let result = "";
  let lastIndex = 0;
  for (let i = 0; i !== segment.length; i += 1) {
    let escaped: string;
    switch (segment.charCodeAt(i)) {
      case 92:
        escaped = "\\\\";
        break;
      case 39:
        escaped = "\\'";
        break;
      case 13:
        escaped = "\\r";
        break;
      case 10:
        escaped = "\\n";
        break;
      default:
        continue;
    }
    result += segment.slice(lastIndex, i) + escaped;
    lastIndex = i + 1;
  }
  return result + segment.slice(lastIndex);
}

function mapper(separatedPath: string[]): string {
  let result = "";
  for (const segment of separatedPath) {
    result += `['${escapeSegment(segment)}']`;
  }
  return result;
}

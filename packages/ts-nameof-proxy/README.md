# ts-nameof-proxy

`nameof` in TypeScript, no compiler required. Implemented using proxy with some limitations.

Type safely generate property name or path of variable, referenced properties can be renamed in bulk by the editor.

## Install

```
npm install ts-nameof-proxy
```

## Compile-time optimization

To fold static `ts-nameof-proxy` calls into literals at build time, install [`unplugin-ts-nameof-proxy`](../unplugin-ts-nameof-proxy/README.md):

```sh
npm install -D unplugin-ts-nameof-proxy
```

Dynamic selectors stay on the runtime proxy automatically.

## Usage

```ts
nameOf(student, (s) => s.age); // "age"
nameOf(student, (s) => s.name.length); // "length"
nameOf<Student>((s) => s.name.length); // "length"

pathOf(student, (s) => s.age); // ["age"]
pathOf(student, (s) => s.name.length); // ["name", "length"]
pathOf<Student>((s) => s.name.length); // ["name", "length"]

pathStringOf(student, (s) => s.name.firstName[0]); // "['name']['firstName']['0']"
pathStringOf<Student>((s) => s.name.firstName[0]); // "['name']['firstName']['0']"

namesOf(student, (s) => (s.age, s.name.length)); // ["age", "length"]
namesOf<Student>((s) => (s.age, s.name.length)); // ["age", "length"]

pathsOf(student, (s) => (s.age, s.name.length)); // [["age"], ["name", "length"]]
pathsOf<Student>((s) => (s.age, s.name.length)); // [["age"], ["name", "length"]]

pathStringsOf(student, (s) => (s.name, s.name.firstName[0])); // ["['name']", "['name']['firstName']['0']"]
pathStringsOf<Student>((s) => (s.name, s.name.firstName[0])); // ["['name']", "['name']['firstName']['0']"]
```

### Strict entry (`ts-nameof-proxy/strict`)

For arbitrary JavaScript string keys that may contain `'`, `\`, `\r`, or `\n`, import from `ts-nameof-proxy/strict`. It exports the same API, with `pathStringOf` and `pathStringsOf` escaping those characters for collision-free round-trips:

```ts
import { pathStringOf, pathStringsOf } from "ts-nameof-proxy/strict";

pathStringOf(record, (r) => r["a'b"]["c\\"]["e\nf"]); // "['a\\'b']['c\\\\']['e\\nf']"
pathStringsOf(record, (r) => (r["a']['b"], r.a.b)); // ["['a\\'][\\'b']", "['a']['b']"]
```

## Limitations

The example below is NOT feasible:

```ts
nameOf(student); // ❌ Will throw error
nameOf(student, (student) => student); // ❌ Will throw error
```

The default entry's `pathStringOf` and `pathStringsOf` concatenate `['...']` directly without escaping `\`, `'`, `\r`, or `\n`. Use `ts-nameof-proxy/strict` if property keys can contain those characters.

## Example

```tsx
const people = [
	{ name: { firstName: "John", lastName: "Doe" } },
	{ name: { firstName: "Jane", lastName: "Smith" } },
];

<Formik initialValues={people} onSubmit={() => {}}>
	<Form>
		{({ values }) =>
			values.map((person, index) => (
				<div key={person.name.firstName}>
					<Field
						name={pathStringOf(
							values,
							(values) => values[index].name.firstName
						)}
					/>
					<Field
						name={pathStringOf(values, (values) => values[index].name.lastName)}
					/>
				</div>
			))
		}
		{/*
			Output:
			<Field name="['0']['name']['firstName']" />
			<Field name="['0']['name']['lastName']" />
			<Field name="['1']['name']['firstName']" />
			<Field name="['1']['name']['lastName']" />
		*/}
	</Form>
</Formik>;
```

import { readYaml, yamlText } from "./yaml.ts";

describe("readYaml", () => {
	test("keys nest by indentation; values are plain or quoted", () => {
		const { value, problems } = readYaml(
			[
				"title: Checkout flow",
				"config:",
				"  theme: base",
				"  themeVariables:",
				"    primaryColor: '#BB2528'",
				'    lineColor: "#F8B229"',
				"    darkMode: true",
				"    fontSize: 16",
				"    nothing: ~",
			].join("\n"),
		);
		expect(problems).toEqual([]);
		expect(value).toEqual({
			title: "Checkout flow",
			config: {
				theme: "base",
				themeVariables: {
					primaryColor: "#BB2528",
					lineColor: "#F8B229",
					darkMode: true,
					fontSize: 16,
					nothing: null,
				},
			},
		});
	});

	test("a list is `- ` items, under its key or level with it", () => {
		const { value, problems } = readYaml(
			["a:", "  - '#111'", "  - two", "b:", "- 3", "c: after"].join("\n"),
		);
		expect(problems).toEqual([]);
		expect(value).toEqual({ a: ["#111", "two"], b: [3], c: "after" });
	});

	test("a # starts a comment at the start of a value or after a space", () => {
		const { value } = readYaml(
			[
				"# a whole line",
				"bare: #fff",
				"quoted: '#fff' # the colour",
				"inside: a#b",
				"after: text # note",
			].join("\n"),
		);
		expect(value).toEqual({
			bare: null,
			quoted: "#fff",
			inside: "a#b",
			after: "text",
		});
	});

	test("quotes that do not wrap the whole value are part of it", () => {
		const { value } = readYaml(
			['title: "Quoted" flow', "own: 'it''s'", 'esc: "a\\"b"'].join("\n"),
		);
		expect(value).toEqual({ title: '"Quoted" flow', own: "it's", esc: 'a"b' });
	});

	test("a block indented as a whole reads the same", () => {
		const { value, problems } = readYaml("    a: 1\n    b:\n      c: 2");
		expect(problems).toEqual([]);
		expect(value).toEqual({ a: 1, b: { c: 2 } });
	});

	test("a form it does not take is reported with its path, and passed over", () => {
		const { value, problems } = readYaml(
			[
				"config:",
				"  themeVariables: { primaryColor: '#fff' }",
				"  note: |",
				"    several",
				"    lines",
				"  look: neo",
			].join("\n"),
			3,
		);
		expect(value).toEqual({ config: { look: "neo" } });
		expect(problems).toEqual([
			{
				message:
					'"themeVariables" is written in a form that is not read; write it as indented keys.',
				line: 4,
				col: 3,
				path: ["config", "themeVariables"],
			},
			{
				message:
					'"note" is written in a form that is not read; write it as indented keys.',
				line: 5,
				col: 3,
				path: ["config", "note"],
			},
		]);
	});

	test("where each key was written", () => {
		const { where } = readYaml("a:\n  b: 1", 10);
		expect(where.get("a")).toEqual({ line: 10, col: 1 });
		expect(where.get("a.b")).toEqual({ line: 11, col: 3 });
	});
});

describe("yamlText", () => {
	test("text is written so that it reads back as itself", () => {
		for (const text of [
			"Checkout flow",
			'"Quoted" flow',
			'"wholly quoted"',
			"Issue #42",
			"#fff",
			"true",
			"12",
			"[a]",
			"a: b",
			"",
		]) {
			expect(readYaml(`key: ${yamlText(text)}`).value).toEqual({ key: text });
		}
		expect(yamlText("Checkout flow")).toBe("Checkout flow");
	});
});

import { highlight, parse, render, toPlaintext } from "../../api.ts";
import { assertOk } from "../../testUtils.ts";
import type { FileTreeAST } from "./fileTreeTypes.ts";

const read = (source: string) => assertOk<FileTreeAST>(parse(source));

const errors = (source: string) => {
	const result = parse(source);
	return result.ok
		? []
		: result.errors.map((e) => `L${e.line}:${e.col} ${e.message}`);
};

describe("reading a file tree", () => {
	test("an entry is a name, and a level in is what a directory holds", () => {
		const ast = read(
			["filetree", "app/", "  src/", "    main.ts", "  README.md"].join("\n"),
		);
		expect(ast.entries).toEqual([
			{
				name: "app/",
				children: [
					{
						name: "src/",
						children: [{ name: "main.ts", children: [] }],
					},
					{ name: "README.md", children: [] },
				],
			},
		]);
	});

	test("the text after # describes the entry", () => {
		const ast = read(
			["filetree", "src/      # the library", "  index.ts  #  exports"].join(
				"\n",
			),
		);
		expect(ast.entries[0]?.description).toBe("the library");
		expect(ast.entries[0]?.children[0]?.description).toBe("exports");
	});

	test("a # with no space before it stays in the name", () => {
		const ast = read(["filetree", "notes#2.md # the second"].join("\n"));
		expect(ast.entries[0]).toEqual({
			name: "notes#2.md",
			description: "the second",
			children: [],
		});
	});

	test("a name is kept as written: a path, a placeholder, spaces", () => {
		const ast = read(
			[
				"filetree",
				"features/<capability>/<name>.md",
				"My Documents/",
				"...",
			].join("\n"),
		);
		expect(ast.entries.map((entry) => entry.name)).toEqual([
			"features/<capability>/<name>.md",
			"My Documents/",
			"...",
		]);
	});

	test("a tab is a level, as two spaces are", () => {
		const spaces = read(["filetree", "a/", "  b/", "    c"].join("\n"));
		const tabs = read(["filetree", "a/", "\tb/", "\t\tc"].join("\n"));
		expect(tabs).toEqual(spaces);
	});

	test("blank lines, comments, and Windows line endings change nothing", () => {
		const plain = read(["filetree", "a/", "  b"].join("\n"));
		expect(
			read(
				["", "filetree", "", "a/", "%% a comment", "", "  b", ""].join("\n"),
			),
		).toEqual(plain);
		expect(read(["filetree", "a/", "  b"].join("\r\n"))).toEqual(plain);
	});

	test("the title comes from front matter", () => {
		const ast = read(
			["---", "title: The repo", "---", "filetree", "a"].join("\n"),
		);
		expect(ast.title).toBe("The repo");
	});

	test("without its header a source is not a file tree", () => {
		expect(errors("a/\n  b")).toEqual([
			'L1:1 Unknown diagram type. First line: "a/"',
		]);
	});
});

describe("what a file tree cannot say", () => {
	test("text after the header", () => {
		expect(errors("filetree a/")).toEqual([
			'L1:10 Unexpected "a/" after filetree: the entries start on the next line.',
		]);
	});

	test("no entries", () => {
		expect(errors("filetree\n")).toEqual([
			"L2:1 A file tree has at least one entry.",
		]);
	});

	test("an odd number of spaces", () => {
		expect(errors("filetree\na/\n   b")).toEqual([
			"L3:1 Indent an entry two spaces, or a tab, a level.",
		]);
	});

	test("an entry more than one level under the one above it", () => {
		expect(errors("filetree\na/\n    b")).toEqual([
			'L3:5 "b" is indented 2 levels, and the entry above it 0: an entry sits one level under its directory.',
		]);
		expect(errors("filetree\n  a")).toEqual([
			'L2:3 "a" is indented under nothing: the first entry starts its line.',
		]);
	});

	test("an entry under a file", () => {
		expect(errors("filetree\nsrc\n  main.ts")).toEqual([
			'L2:1 "src" holds "main.ts", so it is a directory: end its name with "/".',
		]);
	});

	test("a description with no entry, and a # with no description", () => {
		expect(errors("filetree\n# the library")).toEqual([
			'L2:1 Expected a name before "#": a description follows the entry it describes.',
		]);
		expect(errors("filetree\nsrc/ #")).toEqual([
			'L2:6 Expected a description after "#".',
		]);
	});

	test("the entries that can be read still are", () => {
		const result = parse("filetree\na/\n   b\n  c");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect((result.partialAst as FileTreeAST).entries).toEqual([
			{ name: "a/", children: [{ name: "c", children: [] }] },
		]);
	});
});

describe("writing a file tree", () => {
	test("the descriptions start in one column", () => {
		const ast = read(
			[
				"---",
				"title: The repo",
				"---",
				"filetree",
				"a/ # first",
				"  long-name.ts # second",
				"  b",
			].join("\n"),
		);
		expect(toPlaintext(ast)).toBe(
			[
				"---",
				"title: The repo",
				"---",
				"filetree",
				"a/              # first",
				"  long-name.ts  # second",
				"  b",
			].join("\n"),
		);
		expect(read(toPlaintext(ast))).toEqual(ast);
	});
});

describe("highlighting a file tree", () => {
	test("each part of a line is what the parse read it as", () => {
		const source = "filetree\nsrc/  # the library\n  main.ts";
		expect(
			highlight(source).map((span) => [
				source.slice(span.from, span.to),
				span.kind,
			]),
		).toEqual([
			["filetree", "keyword"],
			["src/", "type"],
			["#", "operator"],
			["the library", "label"],
			["main.ts", "property"],
		]);
	});
});

describe("drawing a file tree", () => {
	const svg = render(
		read(
			[
				"filetree",
				"app/",
				"  src/  # the <code>",
				"    main.ts",
				"  README.md",
			].join("\n"),
		),
	);

	test("every entry is drawn, a directory in bold", () => {
		expect(svg.match(/<text /g)).toHaveLength(5);
		expect(svg).toMatch(/font-weight="bold"[^>]*>app\/</);
		expect(svg).toMatch(/font-weight="bold"[^>]*>src\/</);
		expect(svg).not.toMatch(/font-weight="bold"[^>]*>main\.ts</);
		expect(svg).toContain(">the &lt;code&gt;<");
	});

	test("each directory that holds something has one guide line", () => {
		expect(svg.match(/<path /g)).toHaveLength(2);
	});

	test("a lower level sits further in", () => {
		const x = (name: string) =>
			Number(new RegExp(`<text x="([\\d.]+)"[^>]*>${name}<`).exec(svg)?.[1]);
		expect(x("src/")).toBeGreaterThan(x("app/"));
		expect(x("main.ts")).toBeGreaterThan(x("src/"));
		expect(x("README.md")).toBe(x("src/"));
	});
});

/**
 * gitgraph/GitGraphHighlight.test.ts
 *
 * What the git graph's one reader says each stretch of source is.
 */

import { highlightSpans } from "../../highlight.ts";
import { GitGraphParser } from "./GitGraphParser.ts";

/** Every span of a source, as `kind:text`. */
function spans(source: string): string[] {
	const lines = source.split("\n");
	return highlightSpans(source, new GitGraphParser(source).highlight()).map(
		(s) =>
			`${s.kind}:${(lines[s.line - 1] ?? "").slice(s.col - 1, s.endCol - 1)}`,
	);
}

/** The spans on the line of a diagram's body holding `needle`. */
function line(body: string, needle: string): string[] {
	const source = `gitgraph\n${body}`;
	const lines = source.split("\n");
	const index = lines.findIndex((l) => l.includes(needle));
	const text = lines[index] ?? "";
	return highlightSpans(source, new GitGraphParser(source).highlight())
		.filter((s) => s.line === index + 1)
		.map((s) => `${s.kind}:${text.slice(s.col - 1, s.endCol - 1)}`);
}

describe("git graph highlighting", () => {
	test("the header is a keyword, and so is its direction", () => {
		expect(spans("gitgraph")).toEqual(["keyword:gitgraph"]);
		expect(spans("gitgraph:")).toEqual(["keyword:gitgraph"]);
		expect(spans("gitgraph TB:")).toEqual(["keyword:gitgraph", "keyword:TB"]);
	});

	test("a commit: its keyword, option keys, strings, and type", () => {
		expect(
			line('  commit id: "a" msg: "Fix" tag: "v1" type: REVERSE', "commit"),
		).toEqual([
			"keyword:commit",
			"property:id:",
			'string:"a"',
			"property:msg:",
			'string:"Fix"',
			"property:tag:",
			'string:"v1"',
			"property:type:",
			"data:REVERSE",
		]);
		expect(line("  commit 'bare message'", "commit")).toEqual([
			"keyword:commit",
			"string:'bare message'",
		]);
	});

	test("a branch name is a name wherever it is written, quoted or bare", () => {
		expect(line("  branch develop order: 2", "branch")).toEqual([
			"keyword:branch",
			"type:develop",
			"property:order:",
			"data:2",
		]);
		expect(line('  branch "release 2.0"', "branch")).toEqual([
			"keyword:branch",
			'type:"release 2.0"',
		]);
		expect(
			line("  branch develop\n  checkout main\n  switch develop", "checkout"),
		).toEqual(["keyword:checkout", "type:main"]);
		expect(line("  branch develop\n  switch develop", "switch")).toEqual([
			"keyword:switch",
			"type:develop",
		]);
	});

	test("merge and cherry-pick", () => {
		const body =
			'  commit id: "a"\n  branch dev\n  commit id: "b"\n  checkout main\n  commit\n  merge dev id: "m" type: HIGHLIGHT\n  checkout dev\n  cherry-pick id: "m" parent: "b"';
		expect(line(body, "merge")).toEqual([
			"keyword:merge",
			"type:dev",
			"property:id:",
			'string:"m"',
			"property:type:",
			"data:HIGHLIGHT",
		]);
		expect(line(body, "cherry-pick")).toEqual([
			"keyword:cherry-pick",
			"property:id:",
			'string:"m"',
			"property:parent:",
			'string:"b"',
		]);
	});

	test("title and accessibility text are labels", () => {
		const body =
			"  title Release flow\n  accTitle: The flow\n  accDescr {\n    How a release\n    is made\n  }";
		expect(line(body, "title Release")).toEqual([
			"keyword:title",
			"label:Release flow",
		]);
		expect(line(body, "accTitle")).toEqual([
			"keyword:accTitle",
			"label:The flow",
		]);
		expect(line(body, "accDescr")).toEqual(["keyword:accDescr"]);
		expect(line(body, "is made")).toEqual(["label:is made"]);
	});

	test("comments, on a line of their own and after a statement", () => {
		expect(line("  %% a note", "note")).toEqual(["comment:%% a note"]);
		expect(line('  commit id: "a" %% a note', "note")).toEqual([
			"keyword:commit",
			"property:id:",
			'string:"a"',
			"comment:%% a note",
		]);
		expect(line("  title Flow %% a note", "note")).toEqual([
			"keyword:title",
			"label:Flow",
			"comment:%% a note",
		]);
	});

	test("a string that spans lines is a string on each", () => {
		const body = '  commit msg: "one\n    two"';
		expect(line(body, "one")).toEqual([
			"keyword:commit",
			"property:msg:",
			'string:"one',
		]);
		expect(line(body, "two")).toEqual(['string:    two"']);
	});

	test("a line that does not read keeps what was read of it", () => {
		expect(line("  commit id: oops", "oops")).toEqual([
			"keyword:commit",
			"property:id:",
		]);
		expect(line("  push origin", "push")).toEqual([]);
		expect(line("  branch commit", "branch")).toEqual(["keyword:branch"]);
	});

	test("highlighting is the reading parse makes, errors or none", () => {
		// A statement the graph refuses is still read, and marked.
		expect(line("  checkout nowhere", "nowhere")).toEqual([
			"keyword:checkout",
			"type:nowhere",
		]);
	});
});

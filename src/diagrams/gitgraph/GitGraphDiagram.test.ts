/**
 * gitgraph/GitGraphDiagram.test.ts
 *
 * The git graph through the package's API: detection, canonical source,
 * the worked example, and every example in Mermaid's own documentation.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { highlight, parse, render, toPlaintext } from "../../api.ts";
import { findProblems } from "../../diagnostics.ts";
import { clearRegistry, registerDiagram } from "../../registry.ts";
import { assertOk } from "../../testUtils.ts";
import { GitGraphDiagram } from "./GitGraphDiagram.ts";
import type { GitGraphAST } from "./gitGraphTypes.ts";

const here = dirname(fileURLToPath(import.meta.url));
const gitgraph = new GitGraphDiagram();

beforeAll(() => {
	clearRegistry();
	registerDiagram(gitgraph);
});

/** Parse, write back, and parse again: the two ASTs. */
function roundTrip(source: string): [GitGraphAST, GitGraphAST] {
	const ast = assertOk<GitGraphAST>(parse(source));
	return [ast, assertOk<GitGraphAST>(parse(toPlaintext(ast)))];
}

describe("detect()", () => {
	test.each([
		"gitgraph",
		"gitgraph:",
		"gitgraph TB:",
		"   gitgraph LR:",
		"gitgraph commit",
		"gitgraph:commit",
		"gitGraph",
		"gitGraph TB:",
	])("detects %s", (line) => {
		expect(gitgraph.detect(line)).toBe(true);
	});

	test.each(["GitGraph", "gitgraphs", "gitGraphs", "git", "flowchart TD"])(
		"does not detect %s",
		(line) => {
			expect(gitgraph.detect(line)).toBe(false);
		},
	);
});

describe("toPlaintext()", () => {
	test("writes each statement on a line, its options in a fixed order", () => {
		const ast = assertOk<GitGraphAST>(
			parse(`gitgraph TB:
accTitle: The flow
title Release flow
commit tag:"v1" type:REVERSE "First" id:"a"
branch "release 2.0" order:2
commit
switch main
commit id:'c'
merge "release 2.0" type:HIGHLIGHT tag:"t" id:"m"
branch dev
commit id:"d"
checkout "release 2.0"
cherry-pick tag:"picked" parent:"c" id:"m"`),
		);
		expect(toPlaintext(ast)).toBe(`gitgraph TB:
  title Release flow
  accTitle: The flow
  commit id: "a" msg: "First" type: REVERSE tag: "v1"
  branch "release 2.0" order: 2
  commit
  checkout main
  commit id: "c"
  merge "release 2.0" id: "m" type: HIGHLIGHT tag: "t"
  branch dev
  commit id: "d"
  checkout "release 2.0"
  cherry-pick id: "m" parent: "c" tag: "picked"`);
	});

	test("writes only the ids the author wrote", () => {
		const ast = assertOk<GitGraphAST>(
			parse(
				"gitgraph\n  commit\n  branch dev\n  commit\n  checkout main\n  commit\n  merge dev",
			),
		);
		expect(toPlaintext(ast)).toBe(
			"gitgraph\n  commit\n  branch dev\n  commit\n  checkout main\n  commit\n  merge dev",
		);
	});

	test("quotes a branch name that cannot be written bare", () => {
		const names = ["cherry-pick", "42", "0.1.0", "title-case", "two words", ""];
		const source = `gitgraph\n  commit\n${names.map((name) => `  branch ${JSON.stringify(name)}`).join("\n")}`;
		const [ast, again] = roundTrip(source);
		expect(again).toEqual(ast);
		expect(toPlaintext(ast)).toContain('branch "cherry-pick"');
		expect(toPlaintext(ast)).toContain('branch "42"');
	});

	test("writes a string so that it reads back the same", () => {
		const source = String.raw`gitgraph
  commit id: "say \"hi\"" msg: 'it''s' tag: "back\\slash" tag: "tab\there"
  commit msg: "two
lines" tag: ""
  commit id: "100%% #9829; <br> done"`;
		const [ast, again] = roundTrip(source);
		expect(again).toEqual(ast);
		expect(ast.statements[1]).toMatchObject({ message: "two\nlines" });
		expect(toPlaintext(ast)).toContain(String.raw`msg: "two\nlines"`);
	});

	test.each([
		"gitgraph",
		"gitgraph:\n  commit",
		"gitgraph LR:\n  commit",
		"gitgraph BT:\n  commit\n  branch a order: 0\n  commit",
		'gitgraph\n  accDescr {\n    one\n    two\n  }\n  commit id: ""',
		'gitgraph\n  commit id: "a"\n  branch dev\n  commit id: "b"\n  checkout main\n  cherry-pick id: "b" tag: ""',
		'gitgraph\n  commit id: "a"\n  commit id: "a"',
	])("round-trips %j", (source) => {
		const [ast, again] = roundTrip(source);
		expect(again).toEqual(ast);
		expect(toPlaintext(again)).toBe(toPlaintext(ast));
	});
});

describe("through the API", () => {
	test("a front matter title names the graph, unless it names itself", () => {
		const titled = "---\ntitle: From front matter\n---\ngitgraph\n  commit";
		expect(assertOk<GitGraphAST>(parse(titled)).title).toBe(
			"From front matter",
		);
		expect(
			assertOk<GitGraphAST>(parse(`${titled}\n  title Its own`)).title,
		).toBe("Its own");
		const [ast, again] = roundTrip(titled);
		expect(again).toEqual(ast);
	});

	test("front matter config is not read: the defaults apply", () => {
		const source =
			"---\nconfig:\n  gitgraph:\n    mainBranchName: trunk\n---\ngitgraph\n  commit\n  checkout trunk";
		const result = parse(source);
		expect(!result.ok && result.errors).toEqual([
			{
				message: 'Branch "trunk" does not exist: make it with branch trunk.',
				line: 8,
				col: 3,
				severity: "error",
			},
		]);
	});

	test("highlight() marks the front matter and the graph", () => {
		const spans = highlight("---\ntitle: T\n---\ngitgraph\n  commit");
		expect(spans.map((s) => `${s.line} ${s.kind}`)).toEqual([
			"1 directive",
			"2 directive",
			"3 directive",
			"4 keyword",
			"5 keyword",
		]);
	});
});

describe("examples/diagrams/gitgraph.dgrm", () => {
	const source = readFileSync(
		resolve(here, "../../../examples/diagrams/gitgraph.dgrm"),
		"utf8",
	);

	test("parses, with every kind of statement in it", () => {
		const ast = assertOk<GitGraphAST>(parse(source));
		expect(new Set(ast.statements.map((s) => s.kind))).toEqual(
			new Set(["commit", "branch", "checkout", "merge", "cherry-pick"]),
		);
		expect(ast.title).toBe("Release flow");
		expect(ast.accTitle).toBeDefined();
		expect(ast.accDescr).toContain("\n");
	});

	test.each(["LR", "TB", "BT"])("draws %s with nothing overlapping", (to) => {
		const ast = assertOk<GitGraphAST>(
			parse(source.replace("gitgraph LR:", `gitgraph ${to}:`)),
		);
		expect(ast.direction).toBe(to);
		expect(render(ast)).toContain("</svg>");
		expect(findProblems(gitgraph.diagnostics(ast))).toEqual([]);
	});

	test("round-trips", () => {
		const [ast, again] = roundTrip(source);
		expect(again).toEqual(ast);
	});
});

describe("the examples in Mermaid's gitgraph documentation", () => {
	const examples = [
		...readFileSync(
			resolve(here, "fixtures/mermaid-gitgraph.md"),
			"utf8",
		).matchAll(/```mermaid-example\n([\s\S]*?)```/g),
	].map((m) => m[1] ?? "");

	/** The examples that cannot be read without a `config` setting, by
	 * their place in the file, with the setting each needs. */
	const NEEDS_CONFIG = new Map([[15, "gitgraph.mainBranchName"]]);

	test("there are 35", () => {
		expect(examples).toHaveLength(35);
	});

	test("all but the ones that need config parse, draw, highlight, and write back", () => {
		const failed: number[] = [];
		for (const [index, source] of examples.entries()) {
			const result = parse<GitGraphAST>(source);
			if (!result.ok) {
				failed.push(index + 1);
				continue;
			}
			const ast = result.ast;
			expect(result.warnings, `example ${index + 1}`).toBeUndefined();
			expect(render(ast)).toContain("</svg>");
			expect(
				findProblems(gitgraph.diagnostics(ast)),
				`example ${index + 1}`,
			).toEqual([]);
			expect(highlight(source).length).toBeGreaterThan(0);
			expect(assertOk(parse(toPlaintext(ast))), `example ${index + 1}`).toEqual(
				ast,
			);
		}
		expect(failed).toEqual([...NEEDS_CONFIG.keys()]);
	});

	test("the one that renames main fails where it first uses the name", () => {
		const result = parse(examples[14] ?? "");
		expect(!result.ok && result.errors[0]).toMatchObject({
			message:
				'Branch "MetroLine1" does not exist: make it with branch MetroLine1.',
			line: 21,
			col: 9,
		});
	});
});

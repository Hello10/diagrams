/**
 * gitgraph/GitGraphParser.test.ts
 *
 * What the parser reads from Mermaid git graph source: assertions on the
 * AST and on the errors, with `GitGraphParser` on its own.
 */

import { GitGraphParser, isBareBranchName } from "./GitGraphParser.ts";
import type { GitGraphAST, GitStatement } from "./gitGraphTypes.ts";

/** The AST of a source, whole or as far as its errors let it get. */
function parse(source: string): GitGraphAST {
	const result = new GitGraphParser(source).parse();
	const ast = result.ok ? result.ast : result.partialAst;
	if (!ast) throw new Error("no AST");
	return ast;
}

/** The statements of a diagram's body, with unset options left out. */
function body(text: string): GitStatement[] {
	return JSON.parse(JSON.stringify(parse(`gitgraph\n${text}`).statements));
}

/** The errors and warnings a source gives, as `severity line:col message`. */
function problems(source: string): string[] {
	const result = new GitGraphParser(source).parse();
	const list = result.ok ? (result.warnings ?? []) : result.errors;
	return list.map((e) => `${e.severity} ${e.line}:${e.col} ${e.message}`);
}

describe("header", () => {
	test.each([
		["gitgraph", "LR"],
		["gitgraph:", "LR"],
		["gitgraph :", "LR"],
		["gitgraph LR:", "LR"],
		["gitgraph TB:", "TB"],
		["gitgraph BT:", "BT"],
		["gitgraph TB :", "TB"],
		["\n\n   gitgraph BT:", "BT"],
	])("%s runs %s", (header, direction) => {
		const source = `${header}\n  commit`;
		expect(problems(source)).toEqual([]);
		expect(parse(source).direction).toBe(direction);
		expect(parse(source).statements).toHaveLength(1);
	});

	test("statements may follow on the header's line", () => {
		expect(parse('gitgraph commit id: "a"').statements).toHaveLength(1);
		expect(parse("gitgraph:commit\ncommit").statements).toHaveLength(2);
		expect(parse("gitgraph TB: commit").statements).toHaveLength(1);
	});

	test("a direction needs its colon", () => {
		expect(problems("gitgraph TB\n  commit")).toEqual([
			'error 1:12 Expected ":" after TB.',
		]);
	});

	test("RL is not a direction, and a direction is in capitals", () => {
		expect(problems("gitgraph RL:\n  commit")[0]).toMatch(
			/^error 1:10 Unexpected "RL:"/,
		);
		expect(problems("gitgraph tb:\n  commit")[0]).toMatch(
			/^error 1:10 Unexpected "tb:"/,
		);
	});

	test("anything else is not a git graph", () => {
		expect(problems("GitGraph\n  commit")[0]).toBe(
			"error 1:1 A git graph starts with gitgraph.",
		);
		expect(problems("gitgraphs\n  commit")[0]).toBe(
			"error 1:1 A git graph starts with gitgraph.",
		);
	});

	test("gitGraph, as Mermaid has it, is read the same", () => {
		expect(problems("gitGraph TB:\n  commit")).toEqual([]);
		expect(parse("gitGraph TB:\n  commit")).toEqual(
			parse("gitgraph TB:\n  commit"),
		);
	});

	test("an empty graph is a graph", () => {
		expect(problems("gitgraph")).toEqual([]);
		expect(parse("gitgraph")).toEqual({
			type: "gitgraph",
			direction: "LR",
			statements: [],
		});
	});
});

describe("commit", () => {
	test("alone", () => {
		expect(body("commit\n  commit")).toEqual([
			{ kind: "commit" },
			{ kind: "commit" },
		]);
	});

	test("with an id, a type, and tags, in any order", () => {
		expect(
			body('commit id: "Alpha" type: REVERSE tag: "v1" tag: "latest"'),
		).toEqual([
			{ kind: "commit", id: "Alpha", type: "REVERSE", tags: ["v1", "latest"] },
		]);
		expect(body('commit tag:"v1" type:HIGHLIGHT id:"Alpha"')).toEqual([
			{ kind: "commit", id: "Alpha", type: "HIGHLIGHT", tags: ["v1"] },
		]);
	});

	test("with a message, keyed or bare", () => {
		expect(body('commit msg: "Fix it"')).toEqual([
			{ kind: "commit", message: "Fix it" },
		]);
		expect(body('commit "Fix it" id: "a"')).toEqual([
			{ kind: "commit", id: "a", message: "Fix it" },
		]);
	});

	test("an option given twice keeps the last", () => {
		expect(body('commit id: "a" id: "b" type: REVERSE type: NORMAL')).toEqual([
			{ kind: "commit", id: "b", type: "NORMAL" },
		]);
	});

	test("an empty id is kept as written", () => {
		expect(body('commit id: ""')).toEqual([{ kind: "commit", id: "" }]);
	});

	test.each([
		["commit id: Alpha", "error 2:14 Expected a quoted string after id:."],
		["commit tag:", "error 2:14 Expected a quoted string after tag:."],
		[
			"commit type: FANCY",
			"error 2:16 type: is one of NORMAL, REVERSE, HIGHLIGHT.",
		],
		[
			"commit type: normal",
			"error 2:16 type: is one of NORMAL, REVERSE, HIGHLIGHT.",
		],
		[
			"commit order: 2",
			'error 2:10 Unexpected "order:": commit takes id:, a message, tag:, type:.',
		],
		[
			'commit id : "a"',
			'error 2:10 Unexpected "id": commit takes id:, a message, tag:, type:.',
		],
		['commit id: "a', 'error 2:14 This string has no closing ".'],
	])("%s is an error", (statement, problem) => {
		expect(problems(`gitgraph\n  ${statement}\n  commit`)).toEqual([problem]);
	});
});

describe("strings", () => {
	test("take either quote", () => {
		expect(body(`commit id: 'it "works"' tag: "it's"`)).toEqual([
			{ kind: "commit", id: 'it "works"', tags: ["it's"] },
		]);
	});

	test("read a backslash escape as the character it stands for", () => {
		expect(body(String.raw`commit id: "a\"b\\c\nd\te\qf"`)).toEqual([
			{ kind: "commit", id: 'a"b\\c\nd\teqf' },
		]);
	});

	test("may span lines", () => {
		expect(body('commit msg: "one\n  two" id: "a"\n  commit')).toEqual([
			{ kind: "commit", id: "a", message: "one\n  two" },
			{ kind: "commit" },
		]);
	});

	test("keep entity codes and markup as written", () => {
		expect(body('commit id: "a #9829; <br> b"')).toEqual([
			{ kind: "commit", id: "a #9829; <br> b" },
		]);
	});
});

describe("branch, checkout, and switch", () => {
	test("branch makes a branch, with an order or without", () => {
		expect(body("branch develop\n  branch hotfix order: 2")).toEqual([
			{ kind: "branch", name: "develop" },
			{ kind: "branch", name: "hotfix", order: 2 },
		]);
		expect(body("branch a order:0")).toEqual([
			{ kind: "branch", name: "a", order: 0 },
		]);
	});

	test("checkout and switch are one statement", () => {
		expect(body("branch dev\n  checkout main\n  switch dev")).toEqual([
			{ kind: "branch", name: "dev" },
			{ kind: "checkout", branch: "main" },
			{ kind: "checkout", branch: "dev" },
		]);
	});

	test.each([
		"azAZ_-./test",
		"1.0.1",
		"branch01",
		"checkout02",
		"cherry-pick03",
		"branch/example-branch",
		"merge/test_merge",
		"A",
		"v1-rc",
		"FORK-v1.0-MDR",
		"__proto__",
		"trailing-",
	])("%s is a name written bare", (name) => {
		expect(problems(`gitgraph\n  branch ${name}`)).toEqual([]);
		expect(body(`branch ${name}`)).toEqual([{ kind: "branch", name }]);
		expect(isBareBranchName(name)).toBe(true);
	});

	test("a name in quotes may be anything", () => {
		expect(
			body(
				'branch "cherry-pick"\n  branch "release 2.0"\n  checkout "cherry-pick"',
			),
		).toEqual([
			{ kind: "branch", name: "cherry-pick" },
			{ kind: "branch", name: "release 2.0" },
			{ kind: "checkout", branch: "cherry-pick" },
		]);
	});

	test.each([
		[
			"branch",
			'"branch" is a keyword: as a branch name it is written in quotes.',
		],
		[
			"cherry-pick",
			'"cherry-pick" is a keyword: as a branch name it is written in quotes.',
		],
		[
			"HIGHLIGHT",
			'"HIGHLIGHT" is a keyword: as a branch name it is written in quotes.',
		],
		["LR", '"LR" is a keyword: as a branch name it is written in quotes.'],
		[
			"gitgraph",
			'"gitgraph" is a keyword: as a branch name it is written in quotes.',
		],
		["42", '"42" starts as a number: write the name in quotes.'],
		[
			"2024-release",
			'"2024-release" starts as a number: write the name in quotes.',
		],
		["0.1.0", '"0.1.0" starts as a number: write the name in quotes.'],
		["title-case", '"title-case" starts as a title: write the name in quotes.'],
	])("%s is not a name written bare", (name, message) => {
		expect(problems(`gitgraph\n  commit\n  branch ${name}`)).toEqual([
			`error 3:10 ${message}`,
		]);
		expect(isBareBranchName(name)).toBe(false);
	});

	test.each([
		[
			"branch",
			"error 2:9 Expected a branch name after branch, not end of line.",
		],
		[
			"checkout",
			"error 2:11 Expected a branch name after checkout, not end of line.",
		],
		["branch feature#1", 'error 2:17 Unexpected "#1": branch takes order:.'],
		["branch dev order: x", "error 2:21 order: takes a whole number."],
		["branch dev order: 1.5", "error 2:21 order: takes a whole number."],
		["branch dev order: 007", "error 2:21 order: takes a whole number."],
		[
			"branch dev order: 1 order: 2",
			'error 2:23 Unexpected "order:": branch takes nothing more.',
		],
		['branch dev id: "a"', 'error 2:14 Unexpected "id:": branch takes order:.'],
		[
			"checkout main dev",
			'error 2:17 Unexpected "dev": checkout takes nothing more.',
		],
		[
			"switch main order: 1",
			'error 2:15 Unexpected "order:": switch takes nothing more.',
		],
	])("%s is an error", (statement, problem) => {
		expect(problems(`gitgraph\n  ${statement}`)).toEqual([problem]);
	});
});

describe("merge and cherry-pick", () => {
	test("merge names a branch, with an id, tags, and a type", () => {
		expect(
			body(
				'commit\n  branch dev\n  commit\n  checkout main\n  commit\n  merge dev id: "m" tag: "v1" tag: "v2" type: REVERSE',
			).at(-1),
		).toEqual({
			kind: "merge",
			branch: "dev",
			id: "m",
			tags: ["v1", "v2"],
			type: "REVERSE",
		});
	});

	test("cherry-pick names a commit, with a parent and tags", () => {
		expect(body('cherry-pick id: "a" parent: "b" tag: "c"')).toEqual([
			{ kind: "cherry-pick", id: "a", parent: "b", tags: ["c"] },
		]);
		expect(body('cherry-pick tag:"" id:"a"')).toEqual([
			{ kind: "cherry-pick", id: "a", tags: [""] },
		]);
	});

	test.each([
		[
			'merge dev msg: "x"',
			'error 2:14 Unexpected "msg:": merge takes id:, tag:, type:.',
		],
		[
			'merge dev "x"',
			'error 2:14 Unexpected ""x"": merge takes id:, tag:, type:.',
		],
		[
			"cherry-pick abc",
			'error 2:16 Unexpected "abc": cherry-pick takes id:, tag:, parent:.',
		],
		[
			"cherry-pick type: NORMAL",
			'error 2:16 Unexpected "type:": cherry-pick takes id:, tag:, parent:.',
		],
	])("%s is an error", (statement, problem) => {
		expect(problems(`gitgraph\n   ${statement}`)).toEqual([problem]);
	});
});

describe("title and accessibility", () => {
	test("title, accTitle, and accDescr", () => {
		const ast = parse(
			"gitgraph\n  title Release flow\n  accTitle: The flow\n  accDescr: How a release is made\n  commit",
		);
		expect(ast.title).toBe("Release flow");
		expect(ast.accTitle).toBe("The flow");
		expect(ast.accDescr).toBe("How a release is made");
		expect(ast.statements).toHaveLength(1);
	});

	test("a description of several lines", () => {
		const source =
			"gitgraph:\n  accDescr {\n    This is a description\n    using multiple lines\n  }\n  commit";
		expect(problems(source)).toEqual([]);
		expect(parse(source).accDescr).toBe(
			"This is a description\nusing multiple lines",
		);
	});

	test("a title alone is no title, and a comment ends one", () => {
		expect(parse("gitgraph\n  title\n  commit").title).toBeUndefined();
		expect(parse("gitgraph\n  title Flow %% not this").title).toBe("Flow");
	});

	test("a word that starts with title is not a statement", () => {
		expect(problems("gitgraph\n  titles of things")[0]).toMatch(
			/^error 2:3 Unexpected "titles"/,
		);
	});
});

describe("comments and layout", () => {
	test("a comment takes a line of its own or ends one", () => {
		const source =
			'gitgraph %% header\n  %% a whole line\n  commit id: "a" %% after a statement\n  branch dev %% and here\n  commit %%';
		expect(problems(source)).toEqual([]);
		expect(parse(source).statements).toEqual([
			{ kind: "commit", id: "a" },
			{ kind: "branch", name: "dev" },
			{ kind: "commit" },
		]);
	});

	test("%% inside a string is text", () => {
		expect(body('commit id: "100%% done"')).toEqual([
			{ kind: "commit", id: "100%% done" },
		]);
	});

	test("Windows line endings and tabs", () => {
		const source =
			'gitgraph\r\n\tcommit id: "a"\r\n\tbranch dev\r\n\tcommit\r\n';
		expect(problems(source)).toEqual([]);
		expect(parse(source).statements).toHaveLength(3);
	});

	test("a directive is not a statement", () => {
		const source =
			"%%{init: { 'theme': 'base' } }%%\ngitgraph\n  commit\n  %%{init: {}}%%\n  commit";
		expect(problems(source)).toEqual([]);
		expect(parse(source).statements).toHaveLength(2);
	});
});

describe("errors", () => {
	test("what is not a statement is an error where it stands", () => {
		expect(
			problems(
				"gitgraph\n  commit\n  push origin\n  commit\n  Commit\n  commit-x",
			),
		).toEqual([
			'error 3:3 Unexpected "push": a statement is commit, branch, checkout, switch, merge, or cherry-pick.',
			'error 5:3 Unexpected "Commit": a statement is commit, branch, checkout, switch, merge, or cherry-pick.',
			'error 6:3 Unexpected "commit-x": a statement is commit, branch, checkout, switch, merge, or cherry-pick.',
		]);
	});

	test("the statements that read are kept beside the errors", () => {
		const result = new GitGraphParser(
			'gitgraph\n  commit id: "a"\n  nonsense\n  commit id: "b"',
		).parse();
		expect(result.ok).toBe(false);
		expect(!result.ok && result.partialAst?.statements).toEqual([
			{ kind: "commit", id: "a" },
			{ kind: "commit", id: "b" },
		]);
	});

	test("what the statements do wrong is an error at its statement", () => {
		const source = [
			"gitgraph",
			'  commit id: "a"',
			"  branch dev",
			'    commit id: "b"',
			"  checkout nowhere",
			"  branch dev",
			"  merge dev",
			"  checkout main",
			'  merge dev id: "a"',
			'  cherry-pick id: "x"',
			'  cherry-pick id: "a"',
		].join("\n");
		expect(problems(source)).toEqual([
			'error 5:3 Branch "nowhere" does not exist: make it with branch nowhere.',
			'error 6:3 Branch "dev" already exists: use checkout dev, or another name.',
			"error 7:3 Cannot merge dev into itself.",
			'error 9:3 A commit with the id "a" already exists: a merge needs an id of its own.',
			'error 10:3 No commit has the id "x".',
			'error 11:3 The commit "a" is already on main.',
		]);
	});

	test("a commit id used twice is a warning, and the graph still parses", () => {
		const result = new GitGraphParser(
			'gitgraph\n  commit id: "a"\n  commit\n  commit id: "a"',
		).parse();
		expect(result.ok).toBe(true);
		expect(result.ok && result.warnings).toEqual([
			{
				message:
					'A commit with the id "a" already exists: this one takes its place.',
				line: 4,
				col: 3,
				severity: "warning",
			},
		]);
	});

	test("what the statements do is judged once the source reads", () => {
		expect(problems("gitgraph\n  branch dev order: x\n  checkout dev")).toEqual(
			["error 2:21 order: takes a whole number."],
		);
	});

	test("nothing throws, whatever the source", () => {
		const sources = [
			"",
			"\n\n",
			"gitgraph\n  commit id:",
			'gitgraph\n  commit "',
			"gitgraph\n  branch 'x",
			"gitgraph TB",
			"gitgraph\n  accDescr {\n  never closed",
			"gitgraph\n  merge\n  cherry-pick\n  checkout\n  switch\n  branch",
			'gitgraph\n  commit id: "a" \\',
			"gitgraph\n  }{][)(*&^%$#@!",
			"commit\ncommit",
		];
		for (const source of sources) {
			const parser = new GitGraphParser(source);
			expect(() => parser.parse()).not.toThrow();
			expect(() => parser.highlight()).not.toThrow();
		}
	});
});

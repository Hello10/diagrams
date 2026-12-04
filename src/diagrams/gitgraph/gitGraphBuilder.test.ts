/**
 * gitgraph/gitGraphBuilder.test.ts
 *
 * The commit graph a git graph's statements make, and what it refuses:
 * `buildGitGraph` on statements written out as an AST.
 */

import { buildGitGraph, type GitGraph, sequenceId } from "./gitGraphBuilder.ts";
import type { GitGraphAST, GitStatement } from "./gitGraphTypes.ts";

const commit = (id?: string, more: object = {}): GitStatement => ({
	kind: "commit",
	id,
	...more,
});
const branch = (name: string, order?: number): GitStatement => ({
	kind: "branch",
	name,
	order,
});
const checkout = (name: string): GitStatement => ({
	kind: "checkout",
	branch: name,
});
const merge = (name: string, more: object = {}): GitStatement => ({
	kind: "merge",
	branch: name,
	...more,
});
const pick = (id?: string, more: object = {}): GitStatement => ({
	kind: "cherry-pick",
	id,
	...more,
});

function build(...statements: GitStatement[]): GitGraph {
	const ast: GitGraphAST = { type: "gitgraph", direction: "LR", statements };
	return buildGitGraph(ast);
}

/** Each commit as `id@branch<-parent,parent`. */
function history(graph: GitGraph): string[] {
	return graph.commits.map(
		(c) => `${c.id}@${c.branch}<-${c.parents.join(",")}`,
	);
}

/** Each problem as `statement severity: message`. */
function problems(graph: GitGraph): string[] {
	return graph.problems.map(
		(p) => `${p.statement} ${p.severity}: ${p.message}`,
	);
}

describe("commits", () => {
	test("go on main, each after the last", () => {
		const graph = build(commit("a"), commit("b"), commit("c"));
		expect(history(graph)).toEqual(["a@main<-", "b@main<-a", "c@main<-b"]);
		expect(graph.commits.map((c) => c.seq)).toEqual([0, 1, 2]);
		expect(graph.problems).toEqual([]);
	});

	test("carry their type, tags, and message", () => {
		const [c] = build(
			commit("a", { type: "REVERSE", tags: ["v1", "v2"], message: "Undo" }),
		).commits;
		expect(c).toMatchObject({
			made: "commit",
			symbol: "REVERSE",
			label: "a",
			tags: ["v1", "v2"],
			message: "Undo",
		});
	});

	test("are NORMAL unless they say, and an empty tag is no tag", () => {
		const [c] = build(commit("a", { tags: [""] })).commits;
		expect(c).toMatchObject({ symbol: "NORMAL", tags: [] });
		expect(c?.message).toBeUndefined();
	});

	test("without an id get one from their place in the sequence", () => {
		const first = build(commit(), commit("b"), commit(), commit(""));
		const again = build(commit(), commit("b"), commit(), commit(""));
		const ids = first.commits.map((c) => c.id);
		expect(ids).toEqual([sequenceId(0), "b", sequenceId(2), sequenceId(3)]);
		expect(again.commits.map((c) => c.id)).toEqual(ids);
		// The id is drawn, as a written one is.
		expect(first.commits[0]?.label).toBe(sequenceId(0));
	});

	test("sequence ids are seven hex digits, each place its own", () => {
		const ids = Array.from({ length: 5000 }, (_, seq) => sequenceId(seq));
		expect(ids.every((id) => /^[0-9a-f]{7}$/.test(id))).toBe(true);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("a second commit with an id replaces the first, with a warning", () => {
		const graph = build(commit("a"), commit("b"), commit("a"));
		expect(history(graph)).toEqual(["b@main<-a", "a@main<-b"]);
		expect(graph.commits.map((c) => c.seq)).toEqual([1, 2]);
		expect(problems(graph)).toEqual([
			'2 warning: A commit with the id "a" already exists: this one takes its place.',
		]);
	});
});

describe("branches", () => {
	test("a branch starts at the current commit and becomes current", () => {
		const graph = build(commit("a"), branch("dev"), commit("b"));
		expect(history(graph)).toEqual(["a@main<-", "b@dev<-a"]);
		expect(graph.branches.map((b) => b.name)).toEqual(["main", "dev"]);
	});

	test("a branch made before any commit starts a history of its own", () => {
		const graph = build(
			branch("dev"),
			commit("a"),
			checkout("main"),
			commit("b"),
		);
		expect(history(graph)).toEqual(["a@dev<-", "b@main<-"]);
	});

	test("checkout goes back to a branch's head", () => {
		const graph = build(
			commit("a"),
			branch("dev"),
			commit("b"),
			checkout("main"),
			commit("c"),
			checkout("dev"),
			commit("d"),
		);
		expect(history(graph)).toEqual([
			"a@main<-",
			"b@dev<-a",
			"c@main<-a",
			"d@dev<-b",
		]);
	});

	test("lanes run in order of `order`, then as the branches were made", () => {
		const graph = build(
			commit(),
			branch("test1", 3),
			branch("test2"),
			branch("test3", 1),
			branch("test4"),
		);
		expect(graph.branches).toEqual([
			{ name: "main", order: 0 },
			{ name: "test2", order: 0 },
			{ name: "test4", order: 0 },
			{ name: "test3", order: 1 },
			{ name: "test1", order: 3 },
		]);
	});

	test("a branch that exists cannot be made again", () => {
		const graph = build(commit(), branch("dev"), branch("main"), branch("dev"));
		expect(problems(graph)).toEqual([
			'2 error: Branch "main" already exists: use checkout main, or another name.',
			'3 error: Branch "dev" already exists: use checkout dev, or another name.',
		]);
		expect(graph.branches.map((b) => b.name)).toEqual(["main", "dev"]);
	});

	test("a branch that does not exist cannot be checked out", () => {
		const graph = build(commit("a"), checkout("dev"), commit("b"));
		expect(problems(graph)).toEqual([
			'1 error: Branch "dev" does not exist: make it with branch dev.',
		]);
		// The statements after it run all the same, where they were.
		expect(history(graph)).toEqual(["a@main<-", "b@main<-a"]);
	});

	test("names that are properties of every object are names like any other", () => {
		for (const name of ["__proto__", "constructor"]) {
			const graph = build(
				commit(name),
				branch(name),
				commit("b"),
				checkout("main"),
				merge(name),
			);
			expect(graph.problems).toEqual([]);
			expect(graph.commits).toHaveLength(3);
			expect(graph.branches[1]?.name).toBe(name);
		}
	});
});

describe("merges", () => {
	const forked = [
		commit("a"),
		branch("dev"),
		commit("b"),
		checkout("main"),
		commit("c"),
	];

	test("a merge joins the current head with the other branch's", () => {
		const graph = build(...forked, merge("dev"), commit("d"));
		const merged = graph.commits[3];
		expect(merged).toMatchObject({
			made: "merge",
			symbol: "MERGE",
			branch: "main",
			parents: ["c", "b"],
			id: sequenceId(3),
			tags: [],
		});
		// With no id of its own it has nothing to draw beside it.
		expect(merged?.label).toBeUndefined();
		expect(graph.commits[4]?.parents).toEqual([sequenceId(3)]);
	});

	test("a merge takes an id, tags, and a type to be drawn as", () => {
		const graph = build(
			...forked,
			merge("dev", { id: "m", tags: ["v1"], type: "HIGHLIGHT" }),
		);
		expect(graph.commits[3]).toMatchObject({
			id: "m",
			label: "m",
			made: "merge",
			symbol: "HIGHLIGHT",
			tags: ["v1"],
		});
	});

	test.each([
		[
			"a branch into itself",
			[commit(), branch("dev"), merge("dev")],
			"2 error: Cannot merge dev into itself.",
		],
		[
			"into a branch whose head was made on the other",
			[commit(), branch("dev"), merge("main")],
			"2 error: Cannot merge main into dev: the head of dev is a commit made on main.",
		],
		[
			"into a branch with no commits",
			[merge("dev")],
			"0 error: Cannot merge into main: it has no commits.",
		],
		[
			"a branch that does not exist",
			[commit(), merge("dev")],
			'1 error: Branch "dev" does not exist.',
		],
		[
			"a branch with no commits",
			[branch("dev"), checkout("main"), commit(), merge("dev")],
			"3 error: Cannot merge dev: it has no commits.",
		],
		[
			"a branch with the same head",
			[commit(), branch("a"), branch("b"), merge("a")],
			"3 error: Cannot merge a into b: both have the same head.",
		],
		[
			"with an id a commit has",
			[...forked, merge("dev", { id: "a" })],
			'5 error: A commit with the id "a" already exists: a merge needs an id of its own.',
		],
	])("cannot merge %s", (_, statements, problem) => {
		const graph = build(...statements);
		expect(problems(graph)).toEqual([problem]);
		expect(graph.commits.some((c) => c.made === "merge")).toBe(false);
	});

	test("a branch with nothing of its own can be merged into another", () => {
		// dev's head is main's first commit: Mermaid merges it all the same.
		const graph = build(
			commit("a"),
			branch("dev"),
			checkout("main"),
			commit("b"),
			merge("dev", { id: "m" }),
		);
		expect(graph.problems).toEqual([]);
		expect(graph.commits[2]?.parents).toEqual(["b", "a"]);
	});
});

describe("cherry-picks", () => {
	const forked = [commit("a"), branch("dev"), commit("b"), checkout("main")];
	const merged = [
		commit("zero"),
		branch("feature"),
		branch("release"),
		checkout("feature"),
		commit("a"),
		commit("b"),
		checkout("main"),
		merge("feature", { id: "m" }),
		checkout("release"),
		commit("c"),
	];

	test("a pick follows the current head and the commit it copies", () => {
		const graph = build(...forked, pick("b"));
		expect(graph.commits[2]).toMatchObject({
			made: "cherry-pick",
			symbol: "CHERRY_PICK",
			branch: "main",
			parents: ["a", "b"],
			tags: ["cherry-pick:b"],
		});
		expect(graph.commits[2]?.label).toBeUndefined();
	});

	test("a pick takes tags of its own, and one empty tag leaves it bare", () => {
		expect(
			build(...forked, pick("b", { tags: ["mine"] })).commits[2]?.tags,
		).toEqual(["mine"]);
		expect(
			build(...forked, pick("b", { tags: [""] })).commits[2]?.tags,
		).toEqual([]);
	});

	test("a merge commit is picked along one of its parents", () => {
		const graph = build(...merged, pick("m", { parent: "b" }));
		expect(graph.problems).toEqual([]);
		expect(graph.commits[5]).toMatchObject({
			branch: "release",
			parents: ["c", "m"],
			tags: ["cherry-pick:m|parent:b"],
		});
	});

	test.each([
		[
			"with no id",
			[...forked, pick()],
			'4 error: cherry-pick needs the commit to pick: id: "…".',
		],
		[
			"a commit that does not exist",
			[...forked, pick("x")],
			'4 error: No commit has the id "x".',
		],
		[
			"along a parent the commit does not have",
			[...merged, pick("m", { parent: "a" })],
			'10 error: "a" is not a parent of the commit "m".',
		],
		[
			"a merge commit without saying which parent",
			[...merged, pick("m")],
			'10 error: "m" is a merge commit: say which of its parents the pick follows with parent: "…".',
		],
		[
			"a commit of the current branch",
			[...forked, commit("c"), pick("c")],
			'5 error: The commit "c" is already on main.',
		],
		[
			"onto a branch with no commits",
			[branch("dev"), commit("a"), checkout("main"), pick("a")],
			"3 error: Cannot cherry-pick onto main: it has no commits.",
		],
	])("cannot pick %s", (_, statements, problem) => {
		const graph = build(...statements);
		expect(problems(graph)).toEqual([problem]);
		expect(graph.commits.some((c) => c.made === "cherry-pick")).toBe(false);
	});
});

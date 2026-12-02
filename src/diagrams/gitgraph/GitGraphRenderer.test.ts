/**
 * gitgraph/GitGraphRenderer.test.ts
 *
 * What is drawn for a git graph: the SVG, and the geometry behind it.
 */

import { findProblems } from "../../diagnostics.ts";
import type { Rect } from "../../geometry.ts";
import { COLOR_EDGE_DASHED, COLOR_SERIES } from "../../style.ts";
import { sequenceId } from "./gitGraphBuilder.ts";
import { GitGraphParser } from "./GitGraphParser.ts";
import { GitGraphRenderer } from "./GitGraphRenderer.ts";

const [BLUE, ORANGE, GREEN] = COLOR_SERIES;

function renderer(source: string): GitGraphRenderer {
	const result = new GitGraphParser(source).parse();
	const ast = result.ok ? result.ast : result.partialAst;
	if (!ast) throw new Error("no AST");
	return new GitGraphRenderer(ast);
}

function svg(source: string): string {
	return renderer(source).render();
}

/** Where a commit's symbol or a branch's label was drawn. */
function box(drawn: GitGraphRenderer, id: string): Rect {
	const found = drawn.diagnostics().boxes.find((b) => b.id === id);
	if (!found) throw new Error(`nothing drawn for ${id}`);
	return found.rect;
}

/** The `<g>` of the commit whose id is drawn as `label`. */
function commitGroup(drawing: string, label: string): string {
	const group = drawing
		.split("\n")
		.find(
			(line) => line.startsWith("<g>") && line.includes(`>${label}</text>`),
		);
	if (!group) throw new Error(`no commit labelled ${label}`);
	return group;
}

/** The shapes of that commit's symbol, in the order drawn. */
function symbolShapes(drawing: string, label: string): string {
	const symbol = commitGroup(drawing, label).split(/<text|<polygon/)[0] ?? "";
	return [...symbol.matchAll(/<(circle|rect|path)/g)]
		.map((m) => m[1])
		.join(" ");
}

function size(drawing: string): { width: number; height: number } {
	const m = /<svg[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(drawing);
	return { width: Number(m?.[1]), height: Number(m?.[2]) };
}

const FLOW = `
  commit id: "a"
  branch develop
  commit id: "b"
  checkout main
  commit id: "c"
  merge develop
  commit id: "d"`;

const BUSY = `
  commit id: "ZERO" tag: "v1" tag: "stable" tag: "lts"
  branch develop
  branch release order: 3
  commit id: "A" msg: "On release"
  checkout main
  commit id: "ONE" type: HIGHLIGHT
  checkout develop
  commit id: "B" type: REVERSE
  commit id: "a much longer commit id than most"
  checkout main
  merge develop id: "MERGE" tag: "merged"
  commit id: "TWO"
  checkout release
  cherry-pick id: "MERGE" parent: "B"
  commit id: "THREE"
  cherry-pick id: "B"
  checkout develop
  commit id: "C"
  branch "a long branch name" order: 1
  commit
  checkout release
  cherry-pick id: "ONE" tag: ""
  merge main`;

describe("branches", () => {
	test("each has a label in its color, in lane order", () => {
		const drawn = renderer(`gitGraph${FLOW}`);
		const out = drawn.render();
		expect(out).toContain(`fill="${BLUE}"/><text`);
		expect(out).toMatch(new RegExp(`fill="${BLUE}"/><text[^>]*>main</text>`));
		expect(out).toMatch(
			new RegExp(`fill="${ORANGE}"/><text[^>]*>develop</text>`),
		);
		expect(box(drawn, "branch main").y).toBeLessThan(
			box(drawn, "branch develop").y,
		);
	});

	test("a branch with no commits has its lane all the same", () => {
		const drawn = renderer("gitGraph\n  commit\n  branch a\n  branch b");
		expect(drawn.diagnostics().boxes.map((b) => b.id)).toEqual([
			"branch main",
			"branch a",
			"branch b",
			`commit ${sequenceId(0)}`,
		]);
	});

	test("the name is never written in the branch's color", () => {
		const out = svg(`gitGraph${BUSY}`);
		for (const color of COLOR_SERIES) {
			expect(out).not.toMatch(new RegExp(`<text[^>]* fill="${color}"`));
		}
	});

	test("a name of two lines is drawn on two", () => {
		const out = svg('gitGraph\n  commit\n  branch "one\\ntwo"');
		expect(out).toMatch(/<tspan[^>]*>one<\/tspan><tspan[^>]*>two<\/tspan>/);
	});

	test("order: moves a lane", () => {
		const drawn = renderer(
			"gitGraph\n  commit\n  branch late order: 2\n  branch early order: 1",
		);
		expect(box(drawn, "branch early").y).toBeLessThan(
			box(drawn, "branch late").y,
		);
	});
});

describe("commits", () => {
	test("are in sequence along the graph, each on its branch's lane", () => {
		const drawn = renderer(`gitGraph${FLOW}`);
		const xs = ["a", "b", "c", sequenceId(3), "d"].map(
			(id) => box(drawn, `commit ${id}`).x,
		);
		expect(xs).toEqual([...xs].sort((p, q) => p - q));
		expect(new Set(xs).size).toBe(5);
		expect(box(drawn, "commit a").y).toBe(box(drawn, "commit c").y);
		expect(box(drawn, "commit b").y).toBeGreaterThan(box(drawn, "commit a").y);
	});

	test("each type has a shape of its own", () => {
		const out = svg(
			'gitGraph\n  commit id: "n"\n  commit id: "r" type: REVERSE\n  commit id: "h" type: HIGHLIGHT',
		);
		expect(symbolShapes(out, "n")).toBe("circle");
		expect(symbolShapes(out, "r")).toBe("circle path");
		expect(symbolShapes(out, "h")).toBe("rect rect");
	});

	test("a merge is a ringed disc, and a cherry-pick a disc with cherries", () => {
		const out = svg(
			'gitGraph\n  commit id: "a"\n  branch dev\n  commit id: "b"\n  checkout main\n  commit id: "c"\n  merge dev id: "m"\n  checkout dev\n  cherry-pick id: "c" tag: "pick"',
		);
		expect(symbolShapes(out, "m")).toBe("circle circle");
		expect(symbolShapes(out, "pick")).toBe("circle path circle circle");
	});

	test("a merge with a type is drawn as a commit of that type", () => {
		const out = svg(
			'gitGraph\n  commit\n  branch dev\n  commit\n  checkout main\n  commit\n  merge dev id: "m" type: REVERSE',
		);
		expect(symbolShapes(out, "m")).toBe("circle path");
	});

	test("a commit is in its branch's color", () => {
		const out = svg(`gitGraph${FLOW}`);
		expect(commitGroup(out, "a")).toContain(`fill="${BLUE}"`);
		expect(commitGroup(out, "b")).toContain(`fill="${ORANGE}"`);
	});

	test("ids are drawn, written or not; a merge's only when written", () => {
		const out = svg(`gitGraph\n  commit${FLOW}`);
		expect(out).toContain(`>${sequenceId(0)}</text>`);
		expect(out).toContain(">a</text>");
		// The merge is the fifth commit, and has no id of its own.
		expect(out).not.toContain(sequenceId(4));
	});

	test("a message is the commit's tooltip", () => {
		const out = svg('gitGraph\n  commit id: "a" msg: "Fix <it>"');
		expect(commitGroup(out, "a")).toContain("<g><title>Fix &lt;it&gt;</title>");
	});

	test("text is escaped, and entity codes are their characters", () => {
		const out = svg(
			'gitGraph\n  commit id: "a<b> & c" tag: "#9829; <i>"\n  branch "x<y"',
		);
		expect(out).toContain(">a&lt;b&gt; &amp; c</text>");
		expect(out).toContain(">♥ &lt;i&gt;</text>");
		expect(out).toContain(">x&lt;y</text>");
	});
});

describe("tags", () => {
	test("each is a tag shape with its text", () => {
		const out = svg('gitGraph\n  commit id: "a" tag: "v1" tag: "v2"');
		const group = commitGroup(out, "a");
		expect(group.match(/<polygon/g)).toHaveLength(2);
		expect(group).toContain(">v1</text>");
		expect(group).toContain(">v2</text>");
	});

	test("several on one commit are stacked in the order written", () => {
		const labels = renderer(
			'gitGraph\n  commit id: "a" tag: "v1" tag: "v2" tag: "v3"',
		).diagnostics().labels;
		const y = (text: string) =>
			labels.find((l) => l.text === text)?.rect.y ?? 0;
		expect(y("v1")).toBeLessThan(y("v2"));
		expect(y("v2")).toBeLessThan(y("v3"));
		expect(y("v3")).toBeLessThan(y("a"));
	});

	test("a cherry-pick says what it picked, unless it has tags of its own", () => {
		const picked = (tag: string) =>
			svg(
				`gitGraph\n  commit id: "a"\n  branch dev\n  commit id: "b"\n  checkout main\n  cherry-pick id: "b"${tag}`,
			);
		expect(picked("")).toContain(">cherry-pick:b</text>");
		expect(picked(' tag: "mine"')).toContain(">mine</text>");
		expect(picked(' tag: "mine"')).not.toContain("cherry-pick:b");
		expect(picked(' tag: ""')).not.toContain("<polygon");
	});
});

describe("lines", () => {
	const paths = (out: string) =>
		[
			...out.matchAll(/<path d="([^"]*)" fill="none" stroke="([^"]*)"[^>]*>/g),
		].map((m) => ({ d: m[1] ?? "", stroke: m[2] ?? "", whole: m[0] }));

	test("a branch leaves in its own color, and a merge arrives in the color it brings", () => {
		const drawn = paths(svg(`gitGraph${FLOW}`));
		// a→c, c→merge, merge→d on main; a→b and b→merge for develop.
		expect(drawn.filter((p) => p.stroke === BLUE)).toHaveLength(3);
		expect(drawn.filter((p) => p.stroke === ORANGE)).toHaveLength(2);
	});

	test("a line between lanes curves; one along a lane is straight", () => {
		const drawn = paths(svg(`gitGraph${FLOW}`));
		for (const path of drawn) {
			expect(path.d.includes("Q")).toBe(path.stroke === ORANGE);
		}
	});

	test("a cherry-pick's line to what it picked is dashed", () => {
		const out = svg(
			'gitGraph\n  commit id: "a"\n  branch dev\n  commit id: "b"\n  checkout main\n  cherry-pick id: "b"',
		);
		const dashed = paths(out).filter((p) => p.stroke === COLOR_EDGE_DASHED);
		expect(dashed).toHaveLength(1);
		expect(dashed[0]?.whole).toContain("stroke-dasharray");
	});

	test("every lane has a guide in its color from its label on", () => {
		const out = svg("gitGraph\n  commit\n  branch a\n  branch b");
		expect(out.match(/<line [^>]*stroke-dasharray/g)).toHaveLength(3);
		expect(out).toMatch(new RegExp(`<line [^>]*stroke="${GREEN}"`));
	});
});

describe("orientation", () => {
	const straight = "\n  commit\n  commit\n  commit\n  commit\n  commit";

	test("left to right by default", () => {
		const { width, height } = size(svg(`gitGraph${straight}`));
		expect(width).toBeGreaterThan(height * 2);
		expect(svg(`gitGraph LR:${straight}`)).toBe(svg(`gitGraph${straight}`));
	});

	test("TB runs down the page, with the branches side by side", () => {
		const drawn = renderer(`gitGraph TB:${FLOW}`);
		const { width, height } = size(drawn.render());
		expect(height).toBeGreaterThan(width);
		expect(box(drawn, "commit a").y).toBeLessThan(box(drawn, "commit d").y);
		expect(box(drawn, "branch main").y).toBeLessThan(box(drawn, "commit a").y);
		expect(box(drawn, "branch main").x).toBeLessThan(
			box(drawn, "branch develop").x,
		);
	});

	test("BT runs up the page, from the branch labels at its foot", () => {
		const drawn = renderer(`gitGraph BT:${FLOW}`);
		expect(size(drawn.render())).toEqual(size(svg(`gitGraph TB:${FLOW}`)));
		expect(box(drawn, "commit a").y).toBeGreaterThan(box(drawn, "commit d").y);
		expect(box(drawn, "branch main").y).toBeGreaterThan(
			box(drawn, "commit a").y,
		);
	});
});

describe("the whole drawing", () => {
	test("the title is drawn, and the accessible name and description are the SVG's", () => {
		const out = svg(
			'gitGraph\n  title Release flow\n  accTitle: The flow\n  accDescr: How a release is made\n  commit id: "a"',
		);
		expect(out).toContain(">Release flow</text>");
		expect(out).toContain('role="img"><title>The flow</title>');
		expect(out).toContain("<desc>How a release is made</desc>");
	});

	test("a long title widens the drawing to fit it", () => {
		const title = "A title a good deal wider than the one commit under it";
		const { width } = size(svg(`gitGraph\n  title ${title}\n  commit`));
		expect(width).toBeGreaterThan(title.length * 7);
	});

	test("the same source draws the same picture", () => {
		expect(svg(`gitGraph${BUSY}`)).toBe(svg(`gitGraph${BUSY}`));
	});

	test("an empty graph is main's lane", () => {
		const out = svg("gitGraph");
		expect(out).toContain(">main</text>");
		expect(out).not.toContain("<g>");
	});

	test.each(["LR", "TB", "BT"])(
		"%s: no text meets other text, and no line runs through a commit or a label",
		(direction) => {
			for (const body of [FLOW, BUSY]) {
				const drawn = renderer(`gitGraph ${direction}:${body}`);
				expect(drawn.diagnostics().segments.length).toBeGreaterThan(0);
				expect(findProblems(drawn.diagnostics())).toEqual([]);
			}
		},
	);

	test.each(["LR", "TB", "BT"])(
		"%s: everything drawn is inside the drawing",
		(direction) => {
			const drawn = renderer(`gitGraph ${direction}:${BUSY}`);
			const { width, height } = size(drawn.render());
			const { boxes, labels, segments } = drawn.diagnostics();
			for (const { rect } of [...boxes, ...labels]) {
				expect(rect.x).toBeGreaterThanOrEqual(0);
				expect(rect.y).toBeGreaterThanOrEqual(0);
				expect(rect.x + rect.w).toBeLessThanOrEqual(width);
				expect(rect.y + rect.h).toBeLessThanOrEqual(height);
			}
			for (const point of segments.flatMap((s) => [s.a, s.b])) {
				expect(point.x).toBeGreaterThanOrEqual(0);
				expect(point.x).toBeLessThanOrEqual(width);
				expect(point.y).toBeGreaterThanOrEqual(0);
				expect(point.y).toBeLessThanOrEqual(height);
			}
		},
	);

	test("no element has an attribute twice", () => {
		const out = svg(`gitGraph\n  title T${BUSY}`);
		for (const [tag] of out.matchAll(/<[a-z][^>]*>/g)) {
			const names = [...tag.matchAll(/ ([\w:-]+)="/g)].map((m) => m[1]);
			expect(new Set(names).size, tag).toBe(names.length);
		}
	});

	test("a graph with statements it refuses draws the rest", () => {
		const drawn = renderer(
			'gitGraph\n  commit id: "a"\n  checkout nowhere\n  merge nothing\n  commit id: "b"',
		);
		expect(drawn.render()).toContain(">b</text>");
		expect(findProblems(drawn.diagnostics())).toEqual([]);
	});

	test("a commit whose id a later one took is gone, with the lines to it", () => {
		const drawn = renderer(
			'gitGraph\n  commit id: "a"\n  commit id: "b"\n  commit id: "a"',
		);
		expect(drawn.diagnostics().boxes.map((b) => b.id)).toEqual([
			"branch main",
			"commit b",
			"commit a",
		]);
		expect(drawn.diagnostics().segments.map((s) => s.edge)).toEqual(["b to a"]);
	});
});

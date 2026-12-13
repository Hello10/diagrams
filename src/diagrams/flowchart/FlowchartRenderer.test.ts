/**
 * flowchart/FlowchartRenderer.test.ts
 *
 * What the Mermaid 12 flowchart syntax draws: assertions on the SVG, through
 * the public `parse` and `render`.
 */

import { parse, render, toPlaintext } from "../../api.ts";
import { assertOk } from "../../testUtils.ts";
import type { FlowchartAST } from "./flowchartTypes.ts";

function draw(body: string): string {
	return render(assertOk(parse(`flowchart TD\n${body}`)));
}

function count(svg: string, needle: string): number {
	return svg.split(needle).length - 1;
}

describe("link ends", () => {
	test("a plain arrow keeps the shared arrowhead", () => {
		const svg = draw("  A --> B");
		expect(svg).toContain('marker-end="url(#flow-arrow-end-333)"');
		expect(svg).not.toContain("marker-start");
	});

	test("circle, cross, and two-way ends each get a marker", () => {
		const svg = draw("  A --o B\n  B --x C\n  C <--> D");
		expect(svg).toContain('marker-end="url(#flow-circle-end-333)"');
		expect(svg).toContain('marker-end="url(#flow-cross-end-333)"');
		expect(svg).toContain('marker-start="url(#flow-arrow-start-333)"');
		expect(svg).toContain('<marker id="flow-circle-end-333"');
		expect(svg).toContain('<marker id="flow-arrow-start-333"');
	});

	test("open links have no arrowhead", () => {
		const svg = draw("  A --- B\n  B === C\n  C -.- D");
		expect(svg).not.toContain("marker-end");
		expect(svg).toContain('stroke-dasharray="2,3"');
	});

	test("an invisible link draws nothing but still ranks its nodes", () => {
		const svg = draw("  A ~~~ B");
		expect(svg).not.toContain('fill="none" stroke=');
		const ys = [...svg.matchAll(/<rect x="[^"]*" y="([^"]*)"/g)].map((m) =>
			Number(m[1]),
		);
		expect(ys).toHaveLength(2);
		expect(ys[1]).toBeGreaterThan(ys[0] as number);
	});

	test("a longer link pushes its target further down", () => {
		const y = (svg: string) =>
			Number(/<text x="[^"]*" y="([^"]*)"[^>]*>B</.exec(svg)?.[1]);
		expect(y(draw("  A ----> B"))).toBeGreaterThan(y(draw("  A --> B")));
	});
});

describe("labels", () => {
	test("a line break gives the label a line each", () => {
		const svg = draw('  A["one<br/>two"]');
		expect(count(svg, "<tspan x=")).toBe(2);
		expect(svg).toContain(">one</tspan>");
		expect(svg).not.toContain("&lt;br");
	});

	test("markdown bold and italic are drawn, not printed", () => {
		const svg = draw('  A["`**bold** and *slanted*`"]');
		expect(svg).toContain('<tspan font-weight="bold">bold</tspan>');
		expect(svg).toContain('<tspan font-style="italic">slanted</tspan>');
		expect(svg).not.toContain("**");
	});

	test("quotes and entity codes do not show", () => {
		const svg = draw('  A["say #quot;hi#quot;"]');
		expect(svg).toContain(">say &quot;hi&quot;</text>");
	});
});

describe("styling", () => {
	test("style and classDef paint the node and its text", () => {
		const svg = draw(
			"  A:::hot --> B\n  style B fill:#f9f,stroke:#333,stroke-width:4px\n  classDef hot fill:#f96,color:#fff",
		);
		expect(svg).toContain('fill="#f9f" stroke="#333" stroke-width="4"');
		expect(svg).toContain('fill="#f96"');
		expect(svg).toContain('text-anchor="middle" fill="#fff">A</text>');
	});

	test("the default class paints nodes with no class of their own", () => {
		const svg = draw("  A --> B\n  classDef default fill:#eef");
		expect(count(svg, 'fill="#eef"')).toBe(2);
	});

	test("linkStyle colours the line and its arrowhead", () => {
		const svg = draw("  A --> B\n  linkStyle 0 stroke:#f00,stroke-width:3px");
		expect(svg).toContain('stroke="#f00" stroke-width="3"');
		expect(svg).toContain('marker-end="url(#flow-arrow-end-f00)"');
	});

	test("click wraps the node in a link with a tooltip", () => {
		const svg = draw(
			'  A --> B\n  click A href "https://example.com" "Open it" _blank\n  click B callback',
		);
		expect(svg).toContain(
			'<a href="https://example.com" target="_blank"><title>Open it</title>',
		);
		expect(svg).toContain('<g data-callback="callback">');
	});

	test("a script link is not written out", () => {
		const svg = draw('  A\n  click A href "javascript:alert(1)"');
		expect(svg).not.toContain("javascript:");
	});
});

describe("shapes and structure", () => {
	test("a shape with no bracket form is drawn, with its label", () => {
		const svg = draw('  A@{ shape: docs, label: "Papers" }');
		expect(svg).toContain(">Papers</text>");
		expect(svg).toContain("<path");
	});

	test("a collapsed subgraph is one node, and edges end on it", () => {
		const ast = assertOk<FlowchartAST>(
			parse(`flowchart TD
  Start --> one
  subgraph one [My Group]
    A --> B
  end
  one --> End
  one@{ view: collapsed }`),
		);
		const svg = render(ast);
		expect(svg).toContain(">My Group</text>");
		expect(svg).not.toContain(">A</text>");
		expect(count(svg, "marker-end")).toBe(2);
	});

	test("a fork is one arrow that branches, with one label", () => {
		const forked = draw("  A -->|out| B & C");
		const apart = draw("  A -->|out| B\n  A -->|out| C");
		expect(count(forked, ">out</text>")).toBe(1);
		expect(count(apart, ">out</text>")).toBe(2);
		const starts = (svg: string) =>
			[...svg.matchAll(/<path d="M ([\d.]+) [^"]*" fill="none"/g)].map(
				(m) => m[1],
			);
		expect(new Set(starts(forked)).size).toBe(1);
		expect(new Set(starts(apart)).size).toBe(2);
	});

	test("an animated edge marches its dashes", () => {
		const svg = draw("  A e1@--> B\n  e1@{ animation: fast }");
		expect(svg).toContain('stroke-dasharray="9,5"');
		expect(svg).toContain('<animate attributeName="stroke-dashoffset"');
	});
});

describe("direction", () => {
	/** Where a node's label is drawn. */
	function at(svg: string, label: string): { x: number; y: number } {
		const m = new RegExp(
			`<text x="([^"]*)" y="([^"]*)" text-anchor="middle">${label}</text>`,
		).exec(svg);
		return { x: Number(m?.[1]), y: Number(m?.[2]) };
	}
	const flow = (dir: string, body = "  A --> B --> C") =>
		render(assertOk(parse(`flowchart ${dir}\n${body}`)));

	test("TB runs down the page", () => {
		const svg = flow("TB");
		expect(at(svg, "B").y).toBeGreaterThan(at(svg, "A").y);
		expect(at(svg, "B").x).toBe(at(svg, "A").x);
	});

	test("BT runs up the page", () => {
		const svg = flow("BT");
		expect(at(svg, "B").y).toBeLessThan(at(svg, "A").y);
		expect(at(svg, "C").y).toBeLessThan(at(svg, "B").y);
	});

	test("LR runs left to right", () => {
		const svg = flow("LR");
		expect(at(svg, "B").x).toBeGreaterThan(at(svg, "A").x);
		expect(at(svg, "C").x).toBeGreaterThan(at(svg, "B").x);
		expect(at(svg, "B").y).toBe(at(svg, "A").y);
	});

	test("RL runs right to left", () => {
		const svg = flow("RL");
		expect(at(svg, "B").x).toBeLessThan(at(svg, "A").x);
		expect(at(svg, "B").y).toBe(at(svg, "A").y);
	});

	test("sideways, a box keeps its own width and height", () => {
		const svg = flow("LR", "  A[a long label here] --> B");
		const rect =
			/<rect x="[^"]*" y="[^"]*" width="([^"]*)" height="([^"]*)"/.exec(svg);
		expect(Number(rect?.[1])).toBeGreaterThan(Number(rect?.[2]));
	});

	test("sideways, an edge's label lies in the gap it crosses", () => {
		const svg = flow("LR", "  A -->|a fairly long label| B");
		const label = /<text x="([^"]*)"[^>]*>a fairly long label</.exec(svg);
		expect(Number(label?.[1])).toBeGreaterThan(at(svg, "A").x);
		expect(Number(label?.[1])).toBeLessThan(at(svg, "B").x);
	});

	test("a subgraph keeps its own direction while nothing inside links out", () => {
		const svg = flow(
			"LR",
			"  subgraph S\n    direction TB\n    X --> Y\n  end\n  A --> S",
		);
		expect(at(svg, "Y").y).toBeGreaterThan(at(svg, "X").y);
		expect(at(svg, "Y").x).toBe(at(svg, "X").x);
	});

	test("a subgraph whose node links outside flows as its parent does", () => {
		const svg = flow(
			"LR",
			"  subgraph S\n    direction TB\n    X --> Y\n  end\n  A --> X",
		);
		expect(at(svg, "Y").x).toBeGreaterThan(at(svg, "X").x);
		expect(at(svg, "Y").y).toBe(at(svg, "X").y);
	});

	test("an edge between boxes runs with the flow", () => {
		const svg = flow(
			"LR",
			"  subgraph S\n    X\n  end\n  subgraph T\n    Y\n  end\n  X --> Y",
		);
		expect(at(svg, "Y").x).toBeGreaterThan(at(svg, "X").x);
		const edge =
			/<path d="M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+)" fill="none"/.exec(svg);
		expect(edge?.[2]).toBe(edge?.[4]);
		expect(Number(edge?.[3])).toBeGreaterThan(Number(edge?.[1]));
	});
});

describe("around the diagram", () => {
	test("accTitle and accDescr name the SVG and are not drawn", () => {
		const svg = draw("  accTitle: Name\n  accDescr: What it shows\n  A --> B");
		expect(svg).toContain(
			'role="img"><title>Name</title><desc>What it shows</desc>',
		);
		expect(svg).not.toContain(">Name</text>");
	});

	test("a front-matter title is drawn", () => {
		const svg = render(
			assertOk(parse("---\ntitle: Shown\n---\nflowchart TD\n  A --> B")),
		);
		expect(svg).toContain(">Shown</text>");
	});
});

describe("toPlaintext", () => {
	test("a title is written back as front matter and read again", () => {
		const first = assertOk<FlowchartAST>(
			parse('---\ntitle: "Quoted" flow\n---\nflowchart LR\n  A --> B'),
		);
		const written = toPlaintext(first);
		expect(
			written.startsWith('---\ntitle: "Quoted" flow\n---\nflowchart LR'),
		).toBe(true);
		expect(assertOk<FlowchartAST>(parse(written))).toEqual(first);
	});

	test("what it writes parses back to the same diagram", () => {
		const source = `flowchart LR
  A([Start]) -- go --> B{"Is it?"}
  B --o C@{ shape: docs, label: "Papers" }
  C <-.-> D
  D ====> E
  A e1@--> F:::hot & G
  subgraph S [Group one]
    direction TB
    X --> Y
  end
  E ~~~ S
  e1@{ animation: fast }
  classDef hot fill:#f96,stroke-dasharray:5\\,5
  style B fill:#f9f
  linkStyle 1 stroke:#f00
  click A href "https://example.com" "Tip" _blank`;
		const first = assertOk<FlowchartAST>(parse(source));
		const second = assertOk<FlowchartAST>(parse(toPlaintext(first)));
		const shape = (ast: FlowchartAST) => ({
			nodes: [...ast.nodes].sort((a, b) => a.id.localeCompare(b.id)),
			edges: ast.edges
				.map(({ fork: _fork, ...edge }) => edge)
				.sort((a, b) => `${a.from}>${a.to}`.localeCompare(`${b.from}>${b.to}`)),
			subgraphs: ast.subgraphs,
			classDefs: ast.classDefs,
		});
		expect(shape(second)).toEqual(shape(first));
		const forked = (ast: FlowchartAST) =>
			ast.edges.filter((e) => e.fork !== undefined).map((e) => e.to);
		expect(forked(second)).toEqual(forked(first));
	});
});

describe("placed nodes", () => {
	const read = (body: string) =>
		assertOk<FlowchartAST>(parse(`flowchart\n${body}`));
	const errors = (body: string) => {
		const result = parse(`flowchart\n${body}`);
		return result.ok ? [] : result.errors.map((e) => e.message);
	};
	const rects = (svg: string) =>
		[
			...svg.matchAll(
				/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g,
			),
		].map((found) => found.slice(1).map(Number));

	test("at is a column and a row, width and height are cells", () => {
		const ast = read(
			"  A@{ at: 1,0.5, width: 2 }\n  B[Bee]@{ at: 0, 2, h: 1.5, w: 1 }",
		);
		expect(ast.nodes.map((node) => node.place)).toEqual([
			{ col: 1, row: 0.5, width: 2 },
			{ col: 0, row: 2, height: 1.5 },
		]);
	});

	test("a node is where it is put: a column over is a cell and a gap over", () => {
		const [a, b, c] = rects(
			render(
				read("  A@{ at: 0,0 }\n  B@{ at: 1,0 }\n  C@{ at: 0,1, width: 2 }"),
			),
		) as [number[], number[], number[]];
		const [ax, ay, aw, ah] = a as [number, number, number, number];
		expect(b.slice(0, 2)).toEqual([ax + aw + 40, ay]);
		expect(c.slice(0, 3)).toEqual([ax, ay + ah + 40, aw * 2 + 40]);
	});

	test("two nodes in one column are linked straight, and any other two with one corner", () => {
		const straight = render(
			read("  A@{ at: 0,0 }\n  B@{ at: 0,2 }\n  A --> B"),
		);
		expect(straight).toMatch(/<path d="M ([\d.]+) [\d.]+ L \1 [\d.]+"/);
		const corner = render(read("  A@{ at: 0,0 }\n  B@{ at: 1,1 }\n  A --> B"));
		expect(count(corner, " Q ")).toBe(1);
	});

	test("a subgraph is placed, and what is in it on a grid of its own", () => {
		const source = [
			"  A@{ at: 0,0 }",
			"  subgraph S",
			"    B@{ at: 0,0 }",
			"    C@{ at: 1,0 }",
			"  end",
			"  S@{ at: 1,0, width: 2 }",
			"  A --> B",
		].join("\n");
		const ast = read(source);
		expect(ast.subgraphs[0]?.place).toEqual({ col: 1, row: 0, width: 2 });
		const svg = render(ast);
		expect(svg).toContain(">S<");
		expect(count(svg, "marker-end")).toBe(1);
	});

	test("what is written reads back the same", () => {
		const ast = read(
			[
				"  subgraph S",
				"    C",
				"  end",
				"  A[Ay]@{ at: 0,0, width: 2 }",
				'  B@{ shape: cyl, label: "Bee", at: 1.5,1, height: 2 }',
				"  S@{ at: 3,0 }",
			].join("\n"),
		);
		const written = toPlaintext(ast);
		expect(written).toContain("A[Ay]@{ at: 0,0, width: 2 }");
		expect(written).toContain("S@{ at: 3,0 }");
		expect(assertOk(parse(written))).toEqual(ast);
	});

	test("in one container everything is placed, or nothing is", () => {
		expect(errors("  A@{ at: 0,0 }\n  B")).toEqual([
			'"A" is placed with at, so everything in the flowchart is: "B" has no at.',
		]);
		expect(
			errors("  A\n  subgraph S\n    B@{ at: 0,0 }\n    C\n  end"),
		).toEqual([
			'"B" is placed with at, so everything in subgraph S is: "C" has no at.',
		]);
		expect(errors("  A\n  subgraph S\n    B@{ at: 0,0 }\n  end")).toEqual([]);
	});

	test("an at or a size that is not one", () => {
		expect(errors("  A@{ at: left }")).toEqual([
			'at is a column and a row, each a number from 0 up: at: 1,2. Found "left".',
		]);
		expect(errors("  A@{ at: 0,0, width: 0 }")).toEqual([
			'width is how many cells "A" covers, a number above 0. Found "0".',
		]);
	});
});

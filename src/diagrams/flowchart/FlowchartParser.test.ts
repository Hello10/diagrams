/**
 * flowchart/flowchartParser.test.ts
 *
 * Unit tests for FlowchartParser in isolation. Structural assertions on the
 * AST — not rendering or API integration.
 */

import { parse as parseAny } from "../../api.ts";
import { assertOk } from "../../testUtils.ts";
import { FlowchartParser } from "./FlowchartParser.ts";
import type { FlowchartAST } from "./flowchartTypes.ts";

/** The AST, or as much of one as a source with errors gives. */
function parse(src: string): FlowchartAST {
	const result = new FlowchartParser(src).parse();
	if (result.ok) return result.ast;
	if (result.partialAst) return result.partialAst;
	throw new Error(result.errors.map((e) => e.message).join("; "));
}

/** The error messages a source produces, or [] when it parses. */
function errorsOf(src: string): string[] {
	const result = new FlowchartParser(src).parse();
	return result.ok ? [] : result.errors.map((e) => e.message);
}

/** `from>to` for each edge, with what `describe` adds. */
function edgesOf(
	ast: FlowchartAST,
	describe: (e: FlowchartAST["edges"][number]) => string = () => "",
): string[] {
	return ast.edges.map((e) => `${e.from}>${e.to}${describe(e)}`);
}

// ─── Header / direction ──────────────────────────────────────────────────────

describe("header", () => {
	test("flowchart TD parses with TB direction (TD is alias for TB)", () => {
		const ast = parse(`flowchart TD
  A --> B`);
		expect(ast.type).toBe("flowchart");
		expect(ast.direction).toBe("TB");
	});

	test("flowchart LR parses with LR direction", () => {
		const ast = parse(`flowchart LR
  A --> B`);
		expect(ast.direction).toBe("LR");
	});

	test("graph keyword is accepted as alias for flowchart", () => {
		const ast = parse(`graph TB
  A --> B`);
		expect(ast.type).toBe("flowchart");
		expect(ast.direction).toBe("TB");
	});

	test("missing direction defaults to TB", () => {
		const ast = parse(`flowchart
  A --> B`);
		expect(ast.direction).toBe("TB");
	});
});

// ─── Nodes ───────────────────────────────────────────────────────────────────

describe("nodes", () => {
	test("bare identifier reference creates a rect node", () => {
		const ast = parse(`flowchart TD
  A --> B`);
		const ids = ast.nodes.map((n) => n.id);
		expect(ids).toContain("A");
		expect(ids).toContain("B");
		expect(ast.nodes.every((n) => n.shape === "rect")).toBe(true);
	});

	test("each shape literal produces the correct shape kind", () => {
		const ast = parse(`flowchart TD
  R[rect]
  Ro(round)
  S([stadium])
  Sub[[subroutine]]
  Cyl[(cylinder)]
  Circ((circle))
  Dc(((double-circle)))
  D{diamond}
  H{{hexagon}}
  P[/parallelogram/]
  Pa[\\parallelogram-alt\\]
  Tr[/trapezoid\\]
  Tra[\\trapezoid-alt/]
  Asym>asymmetric]`);
		const byId = new Map(ast.nodes.map((n) => [n.id, n]));
		expect(byId.get("R")?.shape).toBe("rect");
		expect(byId.get("Ro")?.shape).toBe("rounded");
		expect(byId.get("S")?.shape).toBe("stadium");
		expect(byId.get("Sub")?.shape).toBe("fr-rect");
		expect(byId.get("Cyl")?.shape).toBe("cyl");
		expect(byId.get("Circ")?.shape).toBe("circle");
		expect(byId.get("Dc")?.shape).toBe("dbl-circ");
		expect(byId.get("D")?.shape).toBe("diam");
		expect(byId.get("H")?.shape).toBe("hex");
		expect(byId.get("P")?.shape).toBe("lean-r");
		expect(byId.get("Pa")?.shape).toBe("lean-l");
		expect(byId.get("Tr")?.shape).toBe("trap-b");
		expect(byId.get("Tra")?.shape).toBe("trap-t");
		expect(byId.get("Asym")?.shape).toBe("odd");
		expect(byId.get("Asym")?.label).toBe("asymmetric");
		expect(byId.get("Dc")?.label).toBe("double-circle");
	});

	test("shape label is extracted from literal", () => {
		const ast = parse(`flowchart TD
  Auth{Has auth header?}`);
		expect(ast.nodes[0]?.label).toBe("Has auth header?");
	});

	test("repeating an id does not duplicate the node", () => {
		const ast = parse(`flowchart TD
  A --> B
  A --> C`);
		expect(ast.nodes.filter((n) => n.id === "A")).toHaveLength(1);
	});

	test("the last text given for a node is the one used", () => {
		const ast = parse(`flowchart TD
  X[first]
  X(second)`);
		expect(ast.nodes.find((n) => n.id === "X")?.label).toBe("second");
		expect(ast.nodes.find((n) => n.id === "X")?.shape).toBe("rounded");
	});
});

// ─── Edges ───────────────────────────────────────────────────────────────────

describe("edges", () => {
	test("each plain link gives its stroke and its ends", () => {
		const ast = parse(`flowchart TD
  A --> B
  B --- C
  C ==> D
  D -.-> E`);
		expect(ast.edges).toEqual([
			{
				from: "A",
				to: "B",
				stroke: "normal",
				start: "none",
				end: "arrow",
				length: 1,
			},
			{
				from: "B",
				to: "C",
				stroke: "normal",
				start: "none",
				end: "none",
				length: 1,
			},
			{
				from: "C",
				to: "D",
				stroke: "thick",
				start: "none",
				end: "arrow",
				length: 1,
			},
			{
				from: "D",
				to: "E",
				stroke: "dotted",
				start: "none",
				end: "arrow",
				length: 1,
			},
		]);
	});

	test("labeled arrow `-->|label|` captures the label", () => {
		const ast = parse(`flowchart TD
  A -->|on retry| B`);
		expect(ast.edges[0]?.label).toBe("on retry");
		expect(ast.edges[0]?.end).toBe("arrow");
	});

	test("chained edges produce one edge per segment", () => {
		const ast = parse(`flowchart TD
  A --> B --> C --> D`);
		expect(ast.edges).toHaveLength(3);
		const pairs = ast.edges.map((e) => `${e.from}->${e.to}`);
		expect(pairs).toEqual(["A->B", "B->C", "C->D"]);
	});

	test("`&` on the right sends one edge to each target", () => {
		const ast = parse(`flowchart TD
  A -->|out| B & C`);
		const edges = ast.edges.map((e) => `${e.from}->${e.to}:${e.label}`);
		expect(edges).toEqual(["A->B:out", "A->C:out"]);
		expect(ast.nodes.map((n) => n.id)).toEqual(["A", "B", "C"]);
	});

	test("`&` on the left sends one edge from each source", () => {
		const ast = parse(`flowchart TD
  A & B --> C`);
		const pairs = ast.edges.map((e) => `${e.from}->${e.to}`);
		expect(pairs).toEqual(["A->C", "B->C"]);
	});

	test("`&` on both sides links every source to every target", () => {
		const ast = parse(`flowchart TD
  A & B -.-> C & D`);
		const pairs = ast.edges.map((e) => `${e.from}->${e.to}`);
		expect(pairs).toEqual(["A->C", "A->D", "B->C", "B->D"]);
		expect(ast.edges.every((e) => e.stroke === "dotted")).toBe(true);
	});

	test("`&` groups chain, and keep their shapes and labels", () => {
		const ast = parse(`flowchart TD
  A[Start] --> B(One) & C{Two} --> D`);
		const pairs = ast.edges.map((e) => `${e.from}->${e.to}`);
		expect(pairs).toEqual(["A->B", "A->C", "B->D", "C->D"]);
		expect(ast.nodes.find((n) => n.id === "C")?.shape).toBe("diam");
		expect(ast.nodes.find((n) => n.id === "B")?.label).toBe("One");
	});
});

// ─── Subgraphs ───────────────────────────────────────────────────────────────

describe("subgraphs", () => {
	test("subgraph block captures id, label, and child nodes", () => {
		const ast = parse(`flowchart TD
  subgraph S[My Cluster]
    A --> B
  end`);
		expect(ast.subgraphs).toHaveLength(1);
		const sg = ast.subgraphs[0];
		expect(sg?.id).toBe("S");
		expect(sg?.label).toBe("My Cluster");
		expect(sg?.children).toEqual(expect.arrayContaining(["A", "B"]));
	});

	test("subgraph without label", () => {
		const ast = parse(`flowchart TD
  subgraph S
    A
  end`);
		const sg = ast.subgraphs[0];
		expect(sg?.id).toBe("S");
		expect(sg?.label).toBeUndefined();
	});

	test("direction override inside subgraph is captured", () => {
		const ast = parse(`flowchart TD
  subgraph S[Cluster]
    direction LR
    A --> B
  end`);
		expect(ast.subgraphs[0]?.direction).toBe("LR");
	});

	test("declaring a subgraph with an existing node id shadows the node", () => {
		const ast = parse(`flowchart TD
  X --> Y
  subgraph X[Container]
    Z
  end`);
		// X is now a subgraph, not a node
		expect(ast.nodes.find((n) => n.id === "X")).toBeUndefined();
		expect(ast.subgraphs.map((s) => s.id)).toContain("X");
	});

	test("edges between subgraph members are preserved", () => {
		const ast = parse(`flowchart TD
  subgraph S
    A --> B
    B --> C
  end`);
		const internalEdges = ast.edges.filter(
			(e) => ["A", "B", "C"].includes(e.from) && ["A", "B", "C"].includes(e.to),
		);
		expect(internalEdges).toHaveLength(2);
	});
});

// ─── Comments and metadata ───────────────────────────────────────────────────

describe("metadata", () => {
	test("comments are skipped", () => {
		const ast = parse(`flowchart TD
  %% this is a comment
  A --> B`);
		expect(ast.edges).toHaveLength(1);
	});

	test("accTitle and accDescr are captured", () => {
		const ast = parse(`flowchart TD
  accTitle: Title
  accDescr: Description
  A --> B`);
		expect(ast.accTitle).toBe("Title");
		expect(ast.accDescr).toBe("Description");
	});
});

describe("statement terminators", () => {
	test("a trailing ; ends a statement and is not a node", () => {
		const ast = parse(`flowchart TD
  A --> B;
  B --> C;`);
		expect(ast.nodes.map((n) => n.id)).toEqual(["A", "B", "C"]);
		expect(ast.edges.length).toBe(2);
	});
});

// ─── Mermaid 12 syntax ───────────────────────────────────────────────────────

describe("links", () => {
	test("text in the middle of a link is its label, not a node", () => {
		const ast = parse(`flowchart LR
  A -- text --> B -- more text --- C
  C -. dotted .-> D
  D == thick ==> E`);
		expect(ast.nodes.map((n) => n.id)).toEqual(["A", "B", "C", "D", "E"]);
		expect(edgesOf(ast, (e) => `:${e.stroke}:${e.end}:${e.label}`)).toEqual([
			"A>B:normal:arrow:text",
			"B>C:normal:none:more text",
			"C>D:dotted:arrow:dotted",
			"D>E:thick:arrow:thick",
		]);
	});

	test("extra dashes, dots, and equals signs ask for a longer link", () => {
		const ast = parse(`flowchart TD
  A --> B
  B ---> C
  C ----> D
  D -..-> E
  E ===> F
  F ---- G`);
		expect(ast.edges.map((e) => e.length)).toEqual([1, 2, 3, 2, 2, 2]);
		expect(ast.edges.map((e) => e.stroke)).toEqual([
			"normal",
			"normal",
			"normal",
			"dotted",
			"thick",
			"normal",
		]);
	});

	test("circle, cross, and two-way ends", () => {
		const ast = parse(`flowchart LR
  A --o B
  B --x C
  C <--> D
  D o--o E
  E x--x F
  F <-.-> G
  G <==> H`);
		expect(ast.edges.map((e) => [e.start, e.end])).toEqual([
			["none", "circle"],
			["none", "cross"],
			["arrow", "arrow"],
			["circle", "circle"],
			["cross", "cross"],
			["arrow", "arrow"],
			["arrow", "arrow"],
		]);
	});

	test("open thick and dotted links have no arrowhead", () => {
		const ast = parse(`flowchart LR
  A === B
  B -.- C`);
		expect(ast.edges.map((e) => [e.stroke, e.end])).toEqual([
			["thick", "none"],
			["dotted", "none"],
		]);
	});

	test("an invisible link is an edge that draws nothing", () => {
		const ast = parse(`flowchart LR
  A ~~~ B`);
		expect(ast.edges).toEqual([
			{
				from: "A",
				to: "B",
				stroke: "invisible",
				start: "none",
				end: "none",
				length: 1,
			},
		]);
	});

	test("a letter o or x straight after a link is an end, as in Mermaid", () => {
		const ast = parse(`flowchart LR
  A---oB
  dev--- ops`);
		expect(edgesOf(ast, (e) => `:${e.end}`)).toEqual([
			"A>B:circle",
			"dev>ops:none",
		]);
	});

	test("one source to several targets is marked as a fork", () => {
		const ast = parse(`flowchart TD
  A -->|out| B & C
  D & E --> F`);
		expect(ast.edges.map((e) => e.fork)).toEqual([0, 0, undefined, undefined]);
	});

	test("an edge id, and the properties set on it", () => {
		const ast = parse(`flowchart LR
  A e1@--> B
  B e2@==>|go| C
  e1@{ animate: true }
  e2@{ animation: fast, curve: linear, step: 2 }`);
		expect(ast.nodes.map((n) => n.id)).toEqual(["A", "B", "C"]);
		expect(ast.edges[0]).toMatchObject({ id: "e1", animation: "slow" });
		expect(ast.edges[1]).toMatchObject({
			id: "e2",
			label: "go",
			animation: "fast",
			curve: "linear",
			step: 2,
		});
	});
});

describe("text", () => {
	test("quotes come off, and entity codes and <br> are decoded", () => {
		const ast = parse(`flowchart LR
  A["This is the (text)"] --> B["A quote:#quot; a heart:#9829; a hash:#35;"]
  C[one<br/>two]`);
		expect(ast.nodes.map((n) => n.label)).toEqual([
			"This is the (text)",
			'A quote:" a heart:♥ a hash:#',
			"one\ntwo",
		]);
	});

	test("markdown strings keep their markers and their line breaks", () => {
		const ast = parse(`flowchart LR
  a("\`The **cat**
  in the hat\`") -- "\`Bold **edge**\`" --> b`);
		expect(ast.nodes[0]).toMatchObject({
			label: "The **cat**\nin the hat",
			labelType: "markdown",
			shape: "rounded",
		});
		expect(ast.edges[0]).toMatchObject({
			label: "Bold **edge**",
			labelType: "markdown",
		});
	});

	test("unicode ids and text", () => {
		const ast = parse(`flowchart LR
  开始["This ❤ Unicode"] --> 结束`);
		expect(ast.nodes.map((n) => n.id)).toEqual(["开始", "结束"]);
		expect(ast.nodes[0]?.label).toBe("This ❤ Unicode");
	});

	test("a bracket that only looks like a longer opener is plain text", () => {
		const ast = parse(`flowchart LR
  A[/usr/bin] --> B(-5 degrees)`);
		expect(ast.nodes.map((n) => [n.shape, n.label])).toEqual([
			["rect", "/usr/bin"],
			["rounded", "-5 degrees"],
		]);
	});
});

describe("@{ … } properties", () => {
	test("shape names and aliases, with a label", () => {
		const ast = parse(`flowchart TD
  A@{ shape: manual-file, label: "File Handling" }
  B@{ shape: diamond }
  C@{ shape: docs, label: "Multiple Documents" } --> A
  D@{
    shape: cyl
    label: "Database"
  }`);
		expect(ast.nodes.map((n) => [n.id, n.shape, n.label])).toEqual([
			["A", "flip-tri", "File Handling"],
			["B", "diam", undefined],
			["C", "docs", "Multiple Documents"],
			["D", "cyl", "Database"],
		]);
		expect(edgesOf(ast)).toEqual(["C>A"]);
	});

	test("an unknown shape is an error", () => {
		expect(
			errorsOf(`flowchart TD
  A@{ shape: wibble }`),
		).toEqual(["No such shape: wibble."]);
	});

	test("icon and image nodes", () => {
		const ast = parse(`flowchart TD
  A@{ icon: "fa:user", form: "square", label: "User Icon", pos: "t", h: 60 }
  B@{ img: "https://example.com/image.png", label: "Image", w: 60, h: 60, constraint: "on" }`);
		expect(ast.nodes[0]).toMatchObject({
			label: "User Icon",
			icon: { name: "fa:user", form: "square", pos: "t", h: 60 },
		});
		expect(ast.nodes[1]).toMatchObject({
			image: {
				src: "https://example.com/image.png",
				w: 60,
				h: 60,
				constraint: "on",
			},
		});
	});

	test("a collapsed subgraph", () => {
		const ast = parse(`flowchart TD
  Start --> one
  subgraph one [My Group]
    A --> B
  end
  one@{ view: collapsed }`);
		expect(ast.subgraphs[0]).toMatchObject({ id: "one", collapsed: true });
		expect(ast.nodes.map((n) => n.id)).toEqual(["Start", "A", "B"]);
	});
});

describe("styling", () => {
	test("style, classDef, class, :::, and linkStyle", () => {
		const ast = parse(`flowchart LR
  A:::hot --> B
  B --> C
  style B fill:#f9f,stroke:#333,stroke-width:4px
  classDef hot fill:#f96
  classDef a,b stroke:#000,stroke-dasharray:5\\,5
  class B,C a
  linkStyle 1 stroke:#ff3,stroke-width:4px
  linkStyle default color:blue`);
		expect(ast.nodes.map((n) => n.id)).toEqual(["A", "B", "C"]);
		expect(ast.classDefs).toEqual({
			hot: ["fill:#f96"],
			a: ["stroke:#000", "stroke-dasharray:5,5"],
			b: ["stroke:#000", "stroke-dasharray:5,5"],
		});
		expect(ast.nodes.map((n) => n.classes)).toEqual([["hot"], ["a"], ["a"]]);
		expect(ast.nodes[1]?.styles).toEqual([
			"fill:#f9f",
			"stroke:#333",
			"stroke-width:4px",
		]);
		expect(ast.edges.map((e) => e.styles)).toEqual([
			undefined,
			["stroke:#ff3", "stroke-width:4px"],
		]);
		expect(ast.defaultLinkStyle).toEqual(["color:blue"]);
	});

	test("linkStyle past the last link is an error", () => {
		expect(
			errorsOf(`flowchart LR
  A --> B
  linkStyle 3 stroke:red`),
		).toEqual(["linkStyle names link 3, but the last link is 0."]);
	});

	test("click with a link, a callback, a tooltip, and a target", () => {
		const ast = parse(`flowchart LR
  A --> B --> C --> D
  click A callback "Tooltip for a callback"
  click B "https://www.github.com" "A link" _blank
  click C call callback(1, 2) "Tip"
  click D href "https://www.github.com"`);
		expect(ast.nodes.map((n) => n.click)).toEqual([
			{ callback: "callback", tooltip: "Tooltip for a callback" },
			{ href: "https://www.github.com", tooltip: "A link", target: "_blank" },
			{ callback: "callback", callbackArgs: "1, 2", tooltip: "Tip" },
			{ href: "https://www.github.com" },
		]);
		expect(ast.nodes).toHaveLength(4);
	});
});

describe("subgraph headers", () => {
	test("a title, an id with a title, and a quoted title", () => {
		const ast = parse(`flowchart TB
  subgraph one
    a1 --> a2
  end
  subgraph ide1 [Two words]
    b1
  end
  subgraph "Three words here"
    c1
  end
  one --> ide1`);
		expect(ast.subgraphs.map((s) => [s.id, s.label])).toEqual([
			["one", undefined],
			["ide1", "Two words"],
			["subGraph0", "Three words here"],
		]);
		expect(edgesOf(ast)).toEqual(["a1>a2", "one>ide1"]);
	});

	test("a node belongs to the first subgraph that mentions it", () => {
		const ast = parse(`flowchart TB
  c1 --> a2
  subgraph one
    a1 --> a2
  end
  subgraph two
    b1 --> a2
  end`);
		expect(ast.subgraphs.map((s) => s.children)).toEqual([
			["a1", "a2"],
			["b1"],
		]);
	});
});

describe("around the diagram", () => {
	test("front matter gives the title", () => {
		const ast = assertOk<FlowchartAST>(
			parseAny(`---
title: Node with text
config:
  look: classic
---
flowchart LR
  id1[This is the text in the box]`),
		);
		expect(ast.title).toBe("Node with text");
		expect(ast.direction).toBe("LR");
		expect(ast.nodes.map((n) => n.id)).toEqual(["id1"]);
	});

	test("an init directive is skipped", () => {
		const ast = parse(`%%{init: {"theme": "dark"}}%%
flowchart TD
  A --> B`);
		expect(ast.nodes.map((n) => n.id)).toEqual(["A", "B"]);
	});

	test("accDescr over several lines", () => {
		const ast = parse(`flowchart TD
  accDescr {
    First line
    second line
  }
  A --> B`);
		expect(ast.accDescr).toBe("First line\nsecond line");
		expect(ast.nodes.map((n) => n.id)).toEqual(["A", "B"]);
	});

	test("flowchart-elk is a flowchart", () => {
		const ast = parse(`flowchart-elk LR
  A --> B`);
		expect(ast.direction).toBe("LR");
		expect(ast.edges).toHaveLength(1);
	});
});

describe("what is not flowchart syntax is an error", () => {
	test.each([
		["A --> B\n  wibble wobble", 'Unexpected "wobble".'],
		["A -> B", 'Unexpected "->".'],
		["A --> B\n  end", "end without a subgraph."],
		["subgraph S\n  A --> B", "subgraph S has no end."],
		["A -- text B", "Link text has no closing link."],
		["A -->", "A link needs a node after it."],
		["click A", "click needs a link or a callback."],
	])("%s", (body, message) => {
		expect(errorsOf(`flowchart TD\n  ${body}`)).toContain(message);
	});
});

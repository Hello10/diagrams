import { parse, render } from "../../api.ts";
import { findProblems } from "../../diagnostics.ts";
import type { Rect } from "../../geometry.ts";
import { assertOk } from "../../testUtils.ts";
import { ClassRenderer } from "./ClassRenderer.ts";
import type { ClassDiagramAST } from "./classTypes.ts";

const ast = (body: string) =>
	assertOk<ClassDiagramAST>(parse(`classDiagram\n${body}`));
const svg = (body: string) => render(ast(body));
/** Where each box was drawn, by class id (a namespace is `` `Name#frame ``). */
const boxes = (body: string): Record<string, Rect> =>
	Object.fromEntries(
		new ClassRenderer(ast(body))
			.diagnostics()
			.boxes.map((box) => [box.id, box.rect]),
	);
/** The texts drawn, in order. */
const texts = (drawn: string) =>
	[...drawn.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) =>
		(m[1] ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">"),
	);
/** The `<text>` element holding exactly `content`. */
const textElement = (drawn: string, content: string) => {
	const escaped = content
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const element = new RegExp(`<text\\b[^>]*>${escaped}</text>`).exec(
		drawn,
	)?.[0];
	if (!element) throw new Error(`no text "${content}"`);
	return element;
};
const y = (element: string) => Number(/ y="([-\d.]+)"/.exec(element)?.[1]);
/** The one relationship line drawn: its markers and whether it is dashed. */
const edge = (drawn: string) => {
	const lines = [...drawn.matchAll(/<(?:line|path)\b[^>]*\/>/g)]
		.map((m) => m[0])
		.filter(
			(el) =>
				el.includes('stroke-width="1.2"') &&
				(el.startsWith("<line") || el.includes('fill="none"')),
		);
	expect(lines).toHaveLength(1);
	const el = lines[0] ?? "";
	return {
		start: /marker-start="url\(#class-([^)]+)\)"/.exec(el)?.[1],
		end: /marker-end="url\(#class-([^)]+)\)"/.exec(el)?.[1],
		dashed: el.includes("stroke-dasharray"),
	};
};

describe("relationships", () => {
	const MARKS: Array<[string, string, string | undefined]> = [
		["", "", undefined],
		["<|", "|>", "triangle"],
		["*", "*", "diamond-filled"],
		["o", "o", "diamond-hollow"],
		["<", ">", "arrow"],
	];

	test("each end gets the marker written beside it, on a solid or dashed line", () => {
		for (const line of ["--", ".."]) {
			for (const [from, , start] of MARKS) {
				for (const [, to, end] of MARKS) {
					const arrow = `${from}${line}${to}`;
					expect(edge(svg(`A ${arrow} B`)), arrow).toEqual({
						start,
						end,
						dashed: line === "..",
					});
				}
			}
		}
	});

	test("one marker serves both ends: it turns round at the start of a line", () => {
		const drawn = svg("A <|--|> B");
		expect(drawn.match(/<marker id="class-triangle"/g)).toHaveLength(1);
		expect(drawn).toContain('orient="auto-start-reverse"');
	});

	test("the class written first sits above the second, whichever way the arrow points", () => {
		for (const arrow of [
			"<|--",
			"--|>",
			"<--",
			"-->",
			"--*",
			"*--",
			"<..",
			"..",
		]) {
			const { A, B } = boxes(`A ${arrow} B`);
			if (!A || !B) throw new Error("boxes missing");
			expect(A.y + A.h, arrow).toBeLessThanOrEqual(B.y);
		}
	});

	test("a cardinality is drawn by the class it was written beside", () => {
		const source = 'Student "one" --o "two" Bike : rides';
		const drawn = svg(source);
		const { Student, Bike } = boxes(source);
		if (!Student || !Bike) throw new Error("boxes missing");
		const middle = (Student.y + Student.h + Bike.y) / 2;
		expect(y(textElement(drawn, "one"))).toBeLessThan(middle);
		expect(y(textElement(drawn, "two"))).toBeGreaterThan(middle);
		expect(texts(drawn)).toContain("rides");
	});

	test("a label with a line break is drawn a line to each", () => {
		const drawn = texts(svg("A --> B : first<br>second"));
		expect(drawn).toContain("first");
		expect(drawn).toContain("second");
	});

	test("a lollipop is a circle at the end of its line, with the interface's name", () => {
		const source = "class Class01\nClass01 --() bar\nfoo ()-- Class01";
		const drawn = svg(source);
		expect(drawn.match(/<circle\b/g)).toHaveLength(2);
		expect(texts(drawn)).toEqual(expect.arrayContaining(["foo", "bar"]));
		// The interface written first is above its class; the other below.
		const placed = boxes(source);
		const cls = placed.Class01;
		const [foo, bar] = [placed["``interface1"], placed["``interface0"]];
		if (!cls || !foo || !bar) throw new Error("boxes missing");
		expect(foo.y + foo.h).toBeLessThanOrEqual(cls.y);
		expect(bar.y).toBeGreaterThanOrEqual(cls.y + cls.h);
		// An interface is not drawn as a class.
		expect(drawn.match(/<rect /g)).toHaveLength(1);
	});

	test("a lollipop against a class leaves room for its circle", () => {
		expect(svg("A ()--> B")).toMatch(/<circle\b/);
		expect(edge(svg("A ()--> B"))).toEqual({
			start: undefined,
			end: "arrow",
			dashed: false,
		});
	});
});

describe("class boxes", () => {
	test("attributes go in one compartment and methods in the next, with a line between", () => {
		const drawn = svg("class A {\n  run()\n  int count\n  +stop() bool\n}");
		const attribute = y(textElement(drawn, "int count"));
		expect(attribute).toBeLessThan(y(textElement(drawn, "run()")));
		expect(y(textElement(drawn, "run()"))).toBeLessThan(
			y(textElement(drawn, "+stop() : bool")),
		);
		const divider =
			/<line x1="[-\d.]+" y1="([-\d.]+)"[^>]*stroke-width="1"\/>/.exec(drawn);
		expect(Number(divider?.[1])).toBeGreaterThan(attribute);
		expect(Number(divider?.[1])).toBeLessThan(y(textElement(drawn, "run()")));
	});

	test("a class with only attributes, or only methods, has no dividing line", () => {
		expect(svg("class A {\n  int count\n}")).not.toMatch(/<line\b/);
		expect(svg("class A {\n  run()\n}")).not.toMatch(/<line\b/);
	});

	test("abstract members are italic, static ones underlined, and neither mark is printed", () => {
		const drawn = svg(
			"class A {\n  area() double*\n  count() int$\n  String name$\n  plain()\n}",
		);
		expect(textElement(drawn, "area() : double")).toContain(
			'font-style="italic"',
		);
		expect(textElement(drawn, "count() : int")).toContain(
			'text-decoration="underline"',
		);
		expect(textElement(drawn, "String name")).toContain(
			'text-decoration="underline"',
		);
		expect(textElement(drawn, "plain()")).not.toMatch(/italic|underline/);
		expect(texts(drawn).join(" ")).not.toMatch(/[*$]/);
	});

	test("generics are drawn in angle brackets, nested ones too", () => {
		const drawn = texts(
			svg(
				"class Square~Shape~{\n  List~int~ position\n  +getDistanceMatrix() List~List~int~~\n  Map~string, List~int~~ lookup\n}\nClass1~T~ <|-- Class02",
			),
		);
		expect(drawn).toEqual(
			expect.arrayContaining([
				"Square<Shape>",
				"List<int> position",
				"+getDistanceMatrix() : List<List<int>>",
				"Map<string, List<int>> lookup",
				"Class1<T>",
			]),
		);
		expect(drawn.join(" ")).not.toContain("~");
	});

	test("the first annotation is drawn above the name", () => {
		const drawn = svg(
			"class Shape <<interface>> {\n  <<service>>\n  draw()\n}",
		);
		expect(y(textElement(drawn, "«interface»"))).toBeLessThan(
			y(textElement(drawn, "Shape")),
		);
		expect(texts(drawn)).not.toContain("«service»");
	});

	test("a label is drawn in place of the id, a line to each of its lines", () => {
		const drawn = texts(
			svg('class Animal["Animal with a label"]\nclass C["first<br>second"]'),
		);
		expect(drawn).toEqual(
			expect.arrayContaining(["Animal with a label", "first", "second"]),
		);
		expect(drawn).not.toContain("Animal");
	});
});

describe("namespaces", () => {
	const inside = (inner: Rect | undefined, outer: Rect | undefined) => {
		if (!inner || !outer) throw new Error("boxes missing");
		expect(inner.x).toBeGreaterThan(outer.x);
		expect(inner.y).toBeGreaterThan(outer.y);
		expect(inner.x + inner.w).toBeLessThan(outer.x + outer.w);
		expect(inner.y + inner.h).toBeLessThan(outer.y + outer.h);
	};

	test("a namespace is drawn inside the one it is in, titled with its own name", () => {
		const source =
			"namespace Company.Engineering.Backend {\n  class Developer\n}\nnamespace Company.Engineering {\n  class TechLead\n}\nTechLead --> Developer";
		const placed = boxes(source);
		inside(placed["`Company.Engineering#frame"], placed["`Company#frame"]);
		inside(
			placed["`Company.Engineering.Backend#frame"],
			placed["`Company.Engineering#frame"],
		);
		inside(placed.Developer, placed["`Company.Engineering.Backend#frame"]);
		inside(placed.TechLead, placed["`Company.Engineering#frame"]);
		const drawn = texts(svg(source));
		expect(drawn.filter((text) => text === "Company")).toHaveLength(1);
		expect(drawn).toEqual(expect.arrayContaining(["Engineering", "Backend"]));
	});

	test("a label titles the frame, without its quotes", () => {
		const drawn = texts(
			svg('namespace Auth["Authentication Service"] {\n  class UserService\n}'),
		);
		expect(drawn).toContain("Authentication Service");
		expect(drawn).not.toContain("Auth");
	});

	test("a namespace and a class may share a name", () => {
		const placed = boxes("namespace Order {\n  class Order\n}");
		inside(placed.Order, placed["`Order#frame"]);
	});
});

describe("notes", () => {
	test("a note's line breaks are kept, and a note for a class is tied to it", () => {
		const drawn = svg(
			'class Duck["A duck"]\nnote for Duck "can fly<br>can swim"\nnote "line1\\nline2"',
		);
		expect(texts(drawn)).toEqual(
			expect.arrayContaining(["can fly", "can swim", "line1", "line2"]),
		);
		// The note is captioned with what the class is called, and joined
		// to it by a dotted leader.
		expect(textElement(drawn, "A duck")).toContain('font-weight="600"');
		expect(drawn).toContain('stroke-dasharray="2,3"');
		expect(drawn).not.toContain("&lt;br&gt;");
	});
});

describe("styling", () => {
	test("style paints a class: its fill, its outline, and its members' colour", () => {
		const drawn = svg(
			"class Animal {\n  +name\n}\nstyle Animal fill:#f9f,stroke:#333,stroke-width:4px,color:#402,stroke-dasharray: 5 5",
		);
		expect(drawn).toMatch(
			/<rect [^>]*fill="#f9f" stroke="#333" stroke-width="4" stroke-dasharray="5 5"\/>/,
		);
		expect(textElement(drawn, "+name")).toContain('fill="#402"');
		// The name stays legible on the strip, which takes the outline's colour.
		expect(textElement(drawn, "Animal")).toContain('fill="#ffffff"');
	});

	test("classDef styles reach a class through :::, cssClass, and default", () => {
		const drawn = svg(
			'class A:::warm\nclass B\nclass C\ncssClass "B" warm\nclassDef warm fill:#f96\nclassDef default stroke:#00f',
		);
		expect(drawn.match(/fill="#f96" stroke="#00f"/g)).toHaveLength(2);
		expect(drawn.match(/fill="#ffffff" stroke="#00f"/g)).toHaveLength(1);
	});

	test("a class with a fill and no members has a body to show it in", () => {
		const plain = boxes("class A").A;
		const filled = boxes("class A\nstyle A fill:#f9f").A;
		expect(filled?.h).toBeGreaterThan(plain?.h ?? 0);
	});

	test("a style's own italics give way to a member's classifier", () => {
		const drawn = svg(
			"class A {\n  one()$\n}\nstyle A font-style:italic,text-decoration:overline",
		);
		const member = textElement(drawn, "one()");
		expect(member).toContain('font-style="italic"');
		expect(member.match(/text-decoration=/g)).toHaveLength(1);
		expect(member).toContain('text-decoration="underline"');
	});
});

describe("interaction", () => {
	test("a link wraps the class, with its tooltip and target", () => {
		const drawn = svg(
			'class Shape\nlink Shape "https://www.github.com" "This is a tooltip" _blank',
		);
		expect(drawn).toMatch(
			/<a href="https:\/\/www\.github\.com" target="_blank"><title>This is a tooltip<\/title><rect /,
		);
		expect(drawn).toContain("</a>");
	});

	test("a callback is carried as data, with its arguments", () => {
		const drawn = svg(
			'class A\nclass B\ncallback A "run" "tip"\nclick B call go(1, 2)',
		);
		expect(drawn).toContain('<g data-callback="run"><title>tip</title>');
		expect(drawn).toContain('<g data-callback="go" data-callback-args="1, 2">');
	});

	test("an address that would run script is not written", () => {
		const drawn = svg('class A\nlink A "javascript:alert(1)"');
		expect(drawn).toContain('<a href="#">');
		expect(drawn).not.toContain("javascript:");
	});
});

describe("direction", () => {
	const placedFor = (direction: string) => {
		const { A, B } = boxes(`direction ${direction}\nA --> B`);
		if (!A || !B) throw new Error("boxes missing");
		return { A, B };
	};

	test("the class written first comes first along the direction", () => {
		const tb = placedFor("TB");
		expect(tb.A.y + tb.A.h).toBeLessThanOrEqual(tb.B.y);
		const bt = placedFor("BT");
		expect(bt.B.y + bt.B.h).toBeLessThanOrEqual(bt.A.y);
		const lr = placedFor("LR");
		expect(lr.A.x + lr.A.w).toBeLessThanOrEqual(lr.B.x);
		const rl = placedFor("RL");
		expect(rl.B.x + rl.B.w).toBeLessThanOrEqual(rl.A.x);
	});

	test("classes stay the right way up, and edges run between facing sides", () => {
		const source =
			"direction LR\nclass A {\n  +int one\n  +int two\n  +three() void\n}\nA --> B";
		const { A, B } = boxes(source);
		if (!A || !B) throw new Error("boxes missing");
		expect(A.w).toBeGreaterThan(A.h);
		const line =
			/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"[^>]*marker-end/.exec(
				render(ast(source)),
			);
		expect(Number(line?.[1])).toBe(A.x + A.w);
		expect(Number(line?.[3])).toBe(B.x);
		expect(line?.[2]).toBe(line?.[4]);
	});

	test("namespaces, notes, interfaces, self and back edges draw cleanly every way", () => {
		for (const direction of ["TB", "BT", "LR", "RL"]) {
			const diagram = ast(
				`direction ${direction}
namespace Shop {
  class Order {
    +total() Money
  }
  class Line
}
class Customer
Customer "1" --> "*" Order : places
Order *-- Line : has
Line --> Order : part of
Order --> Order : follows
Receipt ()-- Order
note for Customer "Pays."`,
			);
			const renderer = new ClassRenderer(diagram);
			expect(findProblems(renderer.diagnostics()), direction).toEqual([]);
			expect(texts(renderer.render())).toEqual(
				expect.arrayContaining([
					"places",
					"has",
					"follows",
					"Receipt",
					"Pays.",
				]),
			);
		}
	});
});

describe("accessibility", () => {
	test("accTitle and accDescr name the SVG and are not drawn", () => {
		const drawn = svg("accTitle: My Title\naccDescr: My Description\nclass A");
		expect(drawn).toContain("<title>My Title</title>");
		expect(drawn).toContain("<desc>My Description</desc>");
		expect(texts(drawn)).toEqual(["A"]);
	});

	test("a front-matter title is drawn above the diagram", () => {
		const drawn = render(
			assertOk(parse("---\ntitle: Animal example\n---\nclassDiagram\nclass A")),
		);
		expect(texts(drawn)).toEqual(["Animal example", "A"]);
	});
});

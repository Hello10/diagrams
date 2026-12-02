/**
 * flowchart/flowchartShapes.test.ts
 *
 * Unit tests for the Mermaid 12.4.0 expanded node shapes: name resolution,
 * sizing, and the geometry `renderShape` emits.
 */

import {
	canonicalShape,
	MERMAID_SHAPES,
	type MermaidShape,
	renderShape,
	type ShapeBox,
	type ShapePaint,
	shapeHidesLabel,
	shapeLabelCenter,
	shapeSize,
} from "./flowchartShapes.ts";

/** The "Complete List of New Shapes" table of Mermaid 12.4.0's flowchart
 * docs: short name, then the "Alias Supported" column as written there
 * (some rows list the short name as its own alias). */
const TABLE: readonly (readonly [string, readonly string[]])[] = [
	["bang", ["bang"]],
	["browser", []],
	["bucket", []],
	["notch-rect", ["card", "notched-rectangle"]],
	["cloud", ["cloud"]],
	["hourglass", ["collate", "hourglass"]],
	["bolt", ["com-link", "lightning-bolt"]],
	["brace", ["brace-l", "comment"]],
	["brace-r", []],
	["braces", []],
	["console", []],
	["lean-r", ["in-out", "lean-right"]],
	["lean-l", ["lean-left", "out-in"]],
	["datastore", ["data-store"]],
	["cyl", ["cylinder", "database", "db"]],
	["diam", ["decision", "diamond", "question"]],
	["delay", ["half-rounded-rectangle"]],
	["h-cyl", ["das", "horizontal-cylinder"]],
	["lin-cyl", ["disk", "lined-cylinder"]],
	["curv-trap", ["curved-trapezoid", "display"]],
	["div-rect", ["div-proc", "divided-process", "divided-rectangle"]],
	["doc", ["doc", "document"]],
	["rounded", ["event"]],
	["tri", ["extract", "triangle"]],
	["folder", ["directory"]],
	["fork", ["join"]],
	["win-pane", ["internal-storage", "window-pane"]],
	["f-circ", ["filled-circle", "junction"]],
	["lin-doc", ["lined-document"]],
	[
		"lin-rect",
		["lin-proc", "lined-process", "lined-rectangle", "shaded-process"],
	],
	["notch-pent", ["loop-limit", "notched-pentagon"]],
	["flip-tri", ["flipped-triangle", "manual-file"]],
	["sl-rect", ["manual-input", "sloped-rectangle"]],
	["trap-t", ["inv-trapezoid", "manual", "trapezoid-top"]],
	["docs", ["documents", "st-doc", "stacked-document"]],
	["st-rect", ["processes", "procs", "stacked-rectangle"]],
	["odd", []],
	["flag", ["paper-tape"]],
	["person", []],
	["hex", ["hexagon", "prepare"]],
	["trap-b", ["priority", "trapezoid", "trapezoid-bottom"]],
	["rect", ["proc", "process", "rectangle"]],
	["circle", ["circ"]],
	["sm-circ", ["small-circle", "start"]],
	["dbl-circ", ["double-circle"]],
	["fr-circ", ["framed-circle", "stop"]],
	["bow-rect", ["bow-tie-rectangle", "stored-data"]],
	["fr-rect", ["framed-rectangle", "subproc", "subprocess", "subroutine"]],
	["cross-circ", ["crossed-circle", "summary"]],
	["tag-doc", ["tag-doc", "tagged-document"]],
	["tag-rect", ["tag-proc", "tagged-process", "tagged-rectangle"]],
	["stadium", ["pill", "terminal"]],
	["text", []],
];

/** The shapes that also have a bracket form. */
const BRACKET = [
	"rect",
	"rounded",
	"stadium",
	"fr-rect",
	"cyl",
	"circle",
	"dbl-circ",
	"diam",
	"hex",
	"lean-r",
	"lean-l",
	"trap-b",
	"trap-t",
	"odd",
];

/** Shapes Mermaid draws without a label. */
const LABEL_LESS = [
	"sm-circ",
	"f-circ",
	"fr-circ",
	"cross-circ",
	"fork",
	"hourglass",
	"bolt",
];

/** Shapes drawn as a circle whatever the box. */
const ROUND: readonly string[] = ["sm-circ", "f-circ", "fr-circ", "cross-circ"];

/** Every shape this module draws. */
const EXPANDED = MERMAID_SHAPES.filter((shape) => !BRACKET.includes(shape));

const PAINT: ShapePaint = {
	fill: "#ffffff",
	stroke: "#1f2937",
	strokeWidth: 1.2,
	extra: "",
};

/** Label sizes to size each shape for: none, one short line, one long line,
 * several lines. */
const LABELS: readonly (readonly [number, number])[] = [
	[0, 0],
	[58, 14],
	[194.4, 14],
	[120, 62],
];

/** Boxes that owe nothing to `shapeSize`: roomy, square, tall, tiny. */
const ODD_BOXES: readonly ShapeBox[] = [
	{ x: 240.5, y: 310.25, width: 200, height: 90 },
	{ x: 240.5, y: 310.25, width: 44, height: 44 },
	{ x: 240.5, y: 310.25, width: 50, height: 130 },
	{ x: 240.5, y: 310.25, width: 9, height: 7 },
];

/** The box a shape gets for a label, placed away from the origin so that a
 * length mistaken for a coordinate falls outside it. */
function boxFor(
	shape: MermaidShape,
	label: readonly [number, number],
): ShapeBox {
	return { x: 240.5, y: 310.25, ...shapeSize(shape, label[0], label[1]) };
}

function boxesFor(shape: MermaidShape): ShapeBox[] {
	return [...LABELS.map((label) => boxFor(shape, label)), ...ODD_BOXES];
}

type Point = readonly [number, number];

/** How many numbers each path command takes. Only absolute commands whose
 * points bound the curve are allowed: a Bézier lies inside the hull of its
 * control points, so checking the points checks the curve. */
const PATH_ARITY: Record<string, number> = { M: 2, L: 2, C: 6, Q: 4, Z: 0 };

function pathPoints(d: string): Point[] {
	const points: Point[] = [];
	for (const [, command, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
		const arity = PATH_ARITY[command ?? ""];
		if (arity === undefined) {
			throw new Error(`unexpected path command "${command}" in "${d}"`);
		}
		const numbers = (args ?? "")
			.split(/[\s,]+/)
			.filter((token) => token !== "")
			.map(Number);
		if (numbers.length !== arity) {
			throw new Error(`"${command}" takes ${arity} numbers in "${d}"`);
		}
		for (let i = 0; i < numbers.length; i += 2) {
			points.push([numbers[i] ?? Number.NaN, numbers[i + 1] ?? Number.NaN]);
		}
	}
	return points;
}

/** Every point that bounds an SVG element `renderShape` may emit. */
function elementPoints(element: string): Point[] {
	const match = /^<([a-z]+)((?: [a-z0-9-]+="[^"]*")*)\/>$/.exec(element);
	if (!match) throw new Error(`not a self-closed SVG element: ${element}`);
	const tag = match[1] ?? "";
	const attrs = new Map<string, string>();
	for (const [, name, value] of (match[2] ?? "").matchAll(
		/ ([a-z0-9-]+)="([^"]*)"/g,
	)) {
		attrs.set(name ?? "", value ?? "");
	}
	const number = (name: string): number => {
		const value = attrs.get(name);
		if (value === undefined) throw new Error(`<${tag}> lacks ${name}`);
		return Number(value);
	};
	switch (tag) {
		case "path":
			return pathPoints(attrs.get("d") ?? "");
		case "rect":
			return [
				[number("x"), number("y")],
				[number("x") + number("width"), number("y") + number("height")],
			];
		case "circle":
			return [
				[number("cx") - number("r"), number("cy") - number("r")],
				[number("cx") + number("r"), number("cy") + number("r")],
			];
		case "line":
			return [
				[number("x1"), number("y1")],
				[number("x2"), number("y2")],
			];
		default:
			throw new Error(`unexpected element <${tag}>`);
	}
}

function shapePoints(shape: MermaidShape, box: ShapeBox): Point[] {
	return renderShape(shape, box, PAINT).flatMap(elementPoints);
}

describe("canonicalShape", () => {
	test("lists every short name of the table once", () => {
		expect([...MERMAID_SHAPES].sort()).toEqual(
			TABLE.map(([short]) => short).sort(),
		);
		expect(new Set(MERMAID_SHAPES).size).toBe(53);
	});

	test.each(TABLE)("resolves %s and its aliases", (short, aliases) => {
		expect(canonicalShape(short)).toBe(short);
		for (const alias of aliases) {
			expect(canonicalShape(alias)).toBe(short);
		}
	});

	test("ignores case and surrounding space", () => {
		expect(canonicalShape("Manual-File")).toBe("flip-tri");
		expect(canonicalShape("DOCS")).toBe("docs");
		expect(canonicalShape(" lin-cyl ")).toBe("lin-cyl");
	});

	test("gives undefined for an unknown name", () => {
		expect(canonicalShape("not-a-shape")).toBeUndefined();
		expect(canonicalShape("")).toBeUndefined();
		expect(canonicalShape("toString")).toBeUndefined();
	});
});

describe("the bracket shapes", () => {
	test("leave 39 shapes that only a name gives", () => {
		expect(EXPANDED).toHaveLength(39);
	});

	test("are sized as plain nodes, a line taller for each further line", () => {
		expect(shapeSize("rect", 58, 15)).toEqual({ width: 94, height: 40 });
		expect(shapeSize("rect", 58, 45)).toEqual({ width: 94, height: 70 });
		expect(shapeSize("cyl", 0, 15)).toEqual({ width: 60, height: 64 });
		expect(shapeSize("circle", 0, 15)).toEqual({ width: 48, height: 48 });
		expect(shapeSize("diam", 200, 15).height).toBe(120);
	});

	test("are each drawn, the ellipse with them", () => {
		const box = { x: 0, y: 0, width: 94, height: 40 };
		for (const shape of [...BRACKET, "ellipse"] as const) {
			const drawn = renderShape(shape as never, box, PAINT);
			expect(drawn.length).toBeGreaterThan(0);
			expect(drawn.join("")).not.toMatch(/NaN|undefined/);
		}
		expect(renderShape("rect", box, PAINT)).toEqual([
			'<rect x="0" y="0" width="94" height="40" fill="#ffffff" stroke="#1f2937" stroke-width="1.2"/>',
		]);
		expect(shapeLabelCenter("rect", box)).toEqual({ cx: 47, cy: 20 });
		expect(shapeLabelCenter("cyl", box).cy).toBeGreaterThan(20);
		expect(shapeHidesLabel("rect")).toBe(false);
	});
});

describe("shapeHidesLabel", () => {
	test("is true for exactly the label-less shapes", () => {
		expect(MERMAID_SHAPES.filter(shapeHidesLabel).sort()).toEqual(
			[...LABEL_LESS].sort(),
		);
	});
});

describe.each(EXPANDED)("%s", (shape) => {
	test("has a positive finite size for any label", () => {
		for (const [labelWidth, labelHeight] of LABELS) {
			const { width, height } = shapeSize(shape, labelWidth, labelHeight);
			expect(Number.isFinite(width)).toBe(true);
			expect(Number.isFinite(height)).toBe(true);
			expect(width).toBeGreaterThan(0);
			expect(height).toBeGreaterThan(0);
		}
	});

	test("grows with its label, unless it shows none", () => {
		const small = shapeSize(shape, 58, 14);
		const large = shapeSize(shape, 194.4, 62);
		if (shapeHidesLabel(shape)) {
			expect(large).toEqual(small);
		} else {
			expect(large.width).toBeGreaterThan(small.width);
			expect(large.height).toBeGreaterThan(small.height);
		}
	});

	test("draws at least one well-formed element", () => {
		for (const box of boxesFor(shape)) {
			const elements = renderShape(shape, box, PAINT);
			if (shape === "text") {
				expect(elements).toEqual([]);
				continue;
			}
			expect(elements.length).toBeGreaterThan(0);
			for (const element of elements) {
				expect(element).not.toMatch(/NaN|undefined|Infinity|null/);
				// At most two decimals, and never exponent notation.
				expect(element).not.toMatch(/\d\.\d{3,}|\de[-+]?\d/);
				expect(elementPoints(element).length).toBeGreaterThan(0);
			}
		}
	});

	test("stays inside its box", () => {
		for (const box of boxesFor(shape)) {
			for (const [px, py] of shapePoints(shape, box)) {
				expect(px).toBeGreaterThanOrEqual(box.x - 1);
				expect(px).toBeLessThanOrEqual(box.x + box.width + 1);
				expect(py).toBeGreaterThanOrEqual(box.y - 1);
				expect(py).toBeLessThanOrEqual(box.y + box.height + 1);
			}
		}
	});

	test("reaches every edge of its box", () => {
		// A text block draws nothing, and a single brace leaves the far
		// side of its box to the comment text.
		if (shape === "text" || shape === "brace" || shape === "brace-r") return;
		// A circle stays round, so it only fills the square box it asks for.
		const boxes = ROUND.includes(shape)
			? LABELS.map((label) => boxFor(shape, label))
			: boxesFor(shape);
		for (const box of boxes) {
			const points = shapePoints(shape, box);
			const xs = points.map(([px]) => px);
			const ys = points.map(([, py]) => py);
			expect(Math.min(...xs)).toBeLessThanOrEqual(box.x + 1);
			expect(Math.max(...xs)).toBeGreaterThanOrEqual(box.x + box.width - 1);
			expect(Math.min(...ys)).toBeLessThanOrEqual(box.y + 1);
			expect(Math.max(...ys)).toBeGreaterThanOrEqual(box.y + box.height - 1);
		}
	});

	test("keeps its label inside the box", () => {
		for (const label of LABELS) {
			const box = boxFor(shape, label);
			const { cx, cy } = shapeLabelCenter(shape, box);
			expect(Number.isFinite(cx)).toBe(true);
			expect(Number.isFinite(cy)).toBe(true);
			if (shapeHidesLabel(shape)) continue;
			expect(cx - label[0] / 2).toBeGreaterThanOrEqual(box.x);
			expect(cx + label[0] / 2).toBeLessThanOrEqual(box.x + box.width);
			expect(cy - label[1] / 2).toBeGreaterThanOrEqual(box.y);
			expect(cy + label[1] / 2).toBeLessThanOrEqual(box.y + box.height);
		}
	});

	test("is deterministic", () => {
		const box = boxFor(shape, [58, 14]);
		expect(renderShape(shape, box, PAINT)).toEqual(
			renderShape(shape, box, PAINT),
		);
	});

	test("paints with the given stroke and outline attributes", () => {
		if (shape === "text") return;
		const elements = renderShape(shape, boxFor(shape, [58, 14]), {
			fill: "#fde68a",
			stroke: "#b45309",
			strokeWidth: 2.5,
			extra: ' stroke-dasharray="5 5"',
		});
		const svg = elements.join("");
		expect(svg).toContain("#b45309");
		expect(svg).toContain('stroke-width="2.5"');
		expect(svg).toContain(' stroke-dasharray="5 5"');
		expect(svg).not.toContain("#1f2937");
		expect(svg).not.toContain("#ffffff");
	});
});

describe("renderShape", () => {
	const box = { x: 10, y: 20, width: 100, height: 40 };
	const paint = ' fill="#ffffff" stroke="#1f2937" stroke-width="1.2"';
	const line = ' fill="none" stroke="#1f2937" stroke-width="1.2"';

	test("draws a triangle with its apex at the middle of the top edge", () => {
		expect(renderShape("tri", box, PAINT)).toEqual([
			`<path d="M 60 20 L 110 60 L 10 60 Z"${paint}/>`,
		]);
	});

	test("draws a divided rectangle as a rectangle and a line", () => {
		expect(renderShape("div-rect", box, PAINT)).toEqual([
			`<rect x="10" y="20" width="100" height="40"${paint}/>`,
			`<line x1="10" y1="28" x2="110" y2="28"${line}/>`,
		]);
	});

	test("draws a data store's top and bottom borders only", () => {
		expect(renderShape("datastore", box, PAINT)).toEqual([
			'<rect x="10" y="20" width="100" height="40" fill="#ffffff" stroke="none"/>',
			`<line x1="10" y1="20" x2="110" y2="20"${line}/>`,
			`<line x1="10" y1="60" x2="110" y2="60"${line}/>`,
		]);
	});

	test("fills the fork bar and the junction with the stroke colour", () => {
		const solid = ' fill="#1f2937" stroke="#1f2937" stroke-width="1.2"';
		expect(
			renderShape("fork", { x: 0, y: 0, width: 70, height: 10 }, PAINT),
		).toEqual([`<rect x="0" y="0" width="70" height="10"${solid}/>`]);
		expect(
			renderShape("f-circ", { x: 0, y: 0, width: 14, height: 14 }, PAINT),
		).toEqual([`<circle cx="7" cy="7" r="7"${solid}/>`]);
	});

	test("stacks three copies for the stacked shapes", () => {
		expect(renderShape("st-rect", box, PAINT)).toHaveLength(3);
		expect(renderShape("docs", box, PAINT)).toHaveLength(3);
	});

	test("touches the middle of all four box edges where the shape allows", () => {
		// Each of these has an outline vertex at the middle of every edge.
		for (const shape of ["cloud", "bang", "braces"] as const) {
			const points = shapePoints(shape, box);
			for (const [mx, my] of [
				[60, 20],
				[60, 60],
				[10, 40],
				[110, 40],
			] as const) {
				if (shape === "braces" && mx === 60) continue;
				expect(
					points.some(
						([px, py]) => Math.abs(px - mx) < 0.5 && Math.abs(py - my) < 0.5,
					),
				).toBe(true);
			}
		}
	});

	test("escapes paint colours", () => {
		const [element] = renderShape("tri", box, {
			...PAINT,
			fill: 'a"b',
		});
		expect(element).toContain('fill="a&quot;b"');
	});
});

describe("shapeLabelCenter", () => {
	const box = { x: 0, y: 0, width: 100, height: 60 };

	test("is the box centre for a shape with nothing in the way", () => {
		expect(shapeLabelCenter("notch-rect", box)).toEqual({ cx: 50, cy: 30 });
		expect(shapeLabelCenter("cloud", box)).toEqual({ cx: 50, cy: 30 });
	});

	test("moves below a title bar, a tab or a head", () => {
		for (const shape of ["browser", "console", "folder", "person"] as const) {
			const { cx, cy } = shapeLabelCenter(shape, box);
			expect(cx).toBe(50);
			expect(cy).toBeGreaterThan(30);
		}
	});

	test("moves above a wavy bottom edge", () => {
		for (const shape of ["doc", "tag-doc", "lin-doc"] as const) {
			expect(shapeLabelCenter(shape, box).cy).toBeLessThan(30);
		}
	});

	test("moves away from a single brace", () => {
		expect(shapeLabelCenter("brace", box).cx).toBeGreaterThan(50);
		expect(shapeLabelCenter("brace-r", box).cx).toBeLessThan(50);
		expect(shapeLabelCenter("braces", box).cx).toBe(50);
	});

	test("sits near the base of a triangle", () => {
		expect(shapeLabelCenter("tri", box).cy).toBeGreaterThan(30);
		expect(shapeLabelCenter("flip-tri", box).cy).toBeLessThan(30);
	});
});

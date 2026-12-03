/**
 * What the SequenceRenderer draws, read back from the SVG: each arrow, each
 * participant symbol, boxes, frames, creation and destruction, activations,
 * numbering, and text that takes more than one line.
 */

import { COLOR_ACTIVATION_FILL, COLOR_NOTE_FILL } from "../../style.ts";
import { SequenceParser } from "./SequenceParser.ts";
import { SequenceRenderer } from "./SequenceRenderer.ts";

/** Statements under `sequenceDiagram`, one per line. */
function d(...lines: string[]): string {
	return ["sequenceDiagram", ...lines.map((line) => `  ${line}`)].join("\n");
}

function svgOf(src: string): string {
	const result = new SequenceParser(src).parse();
	if (!result.ok) {
		throw new Error(
			`Parse failed: ${result.errors.map((e) => e.message).join("; ")}`,
		);
	}
	return new SequenceRenderer(result.ast).render();
}

/** The SVG without its `<defs>`: what is drawn, not what is defined. */
function bodyOf(src: string): string {
	return svgOf(src).replace(/<defs>[\s\S]*?<\/defs>/, "");
}

function defsOf(src: string): string {
	return /<defs>([\s\S]*?)<\/defs>/.exec(svgOf(src))?.[1] ?? "";
}

type Element = { tag: string; attrs: Record<string, string>; text: string };

/** Every element of the body, with its attributes and its text. */
function elements(src: string): Element[] {
	const out: Element[] = [];
	const pattern = /<(\w+)((?:\s+[\w-]+="[^"]*")*)\s*(?:\/>|>([^<]*))/g;
	const body = bodyOf(src);
	for (let m = pattern.exec(body); m; m = pattern.exec(body)) {
		const attrs: Record<string, string> = {};
		for (const a of (m[2] ?? "").matchAll(/([\w-]+)="([^"]*)"/g)) {
			attrs[a[1] ?? ""] = a[2] ?? "";
		}
		out.push({ tag: m[1] ?? "", attrs, text: m[3] ?? "" });
	}
	return out;
}

const of = (src: string, tag: string) =>
	elements(src).filter((e) => e.tag === tag);

/** The text the SVG shows, one entry per `<text>` or `<tspan>` run. */
function texts(src: string): string[] {
	return elements(src)
		.filter((e) => e.tag === "text" || e.tag === "tspan")
		.map((e) =>
			e.text
				.replace(/&lt;/g, "<")
				.replace(/&gt;/g, ">")
				.replace(/&quot;/g, '"')
				.replace(/&amp;/g, "&"),
		)
		.filter(Boolean);
}

/** The line or path of the one message in `src`. */
function messageLine(src: string): Element {
	const line = elements(src).find(
		(e) =>
			(e.tag === "line" || e.tag === "path") &&
			e.attrs.stroke === "#333" &&
			e.attrs["stroke-width"] === "1",
	);
	if (!line) throw new Error("no message line");
	return line;
}

const lifelines = (src: string) =>
	of(src, "line").filter((e) => e.attrs["stroke-dasharray"] === "4,4");

/** A numeric attribute. One that is missing fails the test, so that no
 * comparison passes on two things that are both absent. */
function num(value: string | undefined): number {
	const n = Number(value);
	if (value === undefined || Number.isNaN(n)) {
		throw new Error(`Expected a number, found ${value}`);
	}
	return n;
}

// ─── Arrows ───────────────────────────────────────────────────────────────────

describe("arrows", () => {
	const arrow = (a: string) =>
		messageLine(d("participant A", "participant B", `A${a}B: hi`));

	const CASES: [string, string | undefined, string | undefined][] = [
		["->", undefined, undefined],
		["->>", undefined, "arr"],
		["<<->>", "arr-start", "arr"],
		["-x", undefined, "arr-cross"],
		["-)", undefined, "arr-open"],
		["-|\\", undefined, "arr-half-top"],
		["-|/", undefined, "arr-half-bottom"],
		["-\\\\", undefined, "arr-stick-top"],
		["-//", undefined, "arr-stick-bottom"],
		["/|-", "arr-half-top-start", undefined],
		["\\|-", "arr-half-bottom-start", undefined],
		["//-", "arr-stick-top-start", undefined],
		["\\\\-", "arr-stick-bottom-start", undefined],
	];
	const url = (id: string | undefined) => (id ? `url(#${id})` : undefined);

	for (const [solid, start, end] of CASES) {
		const dotted = solid.replace("-", "--");
		test(`${solid} and ${dotted}`, () => {
			const a = arrow(solid);
			expect(a.attrs["marker-start"]).toBe(url(start));
			expect(a.attrs["marker-end"]).toBe(url(end));
			expect(a.attrs["stroke-dasharray"]).toBeUndefined();

			const b = arrow(dotted);
			expect(b.attrs["marker-start"]).toBe(url(start));
			expect(b.attrs["marker-end"]).toBe(url(end));
			expect(b.attrs["stroke-dasharray"]).toBe("6,3");
		});
	}

	test("every marker in use is defined, and no other", () => {
		const ids = (src: string) =>
			[...defsOf(src).matchAll(/<marker id="([^"]+)"/g)].map((m) => m[1]);
		expect(ids(d("A->B: plain"))).toEqual(["arr"]);
		expect(ids(d("A-xB: a", "A--)B: b", "A<<->>B: c", "A//-B: d"))).toEqual([
			"arr",
			"arr-cross",
			"arr-open",
			"arr-start",
			"arr-stick-top-start",
		]);
	});

	test("a head at the start of a line is the mirror image of one at the end", () => {
		const defs = defsOf(d("A-|\\B: a", "A/|-B: b"));
		expect(defs).toContain('<path d="M 0 0 L 10 5 L 0 5 z"');
		expect(defs).toContain('<path d="M 10 0 L 0 5 L 10 5 z"');
	});

	test("a self-message is a path that leaves and returns to its lifeline", () => {
		const path = messageLine(d("John->>John: think"));
		expect(path.tag).toBe("path");
		expect(path.attrs["marker-end"]).toBe("url(#arr)");
		const xs = [...(path.attrs.d ?? "").matchAll(/[ML] ([\d.]+)/g)].map((m) =>
			Number(m[1]),
		);
		expect(xs[0]).toBe(xs[3]);
		expect(xs[1]).toBeGreaterThan(xs[0] ?? 0);
	});

	test("a central connection is a dot on the lifeline, where the line stops", () => {
		const plain = d("participant Alice", "participant John");
		const dots = (line: string) => of(`${plain}\n  ${line}`, "circle");
		const [alice, john] = lifelines(plain).map((l) => num(l.attrs.x1));

		const to = dots("Alice->>()John: hi");
		expect(to.map((c) => num(c.attrs.cx))).toEqual([john]);
		const line = messageLine(`${plain}\n  Alice->>()John: hi`);
		expect(num(line.attrs.x2)).toBe((john ?? 0) - num(to[0]?.attrs.r));

		expect(dots("Alice()->>John: hi").map((c) => num(c.attrs.cx))).toEqual([
			alice,
		]);
		expect(dots("John()->>()Alice: hi").map((c) => num(c.attrs.cx))).toEqual([
			john,
			alice,
		]);
		expect(dots("Alice->>John: hi")).toHaveLength(0);
	});
});

// ─── Participants ─────────────────────────────────────────────────────────────

describe("participants", () => {
	const KINDS = [
		"participant",
		"actor",
		"boundary",
		"control",
		"entity",
		"database",
		"collections",
		"queue",
	];
	const declare = (kind: string) =>
		kind === "participant" || kind === "actor"
			? `${kind} Alice`
			: `participant Alice@{ "type": "${kind}" }`;
	/** The symbol alone: the diagram without what every kind shares. */
	const symbol = (kind: string) =>
		elements(d(declare(kind)))
			.filter((e) => e.tag !== "text" && e.attrs["stroke-dasharray"] !== "4,4")
			.map((e) => `${e.tag} ${e.attrs.d ?? e.attrs.r ?? e.attrs.width}`)
			.join("|")
			.replace(/[\d.]+/g, "n");

	test("each of the eight kinds has a symbol of its own", () => {
		const drawn = KINDS.map(symbol);
		expect(new Set(drawn).size).toBe(KINDS.length);
	});

	test("a participant is a filled box with its label inside", () => {
		const src = d("participant Alice");
		const boxes = of(src, "rect");
		expect(boxes).toHaveLength(2);
		expect(of(src, "text").map((t) => t.attrs.fill)).toEqual([
			"#ffffff",
			"#ffffff",
		]);
	});

	test("an actor is a stick figure with its label underneath", () => {
		const src = d("actor Alice");
		expect(of(src, "rect")).toHaveLength(0);
		const [head] = of(src, "circle");
		const [label] = of(src, "text");
		expect(head).toBeDefined();
		expect(num(label?.attrs.y)).toBeGreaterThan(num(head?.attrs.cy));
		expect(label?.attrs.fill).toBe("#333");
		expect(of(src, "path")[0]?.attrs.d?.match(/M/g)).toHaveLength(4);
	});

	test("the label is the alias, on as many lines as it has", () => {
		const one = d("participant A as Alice");
		const two = d("participant A as Alice<br/>Johnson");
		expect(texts(one)).toEqual(["Alice", "Alice"]);
		expect(texts(two)).toEqual(["Alice", "Johnson", "Alice", "Johnson"]);
		// The row of participants is taller, and the lifeline starts lower.
		expect(num(of(two, "rect")[0]?.attrs.height)).toBeGreaterThan(
			num(of(one, "rect")[0]?.attrs.height),
		);
		expect(num(lifelines(two)[0]?.attrs.y1)).toBeGreaterThan(
			num(lifelines(one)[0]?.attrs.y1),
		);
	});

	test("participants are drawn again at the foot unless mirrorActors is off", () => {
		const body = d("Alice->Bob: Hello");
		expect(texts(body).filter((t) => t === "Alice")).toHaveLength(2);
		const off = `%%{init: {'sequence': {'mirrorActors': false}}}%%\n${body}`;
		expect(texts(off).filter((t) => t === "Alice")).toHaveLength(1);
		const height = (src: string) =>
			num(/<svg[^>]* height="([\d.]+)"/.exec(svgOf(src))?.[1]);
		expect(height(off)).toBeLessThan(height(body));
	});

	test("a wide label widens its box and moves the next lifeline away", () => {
		const narrow = d("participant A", "participant B");
		const wide = d(
			"participant A as The Authentication Service",
			"participant B",
		);
		expect(num(of(wide, "rect")[0]?.attrs.width)).toBeGreaterThan(100);
		expect(num(lifelines(wide)[1]?.attrs.x1)).toBeGreaterThan(
			num(lifelines(narrow)[1]?.attrs.x1),
		);
	});

	test("links, properties, and details are not drawn", () => {
		const plain = d("participant Alice", "Alice->>Bob: hi");
		const withMenu = d(
			"participant Alice",
			"link Alice: Dashboard @ https://dashboard.contoso.com/alice",
			'properties Alice: {"class": "internal"}',
			"details Alice: card",
			"Alice->>Bob: hi",
		);
		expect(svgOf(withMenu)).toBe(svgOf(plain));
	});
});

// ─── Creation and destruction ─────────────────────────────────────────────────

describe("create and destroy", () => {
	const src = d(
		"Alice->>Bob: Hello Bob",
		"create participant Carl",
		"Alice->>Carl: Hi Carl!",
		"destroy Carl",
		"Alice-xCarl: We are too many",
		"Alice->>Bob: after",
	);
	const rects = of(src, "rect");
	const [alice, bob, carl] = lifelines(src);

	test("a created participant's box is drawn once, at the message that creates it", () => {
		expect(texts(src).filter((t) => t === "Carl")).toHaveLength(1);
		expect(texts(src).filter((t) => t === "Bob")).toHaveLength(2);
		const top = num(rects[0]?.attrs.y);
		const carlBox = rects.find(
			(r) =>
				num(r.attrs.x) < num(carl?.attrs.x1) &&
				num(r.attrs.x) > num(bob?.attrs.x1),
		);
		expect(num(carlBox?.attrs.y)).toBeGreaterThan(top);
		// The creating arrow stops at the side of the box, not at the lifeline.
		const creating = of(src, "line").filter((l) => l.attrs["marker-end"])[1];
		expect(num(creating?.attrs.x2)).toBe(num(carlBox?.attrs.x));
		expect(num(creating?.attrs.y1)).toBe(
			num(carlBox?.attrs.y) + num(carlBox?.attrs.height) / 2,
		);
	});

	test("its lifeline starts under that box and ends at the destroying message", () => {
		expect(num(carl?.attrs.y1)).toBeGreaterThan(num(alice?.attrs.y1));
		expect(num(carl?.attrs.y2)).toBeLessThan(num(alice?.attrs.y2));
		const destroying = of(src, "line").find(
			(l) => l.attrs["marker-end"] === "url(#arr-cross)",
		);
		expect(num(carl?.attrs.y2)).toBe(num(destroying?.attrs.y1));
	});

	test("the end of a destroyed lifeline is marked with a cross", () => {
		const cross = of(src, "path").find((p) => p.attrs["stroke-width"] === "2");
		const x = num(carl?.attrs.x1);
		const y = num(carl?.attrs.y2);
		expect(cross?.attrs.d).toBe(
			`M ${x - 7} ${y - 7} L ${x + 7} ${y + 7} M ${x + 7} ${y - 7} L ${x - 7} ${y + 7}`,
		);
	});

	test("the sender of a message can be the one destroyed", () => {
		const sender = d(
			"Alice->>Bob: hi",
			"destroy Bob",
			"Bob->>Alice: I agree",
			"Alice->>Alice: alone",
		);
		const [a, b] = lifelines(sender);
		expect(num(b?.attrs.y2)).toBeLessThan(num(a?.attrs.y2));
		expect(texts(sender).filter((t) => t === "Bob")).toHaveLength(1);
	});
});

// ─── Boxes ────────────────────────────────────────────────────────────────────

describe("boxes", () => {
	const inBox = (header: string) =>
		d(
			header,
			"participant A",
			"participant J",
			"end",
			"participant B",
			"A->>J: Hello",
			"J->>B: Hello",
		);
	const boxRect = (header: string) =>
		of(inBox(header), "rect").find((r) => r.attrs.stroke === "#9ca3af");

	test("a box is drawn behind its participants, from above the top row to below the bottom one", () => {
		const src = inBox("box Purple Alice & John");
		const all = of(src, "rect");
		const box = boxRect("box Purple Alice & John");
		expect(all[0]).toEqual(box);
		const [a, j, b] = lifelines(src).map((l) => num(l.attrs.x1));
		const left = num(box?.attrs.x);
		const right = left + num(box?.attrs.width);
		expect(left).toBeLessThan((a ?? 0) - 50);
		expect(right).toBeGreaterThan((j ?? 0) + 50);
		expect(right).toBeLessThan((b ?? 0) - 50);
		const symbols = all.filter((r) => r.attrs.fill === "#1f2937");
		const top = Math.min(...symbols.map((r) => num(r.attrs.y)));
		const bottom = Math.max(
			...symbols.map((r) => num(r.attrs.y) + num(r.attrs.height)),
		);
		expect(num(box?.attrs.y)).toBeLessThan(top);
		expect(num(box?.attrs.y) + num(box?.attrs.height)).toBeGreaterThan(bottom);
	});

	test("its title is drawn at the top", () => {
		const src = inBox("box Purple Alice & John");
		const title = of(src, "text").find((t) => t.text === "Alice &amp; John");
		expect(title?.attrs["font-weight"]).toBe("bold");
		expect(num(title?.attrs.y)).toBeLessThan(num(of(src, "rect")[1]?.attrs.y));
	});

	test("an opaque colour is laid on as a tint; one with its own alpha is used as written", () => {
		expect(boxRect("box Purple Alice & John")?.attrs).toMatchObject({
			fill: "Purple",
			"fill-opacity": "0.2",
		});
		expect(boxRect("box rgb(33,66,99)")?.attrs).toMatchObject({
			fill: "rgb(33,66,99)",
			"fill-opacity": "0.2",
		});
		expect(boxRect("box hsl(10, 40%, 90%)")?.attrs.fill).toBe(
			"hsl(10, 40%, 90%)",
		);
		const rgba = boxRect("box rgba(33,66,99,0.5)");
		expect(rgba?.attrs.fill).toBe("rgba(33,66,99,0.5)");
		expect(rgba?.attrs["fill-opacity"]).toBeUndefined();
		expect(
			boxRect("box hsla(10, 40%, 90%, 0.5)")?.attrs["fill-opacity"],
		).toBeUndefined();
	});

	test("no colour, or transparent, leaves the box unfilled", () => {
		expect(boxRect("box Another Group")?.attrs.fill).toBe("none");
		expect(boxRect("box transparent Aqua")?.attrs.fill).toBe("none");
		expect(texts(inBox("box transparent Aqua"))).toContain("Aqua");
	});

	test("a long title widens the box and moves the neighbours away", () => {
		const short = inBox("box Team");
		const long = inBox(
			"box The team that owns everything to do with signing in and out",
		);
		const width = (src: string) =>
			num(
				of(src, "rect").find((r) => r.attrs.stroke === "#9ca3af")?.attrs.width,
			);
		expect(width(long)).toBeGreaterThan(width(short));
		expect(num(lifelines(long)[2]?.attrs.x1)).toBeGreaterThan(
			num(lifelines(short)[2]?.attrs.x1),
		);
	});
});

// ─── Frames ───────────────────────────────────────────────────────────────────

describe("frames", () => {
	const tags = (src: string) =>
		of(src, "text")
			.filter((t) => t.attrs["font-size"] === "10")
			.map((t) => t.text);

	test("each block has a frame tagged with its keyword", () => {
		for (const word of ["loop", "opt", "break", "alt", "par", "critical"]) {
			const src = d(`${word} the label`, "  A->>B: hi", "end");
			expect(tags(src)).toEqual([word.toUpperCase()]);
			expect(texts(src)).toContain("the label");
			expect(
				of(src, "rect").filter((r) => r.attrs["stroke-dasharray"] === "4,2"),
			).toHaveLength(1);
		}
	});

	test("par_over is drawn as par", () => {
		const over = d("par_over a", "  A->>B: hi", "end");
		expect(tags(over)).toEqual(["PAR"]);
		expect(svgOf(over)).toBe(svgOf(d("par a", "  A->>B: hi", "end")));
	});

	test("further sections are divided off and tagged: else, and, option", () => {
		const critical = d(
			"critical Establish a connection to the DB",
			"  Service-->DB: connect",
			"option Network timeout",
			"  Service-->Service: Log error",
			"option Credentials rejected",
			"  Service-->Service: Log different error",
			"end",
		);
		expect(tags(critical)).toEqual(["CRITICAL", "option", "option"]);
		expect(texts(critical)).toEqual(
			expect.arrayContaining([
				"Establish a connection to the DB",
				"Network timeout",
				"Credentials rejected",
			]),
		);
		expect(
			of(critical, "line").filter((l) => l.attrs["stroke-dasharray"] === "3,2"),
		).toHaveLength(2);
		expect(
			tags(d("alt a", "  A->>B: x", "else b", "  A->>B: y", "end")),
		).toEqual(["ALT", "else"]);
		expect(
			tags(d("par a", "  A->>B: x", "and b", "  A->>B: y", "end")),
		).toEqual(["PAR", "and"]);
	});

	test("the tag is as wide as its word needs", () => {
		const tag = (word: string) =>
			num(of(d(`${word} x`, "  A->>B: hi", "end"), "rect")[1]?.attrs.width);
		expect(tag("loop")).toBe(48);
		expect(tag("critical")).toBeGreaterThan(48);
	});

	test("a frame stands outside the frame it holds, and holds what is in it", () => {
		const src = d("loop outer", "  opt inner", "    A->>B: hi", "  end", "end");
		const [outer, inner] = of(src, "rect").filter(
			(r) => r.attrs["stroke-dasharray"] === "4,2",
		);
		const left = (r?: Element) => num(r?.attrs.x);
		const right = (r?: Element) => num(r?.attrs.x) + num(r?.attrs.width);
		const top = (r?: Element) => num(r?.attrs.y);
		const bottom = (r?: Element) => num(r?.attrs.y) + num(r?.attrs.height);
		expect(left(outer)).toBeLessThan(left(inner));
		expect(right(outer)).toBeGreaterThan(right(inner));
		expect(top(outer)).toBeLessThan(top(inner));
		expect(bottom(outer)).toBeGreaterThan(bottom(inner));
		const [a, b] = lifelines(src).map((l) => num(l.attrs.x1));
		expect(left(inner)).toBeLessThan(a ?? 0);
		expect(right(inner)).toBeGreaterThan(b ?? 0);
	});

	test("a frame is as wide as its label", () => {
		const src = d(
			"loop retry until the service answers or the caller gives up waiting for it",
			"  A->>A: tick",
			"end",
		);
		const frame = of(src, "rect").find(
			(r) => r.attrs["stroke-dasharray"] === "4,2",
		);
		expect(num(frame?.attrs.width)).toBeGreaterThan(400);
		const width = num(/<svg[^>]* width="([\d.]+)"/.exec(svgOf(src))?.[1]);
		expect(num(frame?.attrs.x) + num(frame?.attrs.width)).toBeLessThan(width);
	});

	test("rect fills its region, an outer one under an inner one", () => {
		const src = d(
			"rect rgb(191, 223, 255)",
			"  A->>B: one",
			"  rect rgba(200, 150, 255, .5)",
			"    B->>A: two",
			"  end",
			"end",
		);
		const fills = of(src, "rect")
			.filter((r) => r.attrs.stroke === "none")
			.map((r) => r.attrs.fill);
		expect(fills).toEqual(["rgb(191, 223, 255)", "rgba(200, 150, 255, .5)"]);
	});

	test("a rect colour that is not a colour is not written into the SVG", () => {
		const svg = svgOf(
			d('rect rgb(1,2,3)" onload="alert(1)', "  A->>B: one", "end"),
		);
		expect(svg).not.toContain("onload");
		expect(svg).not.toContain("alert");
	});
});

// ─── Activations ──────────────────────────────────────────────────────────────

describe("activations", () => {
	const bars = (src: string) =>
		of(src, "rect").filter((r) => r.attrs.fill === COLOR_ACTIVATION_FILL);
	const shorthand = d(
		"Alice->>+John: Hello John, how are you?",
		"John-->>-Alice: Great!",
	);
	const explicit = d(
		"Alice->>John: Hello John, how are you?",
		"activate John",
		"John-->>Alice: Great!",
		"deactivate John",
	);

	test("the shorthand draws what activate and deactivate draw", () => {
		expect(bars(shorthand)).toHaveLength(1);
		expect(svgOf(shorthand)).toBe(svgOf(explicit));
	});

	test("a bar runs on its lifeline from the activating arrow to the deactivating one", () => {
		const [bar] = bars(shorthand);
		const john = num(lifelines(shorthand)[1]?.attrs.x1);
		const [first, second] = of(shorthand, "line").filter(
			(l) => l.attrs["marker-end"],
		);
		expect(num(bar?.attrs.x) + num(bar?.attrs.width) / 2).toBe(john);
		expect(num(bar?.attrs.y)).toBe(num(first?.attrs.y1));
		expect(num(bar?.attrs.y) + num(bar?.attrs.height)).toBe(
			num(second?.attrs.y1),
		);
	});

	test("arrows meet the side of the bar, not the lifeline under it", () => {
		const [bar] = bars(shorthand);
		const [first, second] = of(shorthand, "line").filter(
			(l) => l.attrs["marker-end"],
		);
		expect(num(first?.attrs.x2)).toBe(num(bar?.attrs.x));
		expect(num(second?.attrs.x1)).toBe(num(bar?.attrs.x));
	});

	test("stacked activations are drawn side by side", () => {
		const src = d(
			"A->>+J: one",
			"A->>+J: two",
			"J-->>-A: three",
			"J-->>-A: four",
		);
		const xs = bars(src)
			.map((b) => num(b.attrs.x))
			.sort((a, b) => a - b);
		expect(xs).toHaveLength(2);
		expect((xs[1] ?? 0) - (xs[0] ?? 0)).toBe(4);
	});

	test("an activation left open runs to the end of its lifeline", () => {
		const src = d("A->>+B: go", "B->>A: one", "B->>A: two");
		const [bar] = bars(src);
		expect(num(bar?.attrs.y) + num(bar?.attrs.height)).toBe(
			num(lifelines(src)[1]?.attrs.y2),
		);
	});
});

// ─── Autonumber ───────────────────────────────────────────────────────────────

describe("autonumber", () => {
	const numbers = (src: string) =>
		of(src, "text")
			.filter(
				(t) => t.attrs["font-weight"] === "bold" && /^[\d.]+$/.test(t.text),
			)
			.map((t) => t.text);

	test("numbers each message from 1", () => {
		expect(
			numbers(d("autonumber", "A->>B: a", "B-->>A: b", "A->>A: c")),
		).toEqual(["1", "2", "3"]);
		expect(numbers(d("A->>B: a"))).toEqual([]);
	});

	test("a start and a step", () => {
		expect(numbers(d("autonumber 10 5", "A->>B: a", "B-->>A: b"))).toEqual([
			"10",
			"15",
		]);
		expect(numbers(d("autonumber 7", "A->>B: a", "B-->>A: b"))).toEqual([
			"7",
			"8",
		]);
	});

	test("decimals add up without rounding noise", () => {
		expect(
			numbers(d("autonumber 10.1 .01", "A->>B: a", "B-->>A: b", "A->>B: c")),
		).toEqual(["10.1", "10.11", "10.12"]);
		expect(numbers(d("autonumber 0.1 0.2", "A->>B: a", "B-->>A: b"))).toEqual([
			"0.1",
			"0.3",
		]);
	});

	test("off hides the numbers; the count goes on underneath", () => {
		expect(
			numbers(
				d(
					"autonumber",
					"A->>B: one",
					"autonumber off",
					"B-->>A: two",
					"autonumber",
					"A->>B: three",
				),
			),
		).toEqual(["1", "3"]);
		expect(
			numbers(d("A->>B: one", "A->>B: two", "autonumber", "A->>B: three")),
		).toEqual(["3"]);
	});

	test("long numbers are set smaller, to stay in their circle", () => {
		const size = (start: string) =>
			num(
				of(d(`autonumber ${start}`, "A->>B: a"), "text").find(
					(t) => t.text === start,
				)?.attrs["font-size"],
			);
		expect(size("9")).toBe(11);
		expect(size("100")).toBeLessThan(11);
		expect(size("10.25")).toBeLessThan(size("100"));
	});

	test("the line starts at the rim of the number", () => {
		const src = d("autonumber", "A->>B: a");
		const [badge] = of(src, "circle");
		expect(num(messageLine(src).attrs.x1)).toBeGreaterThan(
			num(badge?.attrs.cx) + num(badge?.attrs.r),
		);
	});
});

// ─── Text ─────────────────────────────────────────────────────────────────────

describe("text", () => {
	const height = (src: string) =>
		num(/<svg[^>]* height="([\d.]+)"/.exec(svgOf(src))?.[1]);

	test("<br/> breaks a message into lines, and the row grows to hold them", () => {
		const one = d("Alice->John: Hello John, how are you?");
		const two = d("Alice->John: Hello John,<br/>how are you?");
		expect(texts(two)).toEqual(
			expect.arrayContaining(["Hello John,", "how are you?"]),
		);
		expect(svgOf(two)).not.toContain("br/");
		expect(height(two)).toBe(height(one) + 15);
		// The last line of text stays just above the arrow.
		const spans = of(two, "tspan").map((t) => num(t.attrs.y));
		expect(spans[1]).toBe(num(messageLine(two).attrs.y1) - 5);
	});

	test("a note grows with its lines", () => {
		const note = (src: string) =>
			of(src, "path").find((p) => p.attrs.fill === COLOR_NOTE_FILL)?.attrs.d ??
			"";
		const bottom = (src: string) =>
			Math.max(
				...[...note(src).matchAll(/[ML] [\d.]+ ([\d.]+)/g)].map((m) =>
					Number(m[1]),
				),
			);
		const one = d(
			"Alice->John: Hello",
			"Note over Alice,John: A typical interaction",
		);
		const two = d(
			"Alice->John: Hello",
			"Note over Alice,John: A typical interaction<br/>But now in two lines",
		);
		expect(texts(two)).toEqual(
			expect.arrayContaining(["A typical interaction", "But now in two lines"]),
		);
		expect(bottom(two)).toBe(bottom(one) + 15);
		expect(height(two)).toBe(height(one) + 15);
	});

	test("a self-message's text may take several lines", () => {
		const src = d("John->>John: think hard<br/>about it");
		expect(texts(src)).toEqual(
			expect.arrayContaining(["think hard", "about it"]),
		);
	});

	test("entity codes are drawn as their characters", () => {
		const src = d(
			"A->>B: I #9829; you #infin; times more!",
			"A->>B: one#59; two #35;3",
		);
		expect(texts(src)).toEqual(
			expect.arrayContaining(["I ♥ you ∞ times more!", "one; two #3"]),
		);
	});

	test("text is escaped", () => {
		const svg = svgOf(d('A->>B: <b>bold</b> & "quoted"', "Note over A: a < b"));
		expect(svg).toContain("&lt;b&gt;bold&lt;/b&gt; &amp; &quot;quoted&quot;");
		expect(svg).toContain("a &lt; b");
	});

	test("a long message moves its lifelines apart; a wrapped one is broken instead", () => {
		const long = "a message that is far too long to fit between two lifelines";
		const gap = (src: string) => {
			const [a, b] = lifelines(src).map((l) => num(l.attrs.x1));
			return (b ?? 0) - (a ?? 0);
		};
		expect(gap(d("A->>B: short"))).toBe(160);
		expect(gap(d(`A->>B: ${long}`))).toBeGreaterThan(300);
		const wrapped = d(`A->>B: wrap: ${long}`);
		expect(gap(wrapped)).toBe(160);
		expect(of(wrapped, "tspan").length).toBeGreaterThan(1);
		expect(texts(wrapped).join(" ")).toContain(long);
	});

	test("%%{wrap}%% wraps every message and note that does not say nowrap", () => {
		const long =
			"this note runs on and on and should be broken into several lines";
		const src = `sequenceDiagram\n%%{wrap}%%\nA->>B: hi\nNote right of B: ${long}\nNote left of A: nowrap: ${long}`;
		expect(texts(src)).toContain(long);
		expect(of(src, "tspan").length).toBeGreaterThan(1);
	});

	test("a note beside a lifeline makes room for itself", () => {
		const src = d(
			"participant A",
			"participant B",
			"Note right of A: a note with rather a lot to say for itself, all on one line",
		);
		const [, b] = lifelines(src).map((l) => num(l.attrs.x1));
		const note = of(src, "path").find((p) => p.attrs.fill === COLOR_NOTE_FILL);
		const right = Math.max(
			...[...(note?.attrs.d ?? "").matchAll(/[ML] ([\d.]+)/g)].map((m) =>
				Number(m[1]),
			),
		);
		expect(right).toBeLessThan(b ?? 0);
	});

	test("notes sit left of, right of, and over their participants", () => {
		const x = (line: string) => {
			const src = d("participant Alice", "participant John", line);
			const note = of(src, "path").find(
				(p) => p.attrs.fill === COLOR_NOTE_FILL,
			);
			const xs = [...(note?.attrs.d ?? "").matchAll(/[ML] ([\d.]+)/g)].map(
				(m) => Number(m[1]),
			);
			const [alice, john] = lifelines(src).map((l) => num(l.attrs.x1));
			return {
				left: Math.min(...xs),
				right: Math.max(...xs),
				alice: alice ?? 0,
				john: john ?? 0,
			};
		};
		const right = x("Note right of Alice: N");
		expect(right.left).toBeGreaterThan(right.alice);
		const left = x("Note left of Alice: N");
		expect(left.right).toBeLessThan(left.alice);
		expect(left.left).toBeGreaterThan(0);
		const over = x("Note over Alice,John: N");
		expect(over.left).toBeLessThan(over.alice);
		expect(over.right).toBeGreaterThan(over.john);
	});
});

// ─── The whole picture ────────────────────────────────────────────────────────

describe("the diagram", () => {
	test("title, accessible title, and description", () => {
		const svg = svgOf(
			d(
				"title Diagram Title",
				"accTitle: This is the title",
				"accDescr: The description",
				"Alice->Bob: Hello",
			),
		);
		expect(svg).toContain(">Diagram Title</text>");
		expect(svg).toContain("<title>This is the title</title>");
		expect(svg).toContain("<desc>The description</desc>");
	});

	test("everything drawn is inside the canvas", () => {
		const src = d(
			"box Purple A very long title for a box that holds one participant only",
			"participant A",
			"end",
			"Note left of A: a note far out on the left hand side",
			"A->>A: a self-message with a good deal of text after it",
			"create participant Z as The Last One",
			"A->>Z: made",
			"Note right of Z: a note far out on the right hand side",
			"loop a loop with a label that is longer than anything inside the loop itself",
			"  Z->>Z: tick tock, tick tock, tick tock, tick tock",
			"end",
		);
		const svg = svgOf(src);
		const width = num(/<svg[^>]* width="([\d.]+)"/.exec(svg)?.[1]);
		const height = num(/<svg[^>]* height="([\d.]+)"/.exec(svg)?.[1]);
		for (const r of of(src, "rect")) {
			expect(num(r.attrs.x)).toBeGreaterThanOrEqual(0);
			expect(num(r.attrs.x) + num(r.attrs.width)).toBeLessThanOrEqual(width);
			expect(num(r.attrs.y) + num(r.attrs.height)).toBeLessThanOrEqual(height);
		}
		for (const p of of(src, "path")) {
			for (const m of (p.attrs.d ?? "").matchAll(/[ML] ([-\d.]+) ([-\d.]+)/g)) {
				expect(Number(m[1])).toBeGreaterThanOrEqual(0);
				expect(Number(m[1])).toBeLessThanOrEqual(width);
				expect(Number(m[2])).toBeLessThanOrEqual(height);
			}
		}
	});

	test("an empty diagram still renders", () => {
		expect(svgOf("sequenceDiagram")).toMatch(/^<svg[\s\S]*<\/svg>$/);
	});
});

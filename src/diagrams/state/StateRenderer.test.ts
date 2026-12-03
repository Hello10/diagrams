/**
 * state/StateRenderer.test.ts
 *
 * What the Mermaid 12 state diagram syntax draws: assertions on the SVG,
 * through the public `parse` and `render`.
 */

import { parse, render } from "../../api.ts";
import { assertOk } from "../../testUtils.ts";

function draw(body: string): string {
	return render(assertOk(parse(`stateDiagram-v2\n${body}`)));
}

function count(svg: string, needle: string): number {
	return svg.split(needle).length - 1;
}

/** The text of every `<text>` element, tags inside it removed. */
function texts(svg: string): string[] {
	return [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) =>
		(m[1] ?? "")
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " ")
			.trim(),
	);
}

/** Arrows: paths that end in the arrowhead. */
function arrows(svg: string): number {
	return (svg.match(/<path\b[^>]*marker-end=/g) ?? []).length;
}

describe("start and end", () => {
	test("a filled dot for the start, a ringed one for the end", () => {
		const svg = draw("  [*] --> s1\n  s1 --> [*]");
		expect(count(svg, "<circle")).toBe(3);
		expect(arrows(svg)).toBe(2);
		expect(texts(svg)).toEqual(["s1"]);
	});

	test("each composite has its own, and [*] is never a box", () => {
		const svg = draw(`  state Outer {
    [*] --> a
    a --> [*]
  }`);
		expect(texts(svg)).toEqual(["Outer", "a"]);
		expect(count(svg, "<rect")).toBe(2);
		expect(count(svg, "<circle")).toBe(3);
	});

	test("[*] written at the top level is the top level's, wherever it leads", () => {
		const inside = draw("  state A {\n    [*] --> x\n  }");
		const outside = draw("  state A {\n    x\n  }\n  [*] --> x");
		// The same marker and arrow, but from outside the frame: the picture
		// is taller by the marker and the gap under it.
		const height = (svg: string) => Number(/height="([\d.]+)"/.exec(svg)?.[1]);
		expect(count(outside, "<circle")).toBe(1);
		expect(arrows(outside)).toBe(1);
		expect(height(outside)).toBeGreaterThan(height(inside));
	});
});

describe("choice, fork, join", () => {
	test("a choice is a diamond with no name on it", () => {
		const svg = draw(`  state if_state <<choice>>
  [*] --> IsPositive
  IsPositive --> if_state
  if_state --> False: if n < 0
  if_state --> True : if n >= 0`);
		expect(count(svg, "<polygon")).toBe(1);
		expect(texts(svg)).not.toContain("if_state");
		expect(texts(svg)).toEqual(
			expect.arrayContaining(["IsPositive", "False", "True", "if n &gt;= 0"]),
		);
		expect(arrows(svg)).toBe(4);
	});

	test("a fork and a join are bars with no name on them", () => {
		const svg = draw(`  state fork_state <<fork>>
  [*] --> fork_state
  fork_state --> State2
  fork_state --> State3
  state join_state <<join>>
  State2 --> join_state
  State3 --> join_state
  join_state --> [*]`);
		expect(count(svg, 'height="8" rx="2"')).toBe(2);
		expect(texts(svg)).toEqual(["State2", "State3"]);
		expect(arrows(svg)).toBe(6);
	});
});

describe("text", () => {
	test("<br> and \\n break lines in names, transitions, and notes", () => {
		const svg =
			draw(`  state "Accumulate Enough Data\\nLong State Name" as long1
  long1 --> b : one<br/>two
  note left of b : this is a short<br>note`);
		expect(svg).not.toContain("\\n");
		expect(svg).not.toContain("&lt;br");
		expect(texts(svg)).toEqual(
			expect.arrayContaining([
				"Accumulate Enough Data Long State Name",
				"one two",
				"this is a short note",
			]),
		);
		expect(count(svg, "<tspan")).toBe(6);
	});

	test("entity codes become their characters", () => {
		const svg = draw("  s : say #quot;hi#quot; #9829;");
		expect(svg).toContain("say &quot;hi&quot; ♥");
	});

	test("further descriptions are lines under the name, below a rule", () => {
		const plain = draw("  State1 : this is a string");
		const svg = draw(`  State1 : this is a string
  State1 : this is another string
  State1 : and a third`);
		expect(texts(svg)).toEqual([
			"this is a string",
			"this is another string and a third",
		]);
		expect(count(svg, "<line")).toBe(1);
		expect(count(plain, "<line")).toBe(0);
		expect(texts(plain)).toEqual(["this is a string"]);
	});

	test("a composite shows its description in its header", () => {
		const svg = draw(`  NamedComposite: Another Composite
  state NamedComposite {
    namedSimple: Another simple
  }`);
		expect(texts(svg)).toEqual(["Another Composite", "Another simple"]);
	});
});

describe("notes", () => {
	test("a block note is drawn line by line", () => {
		const svg = draw(`  State1 --> State2
  note right of State1
    Important information! You can write
    notes.
  end note`);
		expect(svg).toContain(">Important information! You can write</tspan>");
		expect(svg).toContain(">notes.</tspan>");
	});

	test("a note on a state nothing else names draws both", () => {
		const svg = draw("  A --> B\n  note right of Missing : three");
		expect(texts(svg)).toEqual(expect.arrayContaining(["Missing", "three"]));
	});

	test("left of and right of put the note on that side", () => {
		const x = (svg: string, text: string) =>
			Number(new RegExp(`<text x="([-\\d.]+)"[^>]*>${text}<`).exec(svg)?.[1]);
		const svg = draw(`  A --> B
  note left of A : on the left
  note right of A : on the right`);
		expect(x(svg, "on the left")).toBeLessThan(x(svg, "A"));
		expect(x(svg, "on the right")).toBeGreaterThan(x(svg, "A"));
	});

	test("a note on a state inside a composite sits outside the frame", () => {
		const svg = draw(`  state Outer {
    a --> b
    note right of b : inner note
  }`);
		const frame = /<rect x="([-\d.]+)" y="[-\d.]+" width="([\d.]+)"/.exec(svg);
		const right = Number(frame?.[1]) + Number(frame?.[2]);
		const note = /<path d="M ([-\d.]+) [-\d.]+ L[^>]*fill="#fef3a3"/.exec(svg);
		expect(Number(note?.[1])).toBeGreaterThan(right);
	});

	test("two notes on one side of a state do not overlap", () => {
		const svg = draw(`  A
  note right of A : first
  note right of A : second`);
		const tops = [
			...svg.matchAll(/<path d="M [-\d.]+ ([-\d.]+) L[^>]*#fef3a3/g),
		]
			.map((m) => Number(m[1]))
			.sort((a, b) => a - b);
		expect(tops).toHaveLength(2);
		expect((tops[1] ?? 0) - (tops[0] ?? 0)).toBeGreaterThanOrEqual(36);
	});
});

describe("concurrency", () => {
	const svg = draw(`  [*] --> Active
  state Active {
    [*] --> NumLockOff
    NumLockOff --> NumLockOn : EvNumLockPressed
    --
    [*] --> CapsLockOff
    CapsLockOff --> CapsLockOn : EvCapsLockPressed
    --
    [*] --> ScrollLockOff
  }`);

	test("each region has its own start marker", () => {
		expect(count(svg, "<circle")).toBe(4);
		expect(arrows(svg)).toBe(6);
	});

	test("a dashed line parts each region from the next", () => {
		expect(count(svg, 'stroke-dasharray="5,4"')).toBe(2);
	});

	test("the regions sit side by side in one frame", () => {
		const x = (name: string) =>
			Number(new RegExp(`<text x="([\\d.]+)"[^>]*>${name}<`).exec(svg)?.[1]);
		expect(x("NumLockOff")).toBeLessThan(x("CapsLockOff"));
		expect(x("CapsLockOff")).toBeLessThan(x("ScrollLockOff"));
		expect(count(svg, ">Active</text>")).toBe(1);
	});
});

describe("transitions across a composite's border", () => {
	test("from a state outside to one inside", () => {
		const svg = draw(`  state Active {
    Idle
  }
  Inactive --> Idle: ACT`);
		expect(arrows(svg)).toBe(1);
		expect(texts(svg)).toContain("ACT");
	});

	test("in both directions, and between two composites", () => {
		const svg = draw(`  Inactive --> Idle: in
  state Active {
    Idle --> Busy
  }
  state Other {
    o1 --> o2
  }
  Busy --> Inactive : out
  Busy --> o2 : over`);
		expect(arrows(svg)).toBe(5);
		expect(texts(svg)).toEqual(expect.arrayContaining(["in", "out", "over"]));
	});

	test("between a composite and a state inside it", () => {
		const svg = draw(`  state Active {
    Idle --> Busy
  }
  Active --> Busy : enter
  Idle --> Active : leave`);
		expect(arrows(svg)).toBe(3);
		expect(texts(svg)).toEqual(expect.arrayContaining(["enter", "leave"]));
	});

	test("between two regions of one composite", () => {
		const svg = draw(`  state Active {
    a1 --> a2
    --
    b1
  }
  a2 --> b1 : across`);
		expect(arrows(svg)).toBe(2);
		expect(texts(svg)).toContain("across");
	});
});

describe("styling", () => {
	test("a class fills the state and styles its name", () => {
		const svg =
			draw(`  classDef hot fill:#f00,font-style:italic,stroke:yellow,stroke-width:2px
  A --> B
  class B hot`);
		expect(svg).toMatch(
			/<rect [^>]*fill="#f00" stroke="yellow" stroke-width="2"\/>\s*<text [^>]*font-style="italic">B</,
		);
		expect(count(svg, 'fill="#f00"')).toBe(1);
	});

	test("::: and style do the same, and a later one wins", () => {
		const svg = draw(`  classDef cold fill:#00f,color:white
  A:::cold --> B
  style A fill:#0a0`);
		expect(svg).toMatch(
			/<rect [^>]*fill="#0a0"[^>]*\/>\s*<text [^>]*fill="white"[^>]*>A</,
		);
		expect(svg).not.toContain("#00f");
	});

	test("classDef default styles every state", () => {
		const svg = draw("  classDef default fill:#fc0\n  a --> b");
		expect(count(svg, 'fill="#fc0"')).toBe(2);
	});

	test("the name stays readable on the fill it is given", () => {
		const light = draw("  classDef c fill:white\n  a:::c");
		const dark = draw("  classDef c fill:#123\n  a:::c");
		expect(light).toMatch(/<text [^>]*fill="#333"[^>]*>a</);
		expect(dark).toMatch(/<text [^>]*fill="#ffffff"[^>]*>a</);
		// A state with a fill of its own gets an outline, as Mermaid's have.
		expect(light).toMatch(/<rect [^>]*fill="white" stroke="#1f2937"/);
	});

	test("a class reaches a choice, a bar, and a composite", () => {
		const svg = draw(`  classDef c fill:#fc0
  state pick <<choice>>
  state bar <<fork>>
  state Group {
    g
  }
  class pick,bar,Group c`);
		expect(svg).toMatch(/<polygon [^>]*fill="#fc0"/);
		expect(count(svg, 'fill="#fc0"')).toBe(3);
	});

	test("a state no class names is the plain dark box", () => {
		const svg = draw("  classDef unused fill:#f00\n  a");
		expect(svg).toMatch(
			/<rect [^>]*rx="6" ry="6" fill="#1f2937"\/>\s*<text [^>]*fill="#ffffff" font-weight="600">a</,
		);
	});
});

describe("links", () => {
	test("click wraps the state in a link, with its tooltip", () => {
		const svg = draw(`  S1 --> S2
  click S1 "https://example.com" "Go to Example"
  click S2 href "https://example.org"`);
		expect(svg).toMatch(
			/<a href="https:\/\/example\.com"><title>Go to Example<\/title><rect [^>]*\/><text [^>]*>S1<\/text><\/a>/,
		);
		expect(svg).toMatch(/<a href="https:\/\/example\.org"><rect/);
	});

	test("a link that would run script goes nowhere", () => {
		const svg = draw('  a\n  click a href "javascript:alert(1)"');
		expect(svg).toContain('<a href="#">');
		expect(svg).not.toContain("javascript");
	});
});

describe("accessibility and title", () => {
	test("accTitle and accDescr name the picture and stay out of it", () => {
		const svg = draw(`  accTitle: The accessible title
  accDescr: What it shows
  [*] --> A`);
		expect(svg).toContain("<title>The accessible title</title>");
		expect(svg).toContain("<desc>What it shows</desc>");
		expect(texts(svg)).toEqual(["A"]);
	});

	test("a front matter title is drawn above the diagram", () => {
		const svg = render(
			assertOk(parse("---\ntitle: Simple sample\n---\nstateDiagram-v2\n  a")),
		);
		expect(texts(svg)).toEqual(["Simple sample", "a"]);
	});
});

describe("direction", () => {
	/** The centre of the box a state is drawn as. */
	function at(svg: string, name: string): { x: number; y: number } {
		const m = new RegExp(
			`<rect x="([-\\d.]+)" y="([-\\d.]+)" width="([\\d.]+)" height="([\\d.]+)"[^>]*/>\\s*<text[^>]*>${name}</text>`,
		).exec(svg);
		if (!m) throw new Error(`no box for ${name}`);
		return {
			x: Number(m[1]) + Number(m[3]) / 2,
			y: Number(m[2]) + Number(m[4]) / 2,
		};
	}
	const chain = "  [*] --> A\n  A --> B : go";

	test("the diagram flows the way it says", () => {
		const down = draw(chain);
		expect(at(down, "B").y).toBeGreaterThan(at(down, "A").y);
		expect(at(down, "B").x).toBe(at(down, "A").x);
		expect(draw(`  direction TB\n${chain}`)).toBe(down);
		expect(draw(`  direction TD\n${chain}`)).toBe(down);

		const up = draw(`  direction BT\n${chain}`);
		expect(at(up, "B").y).toBeLessThan(at(up, "A").y);
		expect(at(up, "B").x).toBe(at(up, "A").x);

		const right = draw(`  direction LR\n${chain}`);
		expect(at(right, "B").x).toBeGreaterThan(at(right, "A").x);
		expect(at(right, "B").y).toBe(at(right, "A").y);

		const left = draw(`  direction RL\n${chain}`);
		expect(at(left, "B").x).toBeLessThan(at(left, "A").x);
		expect(at(left, "B").y).toBe(at(left, "A").y);

		for (const svg of [up, right, left]) {
			expect(arrows(svg)).toBe(2);
			expect(texts(svg)).toEqual(expect.arrayContaining(["A", "B", "go"]));
		}
	});

	test("a composite flows its own way, top to bottom when it says none", () => {
		const svg = draw(`  direction LR
  A --> B
  state B {
    direction RL
    a --> b
  }
  B --> C
  state C {
    c --> d
  }`);
		expect(at(svg, "b").x).toBeLessThan(at(svg, "a").x);
		expect(at(svg, "b").y).toBe(at(svg, "a").y);
		expect(at(svg, "d").y).toBeGreaterThan(at(svg, "c").y);
		expect(at(svg, "d").x).toBe(at(svg, "c").x);
	});

	test("a composite a transition crosses into flows as what holds it", () => {
		const svg = draw(`  direction LR
  state B {
    direction TB
    a --> b
  }
  A --> a`);
		expect(at(svg, "b").x).toBeGreaterThan(at(svg, "a").x);
		expect(at(svg, "b").y).toBe(at(svg, "a").y);
		expect(arrows(svg)).toBe(2);
	});

	test("a fork lies across the flow", () => {
		const body = `  state f <<fork>>
  [*] --> f
  f --> A
  f --> B`;
		expect(draw(body)).toContain('width="72" height="8" rx="2"');
		expect(draw(`  direction LR\n${body}`)).toContain(
			'width="8" height="72" rx="2"',
		);
	});

	test("the regions of a composite that flows sideways are one above another", () => {
		const svg = draw(`  state Active {
    direction LR
    a1 --> a2
    --
    b1 --> b2
  }`);
		expect(at(svg, "b1").y).toBeGreaterThan(at(svg, "a1").y);
		expect(at(svg, "b1").x).toBe(at(svg, "a1").x);
		const divider =
			/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"[^>]*stroke-dasharray="5,4"/.exec(
				svg,
			);
		expect(divider?.[2]).toBe(divider?.[4]);
		expect(Number(divider?.[3])).toBeGreaterThan(Number(divider?.[1]));
	});

	test("sideways, a note goes above or below its state", () => {
		const svg = draw(`  direction LR
  A --> B
  note left of A : above
  note right of A : below`);
		const y = (text: string) =>
			Number(
				new RegExp(`<text x="[-\\d.]+" y="([-\\d.]+)"[^>]*>${text}<`).exec(
					svg,
				)?.[1],
			);
		expect(y("above")).toBeLessThan(at(svg, "A").y);
		expect(y("below")).toBeGreaterThan(at(svg, "A").y);
	});

	test("a transition between scopes is drawn in every direction", () => {
		for (const direction of ["TB", "BT", "LR", "RL"]) {
			const svg = draw(`  direction ${direction}
  Inactive --> Idle : in
  state Active {
    Idle --> Busy
  }
  Busy --> Inactive : out`);
			expect(arrows(svg)).toBe(3);
			expect(texts(svg)).toEqual(expect.arrayContaining(["in", "out"]));
			expect(svg).not.toMatch(/NaN|undefined/);
		}
	});
});

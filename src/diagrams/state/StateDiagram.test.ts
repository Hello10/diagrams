import { parse, render, toPlaintext } from "../../api.ts";
import { clearRegistry, registerDiagram } from "../../registry.ts";
import { assertOk } from "../../testUtils.ts";
import { StateDiagram } from "./StateDiagram.ts";
import type { StateDiagramAST } from "./stateTypes.ts";

const stateDiagram = new StateDiagram();

beforeAll(() => {
	clearRegistry();
	registerDiagram(stateDiagram);
});

const BASIC_STATE = `stateDiagram-v2
  [*] --> Disconnected
  Disconnected --> Connected`;

describe("stateDiagram detect()", () => {
	test("detects stateDiagram-v2", () => {
		expect(stateDiagram.detect("stateDiagram-v2")).toBe(true);
	});

	test("detects stateDiagram", () => {
		expect(stateDiagram.detect("stateDiagram")).toBe(true);
	});

	test("the header is spelled as Mermaid spells it", () => {
		expect(stateDiagram.detect("STATEDIAGRAM-V2")).toBe(false);
	});

	test("detects a header with a statement after it on the line", () => {
		expect(stateDiagram.detect("stateDiagram-v2 a --> b")).toBe(true);
	});

	test("detects nothing but the two headers Mermaid has", () => {
		expect(stateDiagram.detect("state")).toBe(false);
		expect(stateDiagram.detect("stateDiagram-v3")).toBe(false);
	});

	test("does not detect other types", () => {
		expect(stateDiagram.detect("sequenceDiagram")).toBe(false);
		expect(stateDiagram.detect("ui")).toBe(false);
	});
});

describe("stateDiagram parse()", () => {
	test("returns ok:false for empty source", () => {
		const result = parse("");
		expect(result.ok).toBe(false);
	});

	test("parses states and transitions successfully via global API", () => {
		const ast = assertOk<StateDiagramAST>(parse(BASIC_STATE));
		expect(ast.type).toBe("stateDiagram");
		expect(ast.transitions).toHaveLength(2);
	});
});

describe("stateDiagram render()", () => {
	test("produces valid SVG output", () => {
		const ast = assertOk<StateDiagramAST>(parse(BASIC_STATE));
		const svg = render(ast);
		expect(svg).toMatch(/^<svg/);
		expect(svg).toContain("</svg>");
	});

	test("SVG contains state labels and titles", () => {
		const ast = assertOk<StateDiagramAST>(
			parse(
				`---\ntitle: My Diagram\n---\nstateDiagram-v2\n  [*] --> Connected: MyLabel`,
			),
		);
		const svg = render(ast);
		expect(svg).toContain("My Diagram");
		expect(svg).toContain("MyLabel");
		expect(svg).toContain("Connected");
	});
});

describe("stateDiagram toPlaintext()", () => {
	test("round-trip produces structurally equivalent AST with notes and titles", () => {
		const src = `---
title: Diagram Title
---
stateDiagram-v2
  note left of Idle: This is a note
  state "Active" as A
  A --> [*]: transition_label`;
		const ast1 = assertOk<StateDiagramAST>(parse(src));
		const text = toPlaintext(ast1);
		const ast2 = assertOk<StateDiagramAST>(parse(text));
		expect(ast2.title).toBe("Diagram Title");
		expect(ast2.notes).toHaveLength(1);
		expect(ast2.transitions).toHaveLength(1);
	});
	test("round-trip produces structurally equivalent AST for basic state", () => {
		const ast1 = assertOk<StateDiagramAST>(parse(BASIC_STATE));

		const text = toPlaintext(ast1);
		const ast2 = assertOk<StateDiagramAST>(parse(text));

		expect(ast2.transitions).toHaveLength(ast1.transitions.length);
	});

	test("round-trip produces structurally equivalent AST with nested states", () => {
		const src = `stateDiagram-v2
  state "Active State" as Active {
    state "Idle State" as Idle
    state "Working State" as Working
    Idle --> Working: event
  }
  [*] --> Active`;

		const ast1 = assertOk<StateDiagramAST>(parse(src));
		const text = toPlaintext(ast1);
		const ast2 = assertOk<StateDiagramAST>(parse(text));

		expect(ast2).toEqual(ast1);
		expect(ast2.states.map((s) => s.id)).toEqual(["Active"]);
		const activeState = ast2.states.find((s) => s.id === "Active");
		expect(activeState).toBeDefined();
		expect(activeState?.children?.length).toBe(2);
		expect(ast2.transitions).toHaveLength(2);
	});
});

describe("stateDiagram toPlaintext() writes what parses back to the same diagram", () => {
	/** The source `src` is written back as; parsing it must give `src`'s AST. */
	function rewrite(src: string): string {
		const ast1 = assertOk<StateDiagramAST>(parse(src));
		const text = toPlaintext(ast1);
		const ast2 = assertOk<StateDiagramAST>(parse(text));
		expect(ast2).toEqual(ast1);
		// And writing that again changes nothing.
		expect(toPlaintext(ast2)).toBe(text);
		return text;
	}

	test("a transition goes back where its [*] means the same marker", () => {
		expect(
			rewrite(`stateDiagram-v2
  [*] --> First
  state First {
    [*] --> second
    second --> [*]
  }
  First --> [*]`),
		).toBe(`stateDiagram-v2
  [*] --> First
  state First {
    [*] --> second
    second --> [*]
  }
  First --> [*]`);
	});

	test("descriptions, choice, fork, and join", () => {
		expect(
			rewrite(`stateDiagram-v2
  s1 : A "quoted" name
  s2 : Plain name
  s2 : and a second line
  state pick <<choice>>
  state bar [[fork]]
  s1 --> pick
  pick --> bar : go<br/>on`),
		).toBe(`stateDiagram-v2
  state "A #quot;quoted#quot; name" as s1
  state "Plain name" as s2
  s2 : and a second line
  state pick <<choice>>
  s1 --> pick
  state bar <<fork>>
  pick --> bar: go<br/>on`);
	});

	test("regions, and a state that only a note or a class names", () => {
		expect(
			rewrite(`stateDiagram-v2
  state Active {
    direction LR
    [*] --> NumLockOff
    NumLockOff --> NumLockOn : EvNumLockPressed
    --
    [*] --> CapsLockOff
    --
    Lonely
  }
  note right of Lonely : alone`),
		).toBe(`stateDiagram-v2
  state Active {
    direction LR
    [*] --> NumLockOff
    NumLockOff --> NumLockOn: EvNumLockPressed
    --
    [*] --> CapsLockOff
    --
    Lonely
  }
  note right of Lonely: alone`);
	});

	test("a state keeps its composite when the top level names it first", () => {
		const text = rewrite(`stateDiagram-v2
  Inactive --> Idle: ACT
  state Active {
    Idle --> Busy
  }
  Busy --> Inactive`);
		expect(text).toBe(`stateDiagram-v2
  Inactive --> Idle: ACT
  state Active {
    Idle --> Busy
  }
  Busy --> Inactive`);
	});

	test("states keep their order when transitions name them out of turn", () => {
		const text = rewrite(`stateDiagram-v2
  c
  b
  a
  a --> b
  b --> c`);
		// `a` needs no line of its own: by then it is next in turn.
		expect(text).toBe(`stateDiagram-v2
  c
  b
  a --> b
  b --> c`);
	});

	test("direction, accessibility text, classes, styles, and links", () => {
		expect(
			rewrite(`stateDiagram
  direction RL
  accTitle: The title
  accDescr {
    two
    lines
  }
  classDef hot fill:#f00,color:white
  [*] --> A:::hot
  A --> B/C
  class A cold
  B/C:::hot
  style A stroke:#333, stroke-width:2px
  click A "https://example.com" "Go"
  click B/C href "https://example.org"`),
		).toBe(`stateDiagram-v2
  direction RL
  accTitle: The title
  accDescr {
    two
    lines
  }
  classDef hot fill:#f00,color:white
  [*] --> A
  A --> B/C
  class A hot
  class A cold
  B/C:::hot
  style A stroke:#333,stroke-width:2px
  click A "https://example.com" "Go"
  click B/C href "https://example.org"`);
	});

	test("a note goes on one line unless its text needs the block", () => {
		expect(
			rewrite(`stateDiagram-v2
  A --> B
  note left of A : short
  note right of A
    two
    lines
  end note
  note right of B
    see: the docs
  end note`),
		).toBe(`stateDiagram-v2
  A --> B
  note left of A: short
  note right of A
    two
    lines
  end note
  note right of B
    see: the docs
  end note`);
	});

	test("text that would end early, or mean something else, is written in entity codes", () => {
		const source = `stateDiagram-v2
  state "say #quot;hi#quot;<br/>twice" as s
  s : costs #35;1#59; a#58;:b
  s --> t: 100#37;#37; sure#58;
  click t "https://example.com/?q=#quot;x#quot;" "Go; now"
  note right of t
    a: b; c
    #35;quot; is not a quote
  end note`;
		const ast = assertOk<StateDiagramAST>(parse(source));
		expect(ast.states[0]).toMatchObject({
			label: 'say "hi"\ntwice',
			descriptions: ["costs #1; a::b"],
		});
		expect(ast.transitions[0]?.label).toBe("100%% sure:");
		expect(ast.notes[0]?.text).toBe("a: b; c\n#quot; is not a quote");
		expect(rewrite(source)).toBe(source);
	});

	test("a title goes back into front matter", () => {
		expect(
			rewrite(`---
title: Simple sample
---
stateDiagram-v2
  [*] --> Still`),
		).toBe(`---
title: Simple sample
---
stateDiagram-v2
  [*] --> Still`);
	});

	test("nested composites with transitions between and across them", () => {
		rewrite(`stateDiagram-v2
  [*] --> First
  First --> Second
  state First {
    [*] --> fir
    state Deep {
      [*] --> d1
      d1 --> d2 : step
      d2 --> [*]
    }
    fir --> Deep
  }
  state "The second" as Second {
    [*] --> sec
    sec --> [*]
  }
  d2 --> sec : jump
  Second --> d1`);
	});
});

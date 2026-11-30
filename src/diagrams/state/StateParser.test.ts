/**
 * state/parser.test.ts
 *
 * Unit tests for the StateParser in isolation.
 * Structural assertions on the AST — not rendering or API integration.
 *
 * Compatibility fixtures verify that valid plaintext state diagram syntax
 * parses without hard errors. The bar is structural equivalence, not
 * pixel-identical output.
 */

import { createParseHelper } from "../../testUtils.ts";
import { tokenize } from "../../tokenizer.ts";
import { StateParser } from "./StateParser.ts";
import type { StateDiagramAST, StateNode } from "./stateTypes.ts";

const parse = createParseHelper<StateDiagramAST, StateParser>(StateParser);

/** The body of a diagram, parsed. */
function body(text: string): StateDiagramAST {
	return parse(`stateDiagram-v2\n${text}`);
}

/** The errors and warnings a source gives, as `line:col message`. */
function problems(source: string): string[] {
	const result = new StateParser([]).setSource(source.split("\n")).parse();
	const list = result.ok ? (result.warnings ?? []) : result.errors;
	return list.map((e) => `${e.severity} ${e.line}:${e.col} ${e.message}`);
}

/** Every state with the composite that holds it, depth first. */
function placed(states: StateNode[], parent = "", out: string[] = []) {
	for (const s of states) {
		out.push(parent ? `${parent}/${s.id}` : s.id);
		placed(s.children ?? [], s.id, out);
	}
	return out;
}

function find(ast: StateDiagramAST, id: string): StateNode | undefined {
	const walk = (states: StateNode[]): StateNode | undefined => {
		for (const s of states) {
			if (s.id === id) return s;
			const hit = walk(s.children ?? []);
			if (hit) return hit;
		}
		return undefined;
	};
	return walk(ast.states);
}

// ─── States ───────────────────────────────────────────────────────────────────

describe("states", () => {
	test("[*] is an end of a transition, not a state", () => {
		const ast = parse(`stateDiagram-v2
  [*] --> Offline`);
		expect(ast.states.map((s) => s.id)).toEqual(["Offline"]);
		expect(ast.transitions).toEqual([{ from: "[*]", to: "Offline" }]);
	});

	test("bare state identifier is registered", () => {
		const ast = parse(`stateDiagram-v2
  Connecting`);
		expect(ast.states.map((s) => s.id)).toContain("Connecting");
	});

	test("state with human-readable label", () => {
		const ast = parse(`stateDiagram-v2
  state "Waiting for reply" as Pending`);
		const s = ast.states.find((s) => s.id === "Pending");
		expect(s?.label).toBe("Waiting for reply");
	});

	test("transitions from and back to the start pseudo-state", () => {
		const ast = parse(`stateDiagram-v2
  [*] --> Connecting
  Connecting --> [*]`);
		expect(ast.transitions).toHaveLength(2);
		expect(ast.transitions[0]?.from).toBe("[*]");
		expect(ast.transitions[1]?.to).toBe("[*]");
	});

	test("transition labels are captured", () => {
		const ast = parse(`stateDiagram-v2
  Idle --> Connecting : user initiated
  Connecting --> Connected : handshake ok`);
		const labeled = ast.transitions.filter((t) => t.label);
		expect(labeled).toHaveLength(2);
		expect(labeled[0]?.label).toBe("user initiated");
	});

	test("compound state with nested children", () => {
		const ast = parse(`stateDiagram-v2
  state "Authenticated Session" as Session {
    state "Browsing" as Browsing
    state "Checking out" as Checkout
    [*] --> Browsing
    Browsing --> Checkout : add to cart
    Checkout --> Browsing : cancel
  }`);
		const compound = ast.states.find((s) => s.id === "Session");
		expect(compound).toBeDefined();
	});
});

// ─── Notes ───────────────────────────────────────────────────────────────────

describe("notes", () => {
	test("inline note right of a state", () => {
		const ast = parse(`stateDiagram-v2
  Connected
  note right of Connected: max 30s idle timeout`);
		expect(ast.notes).toHaveLength(1);
		expect(ast.notes[0]?.state).toBe("Connected");
		expect(ast.notes[0]?.position).toBe("right of");
		expect(ast.notes[0]?.text).toBe("max 30s idle timeout");
	});

	test("inline note left of a state", () => {
		const ast = parse(`stateDiagram-v2
  Connecting
  note left of Connecting: exponential backoff`);
		expect(ast.notes[0]?.position).toBe("left of");
	});
});

// ─── Metadata ────────────────────────────────────────────────────────────────

describe("metadata", () => {
	test("there is no title statement: the title is front matter", () => {
		const source = `stateDiagram-v2
  title WebSocket Connection Lifecycle
  [*] --> Disconnected`;
		expect(parse(source).title).toBeUndefined();
		expect(problems(source)).toEqual(['error 2:9 Unexpected "WebSocket".']);
	});

	test("a diagram starts with its header", () => {
		expect(problems("a --> b")).toEqual([
			"error 1:1 A state diagram starts with stateDiagram-v2 or stateDiagram.",
		]);
	});
});

// ─── Compatibility — parse-without-error fixtures ────────────────────────────
// Exercises the full range of plaintext state diagram syntax.
// The bar: valid input must parse without hard errors (warnings are acceptable).

// Named sources — defined once, referenced in FIXTURES and ROUND_TRIP_CASES.
const src = {
	singleTransitionFromStart: `stateDiagram-v2
  [*] --> Disconnected`,

	fullLifecycleWithReturn: `stateDiagram-v2
  [*] --> Disconnected
  Disconnected --> [*]`,

	fanOutWithLabeledTransitions: `stateDiagram-v2
  [*] --> Idle
  Idle --> Connecting : connect
  Idle --> Maintenance : admin
  Idle --> ShuttingDown : shutdown
  Idle --> [*]`,

	compoundStateWithInternalTransitions: `stateDiagram-v2
  state "Authenticated Session" as Session {
    state "Browsing" as Browsing
    state "Checkout" as Checkout
    [*] --> Browsing
    Browsing --> Checkout : proceed
    Checkout --> Browsing : back
  }`,

	multiLineNoteBlock: `stateDiagram-v2
  Connected
  note right of Connected
  Idle connections are
  closed after 30s
  end note`,

	aliasedStateWithReservedWordInLabel: `stateDiagram-v2
  state "as needed" as OnDemand`,

	plainHeader: `stateDiagram
  [*] --> Offline
  Offline --> Online`,

	selfLoop: `stateDiagram-v2
  Polling --> Polling : no new data`,

	linearChainWithStartAndEnd: `stateDiagram-v2
  [*] --> Pending
  Pending --> Processing
  Processing --> [*]`,

	longLinearChain: `stateDiagram-v2
  [*] --> Init
  Init --> Connecting
  Connecting --> Authenticating
  Authenticating --> Ready
  Ready --> [*]`,

	// Round-trip sources
	simpleLifecycle: `stateDiagram-v2
  [*] --> Disconnected
  Disconnected --> Connected
  Connected --> [*]`,

	transitionsWithEventLabels: `stateDiagram-v2
  [*] --> Offline
  Offline --> Online : connect
  Online --> [*] : disconnect`,

	stateWithDisplayLabel: `stateDiagram-v2
  state "Waiting for Input" as Waiting
  [*] --> Waiting`,
};

describe("compatibility — must parse without error", () => {
	const FIXTURES: [string, string][] = [
		["single transition from start", src.singleTransitionFromStart],
		["full lifecycle with return to start", src.fullLifecycleWithReturn],
		[
			"fan-out with multiple labeled transitions",
			src.fanOutWithLabeledTransitions,
		],
		[
			"compound state with labeled internal transitions",
			src.compoundStateWithInternalTransitions,
		],
		["multi-line note block", src.multiLineNoteBlock],
		[
			"aliased state where alias contains reserved word",
			src.aliasedStateWithReservedWordInLabel,
		],
		["the stateDiagram header", src.plainHeader],
		["self-loop transition", src.selfLoop],
		["linear chain with start and end", src.linearChainWithStartAndEnd],
		["long linear chain", src.longLinearChain],
	];

	for (const [description, source] of FIXTURES) {
		test(description, () => {
			const tokens = tokenize(source);
			const parser = new StateParser(tokens);
			parser.setSource(source.split("\n"));
			const result = parser.parse();
			const hardErrors = result.ok
				? []
				: result.errors.filter((e) => e.severity === "error");
			expect(hardErrors).toHaveLength(0);
		});
	}
});

// ─── Mermaid 12 syntax ───────────────────────────────────────────────────────

describe("header", () => {
	test("a statement may follow the header on its line", () => {
		const ast = parse("stateDiagram-v2 a --> b\n");
		expect(placed(ast.states)).toEqual(["a", "b"]);
		expect(ast.transitions).toHaveLength(1);
	});

	test("an init directive before the header leaves the header alone", () => {
		const ast = parse(
			'%%{init: {"theme": "dark"}}%%\nstateDiagram-v2\n  [*] --> A\n',
		);
		expect(placed(ast.states)).toEqual(["A"]);
	});
});

describe("state descriptions", () => {
	test("id : description names the state", () => {
		const ast = body("  s2 : This is a state description\n  n1:Small State 1");
		expect(ast.states).toEqual([
			{ id: "s2", kind: "state", label: "This is a state description" },
			{ id: "n1", kind: "state", label: "Small State 1" },
		]);
	});

	test("a description may hold colons", () => {
		expect(body("  myState : status: active").states[0]?.label).toBe(
			"status: active",
		);
	});

	test("each further description is a line under the first", () => {
		const ast = body(`  [*] --> State1
  State1 : this is a string
  State1 : this is another string
  state "Long" as s1 : and more`);
		expect(find(ast, "State1")).toMatchObject({
			label: "this is a string",
			descriptions: ["this is another string"],
		});
		expect(find(ast, "s1")).toMatchObject({
			label: "Long",
			descriptions: ["and more"],
		});
	});

	test("text is kept as written: breaks and entity codes are for drawing", () => {
		const ast = body(`  state "Line1<br/>Line2" as br1
  a --> b : one\\ntwo
  c : say #quot;hi#quot;`);
		expect(find(ast, "br1")?.label).toBe("Line1<br/>Line2");
		expect(ast.transitions[0]?.label).toBe("one\\ntwo");
		expect(find(ast, "c")?.label).toBe("say #quot;hi#quot;");
	});

	test("a composite takes one description only", () => {
		expect(
			problems(
				"stateDiagram-v2\n  A : one\n  A : two\n  state A {\n    x\n  }",
			),
		).toEqual(["error 3:3 A composite state has one description; A has more."]);
	});
});

describe("state ids", () => {
	test("an id is anything but whitespace, a colon, a dash, or a brace", () => {
		const ast = body(`  A/B --> C?
  Still%Active --> D#1
  Zustand_ä --> E(1)
  开始 --> 结束`);
		expect(placed(ast.states)).toEqual([
			"A/B",
			"C?",
			"Still%Active",
			"D#1",
			"Zustand_ä",
			"E(1)",
			"开始",
			"结束",
		]);
		expect(ast.transitions.map((t) => `${t.from}>${t.to}`)).toEqual([
			"A/B>C?",
			"Still%Active>D#1",
			"Zustand_ä>E(1)",
			"开始>结束",
		]);
	});

	test("title, accTitle, and accDescr may name states", () => {
		const ast = body(`  title --> Editing
  Editing --> title : back
  accTitle --> accDescr`);
		expect(ast.title).toBeUndefined();
		expect(ast.accTitle).toBeUndefined();
		expect(placed(ast.states)).toEqual([
			"title",
			"Editing",
			"accTitle",
			"accDescr",
		]);
		expect(ast.transitions).toHaveLength(3);
	});

	test("direction names a state unless a direction follows it", () => {
		const ast = body("  direction --> x\n  direction : heading");
		expect(placed(ast.states)).toEqual(["direction", "x"]);
		expect(find(ast, "direction")?.label).toBe("heading");
		expect(ast.direction).toBeUndefined();
	});

	test("state, note, class, and style open statements, as in Mermaid", () => {
		expect(
			problems(
				"stateDiagram-v2\n  state --> x\n  note --> x\n  class --> x\n  style : y",
			),
		).toEqual([
			"error 2:9 state needs a name.",
			"error 3:3 note needs left of or right of, then a state.",
			"error 4:3 class needs state ids and a class name.",
			"error 5:3 style needs state ids and at least one property:value.",
		]);
	});

	test("a semicolon is part of an id, not the end of a statement", () => {
		const ast = body("  [*] --> A;\n  A; --> B");
		expect(placed(ast.states)).toEqual(["A;", "B"]);
	});

	test("keywords are read in any case", () => {
		const ast = body('  State "Long name" AS s1\n  NOTE RIGHT OF s1 : shout');
		expect(ast.states).toEqual([
			{ id: "s1", kind: "state", label: "Long name" },
		]);
		expect(ast.notes).toEqual([
			{ position: "right of", state: "s1", text: "shout" },
		]);
	});
});

describe("transitions", () => {
	test("spaces around the arrow and the colon are optional", () => {
		const ast = body("  a-->b\n  [*]--> a\n  b-->[*]\n  s1-->s2:go");
		expect(ast.transitions).toEqual([
			{ from: "a", to: "b" },
			{ from: "[*]", to: "a" },
			{ from: "b", to: "[*]" },
			{ from: "s1", to: "s2", label: "go" },
		]);
	});

	test("only --> is an arrow", () => {
		expect(
			problems("stateDiagram-v2\n  a -> b\n  c ==> d\n  e -.-> f"),
		).toEqual([
			'error 2:5 Unexpected "->".',
			'error 3:5 Unexpected "==>".',
			'error 4:5 Unexpected "-.->".',
		]);
	});

	test("an arrow needs a state after it, and a colon needs text", () => {
		expect(problems("stateDiagram-v2\n  a -->\n  b --> c :")).toEqual([
			"error 2:8 Expected a state after -->.",
			"error 3:11 Expected text after the colon.",
		]);
	});

	test("one statement to a line", () => {
		expect(problems("stateDiagram-v2\n  a b\n  c --> d --> e")).toEqual([
			'error 2:5 Unexpected "b".',
			'error 3:11 Unexpected "-->".',
		]);
	});
});

describe("composite states", () => {
	test("a transition from [*] carries the composite it was written in", () => {
		const ast = body(`  [*] --> First
  state First {
    [*] --> second
    second --> [*]
    second --> third
  }`);
		expect(placed(ast.states)).toEqual([
			"First",
			"First/second",
			"First/third",
		]);
		expect(ast.transitions).toEqual([
			{ from: "[*]", to: "First" },
			{ from: "[*]", to: "second", scope: "First" },
			{ from: "second", to: "[*]", scope: "First" },
			{ from: "second", to: "third" },
		]);
	});

	test("a body may sit on one line, with or without a space before it", () => {
		expect(placed(body("  state valid { X }").states)).toEqual([
			"valid",
			"valid/X",
		]);
		expect(placed(body("  state valid{ X }").states)).toEqual([
			"valid",
			"valid/X",
		]);
	});

	test("an empty body still makes a composite", () => {
		expect(body("  state A {\n  }").states).toEqual([
			{ id: "A", kind: "state", children: [] },
		]);
	});

	test("a state belongs to the last composite that mentions it", () => {
		const ast = body(`  Inactive --> Idle: ACT
  state Active {
    Idle --> Busy
  }
  Busy --> Inactive`);
		expect(placed(ast.states)).toEqual([
			"Inactive",
			"Active",
			"Active/Idle",
			"Active/Busy",
		]);
	});

	test("a composite named on a line of its own", () => {
		const ast = body(`  NamedComposite: Another Composite
  state NamedComposite {
    namedSimple: Another simple
  }`);
		expect(find(ast, "NamedComposite")?.label).toBe("Another Composite");
		expect(find(ast, "namedSimple")?.label).toBe("Another simple");
	});

	test("a name of two words is an error, as is a missing brace", () => {
		expect(problems("stateDiagram-v2\n  state invalid syntax { Y }")).toEqual([
			"error 2:9 State name must be a single word.",
		]);
		expect(problems("stateDiagram-v2\n  state A {\n    a --> b")).toEqual([
			"error 2:3 state A { has no closing }.",
		]);
		expect(problems("stateDiagram-v2\n  }")).toEqual([
			"error 2:3 } without a composite state.",
		]);
	});

	test("a state cannot hold itself", () => {
		expect(
			problems(
				"stateDiagram-v2\n  state A {\n    state B {\n      A\n    }\n  }",
			),
		).toEqual(["error 4:7 A cannot be inside itself."]);
	});
});

describe("choice, fork, join", () => {
	test("<<choice>>, <<fork>>, <<join>> set the kind and add no state", () => {
		const ast = body(`  state if_state <<choice>>
  state fork_state <<fork>>
  state join_state <<JOIN>>
  if_state --> fork_state`);
		expect(ast.states).toEqual([
			{ id: "if_state", kind: "choice" },
			{ id: "fork_state", kind: "fork" },
			{ id: "join_state", kind: "join" },
		]);
	});

	test("the [[ ]] spelling means the same", () => {
		const ast = body(
			"  state c1 [[choice]]\n  state f1 [[fork]]\n  state j1 [[join]]",
		);
		expect(ast.states.map((s) => s.kind)).toEqual(["choice", "fork", "join"]);
	});

	test("the marker may come after the state is first used", () => {
		const ast = body("  a --> pick\n  state pick <<choice>>");
		expect(find(ast, "pick")?.kind).toBe("choice");
	});
});

describe("notes (Mermaid 12)", () => {
	test("a block note keeps its lines, and only end note closes it", () => {
		const ast = body(`  State1
  note right of State1
    first line
    end of the shift happens here
    this one holds end note inside
  end note
  State1 --> State2`);
		expect(ast.notes).toEqual([
			{
				position: "right of",
				state: "State1",
				text: "first line\nend of the shift happens here\nthis one holds end note inside",
			},
		]);
		expect(ast.transitions).toHaveLength(1);
	});

	test("a note makes the state it is on", () => {
		const ast = body("  A --> B\n  note right of Missing : three");
		expect(placed(ast.states)).toEqual(["A", "B", "Missing"]);
	});

	test("a note written in a composite puts its state there", () => {
		const ast = body("  state Outer {\n    note left of b : inner\n  }");
		expect(placed(ast.states)).toEqual(["Outer", "Outer/b"]);
	});

	test("a note with no end note is an error", () => {
		expect(
			problems(
				"stateDiagram-v2\n  note right of A\n    never closed\n  A --> B",
			),
		).toEqual(["error 2:3 The note has no end note."]);
	});

	test("a floating note is read, and reported as not drawn", () => {
		const source = 'stateDiagram-v2\n  state foo\n  note "floating" as N1';
		expect(parse(source).notes).toEqual([]);
		expect(placed(parse(source).states)).toEqual(["foo"]);
		expect(problems(source)).toEqual([
			"warning 3:3 A floating note is not drawn.",
		]);
	});

	test("a note on one line holds no colon; a block note may", () => {
		expect(
			problems("stateDiagram-v2\n  note right of A : see: the docs"),
		).toEqual([
			'error 2:24 A note on one line cannot hold ":"; write it between note and end note.',
		]);
		const ast = body("  note right of A\n    see: the docs; twice\n  end note");
		expect(ast.notes[0]?.text).toBe("see: the docs; twice");
	});

	test("a note needs a side", () => {
		expect(problems("stateDiagram-v2\n  note over A : x")).toEqual([
			"error 2:3 note needs left of or right of, then a state.",
		]);
	});
});

describe("concurrency", () => {
	test("-- splits a composite into regions", () => {
		const ast = body(`  state Active {
    [*] --> NumLockOff
    NumLockOff --> NumLockOn
    --
    [*] --> CapsLockOff
    --
    ScrollLockOff
  }`);
		const active = find(ast, "Active");
		expect(active?.regions).toBe(3);
		expect(active?.children?.map((c) => [c.id, c.region])).toEqual([
			["NumLockOff", 0],
			["NumLockOn", 0],
			["CapsLockOff", 1],
			["ScrollLockOff", 2],
		]);
		expect(ast.transitions).toEqual([
			{ from: "[*]", to: "NumLockOff", scope: "Active", region: 0 },
			{ from: "NumLockOff", to: "NumLockOn" },
			{ from: "[*]", to: "CapsLockOff", scope: "Active", region: 1 },
		]);
	});

	test("a divider with nothing on one side of it divides nothing", () => {
		const ast = body("  state A {\n    --\n    x\n    --\n  }");
		expect(find(ast, "A")).toEqual({
			id: "A",
			kind: "state",
			children: [{ id: "x", kind: "state" }],
		});
	});

	test("-- outside a composite is an error", () => {
		expect(problems("stateDiagram-v2\n  a\n  --\n  b")).toEqual([
			"error 3:3 -- separates regions inside a composite state.",
		]);
	});
});

describe("direction", () => {
	test("at the top level and inside a composite", () => {
		const ast = body(`  direction LR
  state B {
    direction RL
    a --> b
  }
  state C {
    direction td
    c
  }`);
		expect(ast.direction).toBe("LR");
		expect(find(ast, "B")?.direction).toBe("RL");
		expect(find(ast, "C")?.direction).toBe("TB");
		expect(placed(ast.states)).toEqual(["B", "B/a", "B/b", "C", "C/c"]);
	});

	test("every direction Mermaid has, and no other", () => {
		for (const [word, direction] of [
			["TB", "TB"],
			["TD", "TB"],
			["BT", "BT"],
			["LR", "LR"],
			["RL", "RL"],
		]) {
			expect(body(`  direction ${word}`).direction).toBe(direction);
		}
		expect(problems("stateDiagram-v2\n  direction XX")).toEqual([
			"error 2:3 direction is one of TB, TD, BT, LR, RL.",
		]);
	});
});

describe("comments", () => {
	test("%% ends a statement wherever it comes", () => {
		const ast = body(`  [*] --> Moving%% attached
%% a line of its own
  Moving --> Still %% trailing
  Still --> Crash : boom %% after text
  state Deep {
    %% inside
    slow --> fast %%inline
  }`);
		expect(placed(ast.states)).toEqual([
			"Moving",
			"Still",
			"Crash",
			"Deep",
			"Deep/slow",
			"Deep/fast",
		]);
		expect(ast.transitions.map((t) => t.label)).toEqual([
			undefined,
			undefined,
			"boom",
			undefined,
		]);
	});

	test("a # line is a comment, and a single % is not", () => {
		const ast = body("  # a hash comment\n  Still%Active --> B # why");
		expect(placed(ast.states)).toEqual(["Still%Active", "B"]);
	});

	test("text ends at a semicolon, unless it is an entity code's", () => {
		expect(find(body("  c : say #quot;hi#quot;"), "c")?.label).toBe(
			"say #quot;hi#quot;",
		);
		expect(problems("stateDiagram-v2\n  a --> b : go; on\n  c : x::y")).toEqual(
			['error 2:15 Unexpected ";".', 'error 3:8 Unexpected "::y".'],
		);
	});
});

describe("styling", () => {
	test("classDef, class, and ::: give states their classes", () => {
		const ast = body(`  classDef notMoving fill:white
  classDef movement font-style:italic;
  classDef badBadEvent fill:#f00,color:white,font-weight:bold
  [*] --> Still:::notMoving
  Still --> Moving
  Moving --> Crash
  Crash:::badBadEvent --> [*]
  solo:::movement
  class Moving, Crash movement
  class end badBadEvent`);
		expect(ast.classDefs).toEqual({
			notMoving: ["fill:white"],
			movement: ["font-style:italic"],
			badBadEvent: ["fill:#f00", "color:white", "font-weight:bold"],
		});
		expect(find(ast, "Still")?.classes).toEqual(["notMoving"]);
		expect(find(ast, "Moving")?.classes).toEqual(["movement"]);
		expect(find(ast, "Crash")?.classes).toEqual(["badBadEvent", "movement"]);
		expect(find(ast, "solo")?.classes).toEqual(["movement"]);
		// A class for an id nothing else names makes no state.
		expect(find(ast, "end")).toBeUndefined();
		expect(ast.transitions).toEqual([
			{ from: "[*]", to: "Still" },
			{ from: "Still", to: "Moving" },
			{ from: "Moving", to: "Crash" },
			{ from: "Crash", to: "[*]" },
		]);
	});

	test("::: before transition text, and on [*]", () => {
		const ast = body("  a --> b:::ex : go\n  [*]:::ex --> b");
		expect(ast.transitions).toEqual([
			{ from: "a", to: "b", label: "go" },
			{ from: "[*]", to: "b" },
		]);
		expect(find(ast, "b")?.classes).toEqual(["ex"]);
		expect(placed(ast.states)).toEqual(["a", "b"]);
	});

	test("style puts declarations on states", () => {
		const ast = body(
			"  id1\n  id2\n  style id1,id2 background:#bbb, font-weight:bold",
		);
		expect(find(ast, "id1")?.styles).toEqual([
			"background:#bbb",
			"font-weight:bold",
		]);
		expect(find(ast, "id2")?.styles).toEqual(find(ast, "id1")?.styles);
	});

	test("classDef default, and class names that are object keys", () => {
		const ast = body(`  classDef default fill:#f00
  classDef constructor fill:blue
  classDef __proto__ fill:green
  [*] --> constructor
  class constructor constructor`);
		expect(Object.keys(ast.classDefs ?? {})).toEqual([
			"default",
			"constructor",
			"__proto__",
		]);
		expect(find(ast, "constructor")?.classes).toEqual(["constructor"]);
	});

	test("statements short of what they need are errors", () => {
		expect(
			problems(
				"stateDiagram-v2\n  classDef x\n  class a\n  style a\n  click a",
			),
		).toEqual([
			"error 2:3 classDef needs a name and at least one property:value.",
			"error 3:3 class needs state ids and a class name.",
			"error 4:3 style needs state ids and at least one property:value.",
			'error 5:3 click takes href "link", or "link" "tooltip", each in quotes.',
		]);
	});
});

describe("links", () => {
	test("click id href and click id with a tooltip", () => {
		const ast = body(`  S1 --> S2
  click S1 "https://example.com" "Go to Example"
  click S2 href "https://example.org"`);
		expect(find(ast, "S1")?.link).toEqual({
			href: "https://example.com",
			tooltip: "Go to Example",
		});
		expect(find(ast, "S2")?.link).toEqual({ href: "https://example.org" });
	});

	test("a link alone, or href with a tooltip, is not a click Mermaid has", () => {
		expect(
			problems(
				'stateDiagram-v2\n  a\n  click a "https://example.com"\n  click a href "x" "tip"',
			),
		).toEqual([
			'error 3:3 click takes href "link", or "link" "tooltip", each in quotes.',
			'error 4:20 Unexpected ""tip"".',
		]);
	});

	test("class and style take ids of word characters only", () => {
		expect(
			problems("stateDiagram-v2\n  a/b\n  class a/b hot\n  style a/b fill:red"),
		).toEqual([
			"error 3:3 class needs state ids and a class name.",
			"error 4:3 style needs state ids and at least one property:value.",
		]);
	});

	test("a click on no state is reported", () => {
		expect(problems('stateDiagram-v2\n  a\n  click nope href "x"')).toEqual([
			"warning 3:3 click names nope, which is not a state.",
		]);
	});
});

describe("accessibility and statements with no effect", () => {
	test("accTitle, accDescr, and accDescr over several lines", () => {
		const ast = body(`  accTitle: The title
  accDescr {
    a simple description
    on two lines
  }
  [*] --> A`);
		expect(ast.accTitle).toBe("The title");
		expect(ast.accDescr).toBe("a simple description\non two lines");
		expect(placed(ast.states)).toEqual(["A"]);
		expect(body("  accDescr: one line").accDescr).toBe("one line");
	});

	test("hide empty description and scale are read and make no states", () => {
		const ast = body(
			"  hide empty description\n  scale 350 width\n  [*] --> State1",
		);
		expect(placed(ast.states)).toEqual(["State1"]);
		expect(problems("stateDiagram-v2\n  scale 350")).toEqual([
			"error 2:3 scale takes a number and width: scale 350 width.",
		]);
	});
});

describe("errors", () => {
	test("each carries its line and column, and parsing goes on", () => {
		const source = "stateDiagram-v2\n  a --> b\n  a -- b\n  c --> d";
		expect(problems(source)).toEqual(['error 3:5 Unexpected "--".']);
		expect(placed(parse(source).states)).toEqual(["a", "b", "c", "d"]);
	});
});

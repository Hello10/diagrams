/**
 * Unit tests for the SequenceParser in isolation: structural assertions on
 * the AST for every statement of the Mermaid 12 sequence grammar, and an
 * error with a position for whatever is not in it.
 */

import type { ParseError } from "../../types.ts";
import { SequenceParser } from "./SequenceParser.ts";
import { SequenceRenderer } from "./SequenceRenderer.ts";
import type {
	ActivationStatement,
	MessageStatement,
	NoteStatement,
	SequenceDiagramAST,
	SequenceStatement,
} from "./sequenceTypes.ts";

function run(src: string) {
	return new SequenceParser(src).parse();
}

/** The AST of a source that must parse without errors. */
function parse(src: string): SequenceDiagramAST {
	const result = run(src);
	if (!result.ok) {
		throw new Error(
			`Parse failed: ${result.errors.map((e) => `L${e.line}:${e.col} ${e.message}`).join("; ")}`,
		);
	}
	return result.ast;
}

/** The errors of a source that must not parse. */
function errors(src: string): ParseError[] {
	const result = run(src);
	expect(result.ok).toBe(false);
	return result.ok ? [] : result.errors;
}

/** Statements under `sequenceDiagram`, one per line. */
function d(...lines: string[]): string {
	return ["sequenceDiagram", ...lines.map((line) => `  ${line}`)].join("\n");
}

function flat(stmts: SequenceStatement[]): SequenceStatement[] {
	return stmts.flatMap((s) => [
		s,
		...("statements" in s ? flat(s.statements) : []),
		...("branches" in s ? s.branches.flatMap((b) => flat(b.statements)) : []),
		...("options" in s ? s.options.flatMap((o) => flat(o.statements)) : []),
	]);
}

function messages(ast: SequenceDiagramAST): MessageStatement[] {
	return flat(ast.statements).filter(
		(s): s is MessageStatement => s.kind === "message",
	);
}

function notes(ast: SequenceDiagramAST): NoteStatement[] {
	return flat(ast.statements).filter(
		(s): s is NoteStatement => s.kind === "note",
	);
}

function activations(ast: SequenceDiagramAST): ActivationStatement[] {
	return flat(ast.statements).filter(
		(s): s is ActivationStatement => s.kind === "activation",
	);
}

const ids = (ast: SequenceDiagramAST) => ast.participants.map((p) => p.actor);
const kinds = (stmts: SequenceStatement[]) => stmts.map((s) => s.kind);

// ─── Participants ─────────────────────────────────────────────────────────────

describe("participants", () => {
	test("explicit declarations fix the order", () => {
		const ast = parse(
			d("participant Client", "participant Server", "Server->>Client: hi"),
		);
		expect(ids(ast)).toEqual(["Client", "Server"]);
	});

	test("participant with alias", () => {
		const ast = parse(d("participant C as Client"));
		expect(ast.participants).toEqual([
			{ actor: "C", alias: "Client", kind: "participant" },
		]);
	});

	test("actor keyword (distinct from participant)", () => {
		const ast = parse(d("actor User"));
		expect(ast.participants[0]?.kind).toBe("actor");
	});

	test("implicit participants are registered from messages, once, in order of appearance", () => {
		const ast = parse(
			d(
				"Client->>Auth: Authenticate",
				"Auth-->>Client: Token issued",
				"participant Client",
			),
		);
		expect(ids(ast)).toEqual(["Client", "Auth"]);
	});

	test("an alias that starts with punctuation is kept whole", () => {
		const ast = parse(
			d("participant A as (legacy) A", "participant B as <<svc>> B"),
		);
		expect(ast.participants.map((p) => p.alias)).toEqual([
			"(legacy) A",
			"<<svc>> B",
		]);
	});

	test("ids may hold spaces, dashes, equals signs, digits, and non-ASCII letters", () => {
		const ast = parse(
			d(
				"participant Alice Cooper",
				"participant Alice-in-Wonderland",
				"participant Alice=Wonderland",
				"participant 1 as One",
				"participant Zoë",
				"Alice Cooper->>Alice-in-Wonderland: a",
				"Alice-in-Wonderland-->Alice=Wonderland: b",
				"Alice=Wonderland->1: c",
				"1->>Zoë: d",
				"Zoë->>Алиса: 你好",
			),
		);
		expect(ids(ast)).toEqual([
			"Alice Cooper",
			"Alice-in-Wonderland",
			"Alice=Wonderland",
			"1",
			"Zoë",
			"Алиса",
		]);
		expect(messages(ast).map((m) => [m.from, m.arrow, m.to, m.label])).toEqual([
			["Alice Cooper", "->>", "Alice-in-Wonderland", "a"],
			["Alice-in-Wonderland", "-->", "Alice=Wonderland", "b"],
			["Alice=Wonderland", "->", "1", "c"],
			["1", "->>", "Zoë", "d"],
			["Zoë", "->>", "Алиса", "你好"],
		]);
	});

	test("`link` can be a participant id", () => {
		const ast = parse(
			d("participant Link as Channel", "A->>Link: message", "Link-->>A: reply"),
		);
		expect(ids(ast)).toEqual(["Link", "A"]);
		expect(messages(ast)).toHaveLength(2);
	});

	test("keywords are read in any case", () => {
		const ast = parse(
			d(
				"Participant A",
				"Actor B",
				"A->>B: one",
				"Activate B",
				"Loop again",
				"  B->>A: two",
				"End",
				"Deactivate B",
				"NOTE OVER A: shout",
			),
		);
		expect(ast.participants).toEqual([
			{ actor: "A", kind: "participant" },
			{ actor: "B", kind: "actor" },
		]);
		expect(kinds(ast.statements)).toEqual([
			"message",
			"activation",
			"loop",
			"activation",
			"note",
		]);
	});

	describe("@{ … } configuration", () => {
		for (const type of [
			"boundary",
			"control",
			"entity",
			"database",
			"collections",
			"queue",
		] as const) {
			test(`type ${type}`, () => {
				const ast = parse(
					d(`participant Alice@{ "type" : "${type}" }`, "Alice->>Bob: hi"),
				);
				expect(ast.participants[0]).toEqual({ actor: "Alice", kind: type });
				expect(messages(ast)).toHaveLength(1);
			});
		}

		test("quotes are optional or single, and a space may come before @{", () => {
			const ast = parse(
				d(
					'participant Carl@{ type: "database" }',
					"participant David@{ \"type\" : 'database' }",
					"participant Eve @{ type: 'database' }",
					'participant kebab-case@{ "type"   :   "database"    }',
				),
			);
			expect(ast.participants.map((p) => [p.actor, p.kind])).toEqual([
				["Carl", "database"],
				["David", "database"],
				["Eve", "database"],
				["kebab-case", "database"],
			]);
		});

		test("the type the config gives wins over the keyword", () => {
			const ast = parse(
				d(
					'actor DB@{ "type": "database" } as User Database',
					'participant U@{ "type": "actor" }',
					'actor P@{ "type": "participant" }',
				),
			);
			expect(ast.participants).toEqual([
				{ actor: "DB", kind: "database", alias: "User Database" },
				{ actor: "U", kind: "actor" },
				{ actor: "P", kind: "participant" },
			]);
		});

		test("an inline alias labels the participant", () => {
			const ast = parse(
				d('participant API@{ "type": "boundary", "alias": "Public API" }'),
			);
			expect(ast.participants[0]).toEqual({
				actor: "API",
				kind: "boundary",
				alias: "Public API",
			});
		});

		test("an alias alone, without a type", () => {
			const ast = parse(d('participant API@{ "alias": "Public API" }'));
			expect(ast.participants[0]).toEqual({
				actor: "API",
				kind: "participant",
				alias: "Public API",
			});
		});

		test("`as` wins over the inline alias", () => {
			const ast = parse(
				d(
					'participant API@{ "type": "boundary", "alias": "Internal Name" } as External Name',
				),
			);
			expect(ast.participants[0]?.alias).toBe("External Name");
		});

		test("the config may be written one entry per line", () => {
			const ast = parse(
				d(
					"participant API@{",
					'  type: "queue"',
					'  alias: "Jobs"',
					"}",
					"API->>API: tick",
				),
			);
			expect(ast.participants[0]).toMatchObject({
				kind: "queue",
				alias: "Jobs",
			});
			expect(messages(ast)).toHaveLength(1);
		});

		test("an unknown type is an error", () => {
			expect(
				errors(d('participant A@{ "type": "robot" }'))[0]?.message,
			).toMatch(/Unknown participant type "robot"/);
		});

		test("malformed configuration is an error", () => {
			for (const line of [
				'participant D@{ "type: "entity" }',
				'participant C@{ "type" "control" }',
				'participant E@{ "type": "entity"',
			]) {
				expect(errors(d(line, "A->>B: after"))).toHaveLength(1);
			}
		});
	});

	test("a later declaration that gives no label changes nothing", () => {
		const ast = parse(
			d("Alice->>Bob: hi", "actor Alice", "actor Bob as Robert"),
		);
		expect(ast.participants).toEqual([
			{ actor: "Alice", kind: "participant" },
			{ actor: "Bob", kind: "actor", alias: "Robert" },
		]);
	});

	test("a name that cannot be an id is an error", () => {
		expect(errors(d("participant A <br> B"))[0]?.message).toMatch(
			/cannot contain "<"/,
		);
		expect(errors(d("participant"))[0]?.message).toMatch(
			/Expected a participant/,
		);
		expect(errors(d("participant A as"))[0]?.message).toMatch(/label after as/);
	});
});

// ─── Creation and destruction ─────────────────────────────────────────────────

describe("create and destroy", () => {
	test("create declares a participant and marks the message that creates it", () => {
		const ast = parse(
			d(
				"Alice->>Bob: Hello Bob",
				"create participant Carl",
				"Alice->>Carl: Hi Carl!",
				"create actor D as Donald",
				"Carl->>D: Hi!",
			),
		);
		expect(ast.participants).toEqual([
			{ actor: "Alice", kind: "participant" },
			{ actor: "Bob", kind: "participant" },
			{ actor: "Carl", kind: "participant" },
			{ actor: "D", kind: "actor", alias: "Donald" },
		]);
		expect(kinds(ast.statements)).toEqual([
			"message",
			"create",
			"message",
			"create",
			"message",
		]);
		expect(ast.statements[1]).toEqual({ kind: "create", actor: "Carl" });
	});

	test("destroy marks the message that ends a lifeline, sent or received", () => {
		const ast = parse(
			d(
				"Alice->>Carl: Hi",
				"destroy Carl",
				"Alice-xCarl: We are too many",
				"destroy Alice",
				"Alice->>Bob: I agree",
			),
		);
		expect(ast.statements[1]).toEqual({ kind: "destroy", actor: "Carl" });
		expect(ast.statements[3]).toEqual({ kind: "destroy", actor: "Alice" });
	});

	test("create needs a message to the new participant next", () => {
		expect(
			errors(
				d("Alice->>Bob: hi", "create participant Carl", "Alice->>Bob: again"),
			)[0],
		).toMatchObject({
			message: "create Carl must be followed by a message to Carl.",
			line: 3,
		});
		expect(errors(d("create participant Carl"))[0]?.message).toMatch(
			/not followed by a message to Carl/,
		);
	});

	test("a created participant needs an id that is not in use", () => {
		expect(
			errors(
				d("Alice->>Bob: hi", "create participant Bob", "Alice->>Bob: x"),
			)[0]?.message,
		).toMatch(/Bob already exists/);
	});

	test("destroy needs a message to or from the participant next", () => {
		expect(
			errors(d("A->>B: hi", "destroy B", "A->>C: other"))[0]?.message,
		).toBe("destroy B must be followed by a message to or from B.");
	});

	test("create must be followed by participant or actor", () => {
		expect(errors(d("create Carl"))[0]?.message).toMatch(
			/participant or actor after create/,
		);
	});
});

// ─── Boxes ────────────────────────────────────────────────────────────────────

describe("boxes", () => {
	const box = (header: string) =>
		parse(
			d(
				header,
				"participant A",
				"participant J",
				"end",
				"participant B",
				"A->>J: Hello",
				"J->>B: Hello",
			),
		);

	test("colour name and label", () => {
		const ast = box("box Purple Alice & John");
		expect(ast.boxes).toEqual([
			{ color: "Purple", label: "Alice & John", participants: ["A", "J"] },
		]);
		expect(ids(ast)).toEqual(["A", "J", "B"]);
		expect(kinds(ast.statements)).toEqual(["message", "message"]);
	});

	test("label only: a first word that is not a colour is part of the label", () => {
		expect(box("box Another Group").boxes).toEqual([
			{ label: "Another Group", participants: ["A", "J"] },
		]);
	});

	test("colour functions, with and without a label", () => {
		expect(box("box rgb(33,66,99)").boxes[0]).toEqual({
			color: "rgb(33,66,99)",
			participants: ["A", "J"],
		});
		expect(box("box rgba(33,66,99,0.5) Back end").boxes[0]).toMatchObject({
			color: "rgba(33,66,99,0.5)",
			label: "Back end",
		});
		expect(box("box hsl(10, 40%, 90%)").boxes[0]?.color).toBe(
			"hsl(10, 40%, 90%)",
		);
		expect(box("box hsla(10, 40%, 90%, 0.5)").boxes[0]?.color).toBe(
			"hsla(10, 40%, 90%, 0.5)",
		);
	});

	test("`transparent` lets a label begin with a colour name", () => {
		expect(box("box transparent Aqua").boxes[0]).toEqual({
			color: "transparent",
			label: "Aqua",
			participants: ["A", "J"],
		});
	});

	test("a box with neither colour nor label", () => {
		expect(box("box").boxes).toEqual([{ participants: ["A", "J"] }]);
	});

	test("participants in a box keep their kind and alias", () => {
		const ast = parse(
			d("box Team", 'actor U@{ "type": "entity" } as User', "end"),
		);
		expect(ast.participants[0]).toEqual({
			actor: "U",
			kind: "entity",
			alias: "User",
		});
	});

	test("a box takes in a participant declared before it", () => {
		const ast = parse(
			d(
				"participant A as Alice",
				"box Team",
				"participant A",
				"participant B",
				"end",
			),
		);
		expect(ast.participants[0]).toEqual({
			actor: "A",
			alias: "Alice",
			kind: "participant",
		});
		expect(ast.boxes[0]?.participants).toEqual(["A", "B"]);
	});

	test("a participant belongs to one box", () => {
		expect(
			errors(
				d("box One", "participant A", "end", "box Two", "participant A", "end"),
			)[0]?.message,
		).toMatch(/A is already in another box/);
	});

	test("a box holds declarations only, and needs an end", () => {
		expect(errors(d("box Team", "A->>B: hi", "end"))[0]?.message).toMatch(
			/A box holds participant and actor declarations only/,
		);
		expect(errors(d("box Team", "participant A"))[0]).toMatchObject({
			message: "box has no end.",
			line: 2,
		});
	});
});

// ─── Messages ─────────────────────────────────────────────────────────────────

describe("messages", () => {
	const ARROWS = [
		"->",
		"-->",
		"->>",
		"-->>",
		"<<->>",
		"<<-->>",
		"-x",
		"--x",
		"-)",
		"--)",
		"-|\\",
		"--|\\",
		"-|/",
		"--|/",
		"/|-",
		"/|--",
		"\\|-",
		"\\|--",
		"-\\\\",
		"--\\\\",
		"-//",
		"--//",
		"//-",
		"//--",
		"\\\\-",
		"\\\\--",
	];

	for (const arrow of ARROWS) {
		test(`arrow ${arrow}`, () => {
			for (const line of [`A${arrow}B: hi`, `A ${arrow} B: hi`]) {
				const ast = parse(d(line));
				expect(ids(ast)).toEqual(["A", "B"]);
				expect(messages(ast)).toEqual([
					{ kind: "message", from: "A", to: "B", label: "hi", arrow },
				]);
			}
		});
	}

	test("message text is kept whole, whatever it starts with or holds", () => {
		const ast = parse(
			d(
				"Client ->> Auth: POST /login, credentials attached",
				"A->>B: 'single' reply",
				"B->>A: +1 agreed",
				"A->>B: ?",
				"B->>A: /orders/42",
				"A->>B: (end)",
				"B->>A: Set-Cookie: session -> <b>x</b>",
				'A->>B: Click "Sign in"',
			),
		);
		expect(messages(ast).map((m) => m.label)).toEqual([
			"POST /login, credentials attached",
			"'single' reply",
			"+1 agreed",
			"?",
			"/orders/42",
			"(end)",
			"Set-Cookie: session -> <b>x</b>",
			'Click "Sign in"',
		]);
	});

	test("a message may have a colon and no text, or no space after the colon", () => {
		const ast = parse(d("Alice->>Bob:", "Bob->>Alice:Got it!"));
		expect(messages(ast).map((m) => m.label)).toEqual(["", "Got it!"]);
	});

	test("self-message (same actor both ends)", () => {
		const msg = messages(parse(d("Worker ->> Worker: process queue")))[0];
		expect(msg?.from).toBe("Worker");
		expect(msg?.to).toBe("Worker");
	});

	test("`#` starts a comment and `;` ends the statement", () => {
		const ast = parse(
			d(
				"Alice->Bob: -:<>,;# comment",
				"Alice->>Bob: Hi; Bob-->>Alice: Yo # note to self",
			),
		);
		expect(messages(ast).map((m) => [m.from, m.arrow, m.label])).toEqual([
			["Alice", "->", "-:<>,"],
			["Alice", "->>", "Hi"],
			["Bob", "-->>", "Yo"],
		]);
	});

	test("the whole diagram may be on one line", () => {
		const ast = parse(
			"sequenceDiagram;Alice->Bob: Hello Bob;Bob-->Alice: I am good thanks!;",
		);
		expect(messages(ast).map((m) => m.label)).toEqual([
			"Hello Bob",
			"I am good thanks!",
		]);
	});

	test("entity codes become their characters, and are not comments or separators", () => {
		const ast = parse(
			d(
				"A->>B: I #9829; you #infin; times more!",
				"A->>B: one#59; two #35;3",
				"A->>B: #unknown; stays",
			),
		);
		expect(messages(ast).map((m) => m.label)).toEqual([
			"I ♥ you ∞ times more!",
			"one; two #3",
			"#unknown; stays",
		]);
	});

	test("<br> in any spelling is a line break; a backslash-n is not", () => {
		const ast = parse(
			d(
				"A->>B: one<br>two<br/>three<br />four<BR\t/>five",
				"A->>B: print(\\n)",
			),
		);
		expect(messages(ast).map((m) => m.label)).toEqual([
			"one\ntwo\nthree\nfour\nfive",
			"print(\\n)",
		]);
	});

	test("wrap: and nowrap: are settings, not text", () => {
		const ast = parse(
			d("A->>B:wrap: single-line text", "A->>B: nowrap: other", "A->>B: plain"),
		);
		expect(messages(ast).map((m) => [m.label, m.wrap])).toEqual([
			["single-line text", true],
			["other", false],
			["plain", undefined],
		]);
	});

	describe("central connections", () => {
		test("() after the arrow, before it, or both", () => {
			const ast = parse(
				d(
					"Alice->>()John: Hello John",
					"Alice()->>John: How are you?",
					"John()->>()Alice: Great!",
					"Alice ()<<-->>() John: spaced",
				),
			);
			expect(
				messages(ast).map((m) => [m.from, m.arrow, m.to, m.central]),
			).toEqual([
				["Alice", "->>", "John", "to"],
				["Alice", "->>", "John", "from"],
				["John", "->>", "Alice", "both"],
				["Alice", "<<-->>", "John", "both"],
			]);
			expect(ids(ast)).toEqual(["Alice", "John"]);
		});

		test("() before the arrow does not combine with + or -", () => {
			expect(errors(d("A()->>+B: hi"))[0]?.message).toMatch(
				/cannot follow the arrow/,
			);
		});
	});

	describe("activation shorthand", () => {
		test("+ activates the receiver, - deactivates the sender", () => {
			const ast = parse(
				d("Alice->>+John: Hello John, how are you?", "John-->>-Alice: Great!"),
			);
			expect(ast.statements).toEqual([
				{
					kind: "message",
					from: "Alice",
					to: "John",
					label: "Hello John, how are you?",
					arrow: "->>",
				},
				{ kind: "activation", actor: "John", active: true },
				{
					kind: "message",
					from: "John",
					to: "Alice",
					label: "Great!",
					arrow: "-->>",
				},
				{ kind: "activation", actor: "John", active: false },
			]);
		});

		test("with spaces around the arrow", () => {
			const ast = parse(d("Alice ->>+ John: go?", "John -->>- Alice: yes"));
			expect(activations(ast)).toEqual([
				{ kind: "activation", actor: "John", active: true },
				{ kind: "activation", actor: "John", active: false },
			]);
		});

		test("stacked on one participant", () => {
			const ast = parse(
				d("A->>+J: one", "A->>+J: two", "J-->>-A: three", "J-->>-A: four"),
			);
			expect(activations(ast).map((a) => a.active)).toEqual([
				true,
				true,
				false,
				false,
			]);
		});

		test("inside a block the activation stays in the block", () => {
			const ast = parse(
				d("loop again", "  A->>+B: go", "  B-->>-A: done", "end"),
			);
			expect(ast.statements).toHaveLength(1);
			const loop = ast.statements[0];
			expect(loop?.kind === "loop" && kinds(loop.statements)).toEqual([
				"message",
				"activation",
				"message",
				"activation",
			]);
		});

		test("- from a participant that is not active is an error", () => {
			expect(errors(d("A->>B: hi", "B-->>-A: bye"))[0]).toMatchObject({
				message: "B is not active: nothing to deactivate.",
				line: 3,
				col: 8,
			});
		});
	});

	describe("errors", () => {
		test("a message needs a colon", () => {
			expect(errors(d("Alice->>Bob"))[0]).toMatchObject({
				message: 'A message needs ": text" after Bob, found end of line.',
				line: 2,
				col: 14,
			});
		});

		test("an unknown statement is an error, and the parse goes on", () => {
			const result = run(
				d(
					"Client ->> Server: Connect",
					"??? garbage input ???",
					"frobnicate Alice",
					"Server -->> Client: Connected",
				),
			);
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.errors.map((e) => [e.line, e.col, e.severity])).toEqual([
				[3, 3, "error"],
				[4, 3, "error"],
			]);
			expect(result.errors[1]?.message).toBe(
				'Not a sequence statement: "frobnicate Alice". A message is written A->>B: text.',
			);
			expect(result.partialAst && messages(result.partialAst)).toHaveLength(2);
		});

		test("a number followed by a space is not a participant id", () => {
			// Mermaid reads it as a number: `1->>2: hi` is the message.
			expect(messages(parse(d("1->>2: hi")))).toHaveLength(1);
			expect(errors(d("1 ->> 2: hi"))[0]).toMatchObject({
				message:
					'A participant id that is a number cannot be followed by a space: "1 ". Write it against what follows, as in 1->>2: text.',
				line: 2,
				col: 3,
			});
			expect(errors(d("A->>2 : hi"))).toHaveLength(1);
		});

		test("a keyword cannot start a participant id in a message", () => {
			expect(errors(d("Alice->>End: bye"))[0]?.message).toBe(
				'"End" is a keyword and cannot start a participant id here.',
			);
			expect(errors(d("end-user->>API: hi"))[0]?.message).toBe(
				'"end" is a keyword and cannot start a participant id: "end-user->>API: hi".',
			);
			// Longer words that begin with a keyword are ordinary ids.
			expect(
				ids(parse(d("Endpoint->>Optimizer: hi", "Looper->>Notebook: hi"))),
			).toEqual(["Endpoint", "Optimizer", "Looper", "Notebook"]);
		});

		test("a missing target is an error", () => {
			expect(errors(d("Alice->>: hi"))[0]?.message).toMatch(
				/Expected a participant/,
			);
		});
	});
});

// ─── Notes ───────────────────────────────────────────────────────────────────

describe("notes", () => {
	const note = (line: string) =>
		notes(parse(d("participant Alice", "participant John", line)))[0];

	test("right of, left of, and over one participant, in either case", () => {
		for (const word of ["note", "Note", "NOTE"]) {
			expect(note(`${word} right of John: Text in note`)).toEqual({
				kind: "note",
				position: "right of",
				actors: ["John"],
				text: "Text in note",
			});
			expect(note(`${word} left of Alice: Text in note`)?.position).toBe(
				"left of",
			);
			expect(note(`${word} over Alice: Text in note`)).toMatchObject({
				position: "over",
				actors: ["Alice"],
			});
		}
	});

	test("over two participants, with or without a space after the comma", () => {
		expect(note("Note over Alice,John: A typical interaction")?.actors).toEqual(
			["Alice", "John"],
		);
		expect(
			note("note over Alice, John: A typical interaction")?.actors,
		).toEqual(["Alice", "John"]);
	});

	test("a note declares the participants it names", () => {
		expect(ids(parse(d("note over New Service, Other: hi")))).toEqual([
			"New Service",
			"Other",
		]);
	});

	test("text keeps its punctuation, breaks lines, and decodes entities", () => {
		expect(note("note over Alice: (draft)")?.text).toBe("(draft)");
		expect(note("note over Alice: one<br/>two #9829;")?.text).toBe(
			"one\ntwo ♥",
		);
	});

	test("wrap: and nowrap:", () => {
		expect(note("note right of John:nowrap: note text")).toMatchObject({
			text: "note text",
			wrap: false,
		});
		expect(note("note right of John: wrap: note text")?.wrap).toBe(true);
	});

	test("inside a block", () => {
		const ast = parse(
			d(
				"loop Every minute",
				"  Alice->>John: ping",
				"  Note over John: thinking",
				"end",
			),
		);
		const loop = ast.statements[0];
		expect(loop?.kind === "loop" && kinds(loop.statements)).toEqual([
			"message",
			"note",
		]);
	});

	test("the placement is written with one space", () => {
		expect(errors(d("note left  of Alice: hi"))).toHaveLength(1);
	});

	test("errors: no placement, too many participants, no colon", () => {
		expect(errors(d("note Alice: hi"))[0]?.message).toMatch(
			/left of, right of, or over/,
		);
		expect(errors(d("note left of A, B: hi"))[0]?.message).toBe(
			"note left of takes one participant.",
		);
		expect(errors(d("note over A, B, C: hi"))[0]?.message).toBe(
			"note over takes one or two participants.",
		);
		expect(errors(d("note over A"))[0]?.message).toMatch(
			/A note needs ": text"/,
		);
	});
});

// ─── Activations and autonumber ───────────────────────────────────────────────

describe("activations", () => {
	test("explicit activate / deactivate", () => {
		const ast = parse(
			d(
				"Client ->> Worker: Submit",
				"activate Worker",
				"Worker -->> Client: Accepted",
				"deactivate Worker",
			),
		);
		expect(activations(ast)).toEqual([
			{ kind: "activation", actor: "Worker", active: true },
			{ kind: "activation", actor: "Worker", active: false },
		]);
	});

	test("deactivating a participant that is not active is an error", () => {
		expect(errors(d("Alice->>Bob: hi", "deactivate Bob"))[0]).toMatchObject({
			message: "Bob is not active: nothing to deactivate.",
			line: 3,
			col: 3,
		});
	});
});

describe("autonumber", () => {
	const autonumbers = (src: string) =>
		flat(parse(src).statements).filter((s) => s.kind === "autonumber");

	test("plain", () => {
		expect(autonumbers(d("autonumber", "A->>B: hi"))).toEqual([
			{ kind: "autonumber", visible: true },
		]);
	});

	test("a start, with a step of 1 unless one is given", () => {
		expect(autonumbers(d("autonumber 10", "A->>B: hi"))).toEqual([
			{ kind: "autonumber", visible: true, start: 10, step: 1 },
		]);
		expect(autonumbers(d("autonumber 10 5", "A->>B: hi"))).toEqual([
			{ kind: "autonumber", visible: true, start: 10, step: 5 },
		]);
	});

	test("decimals to the hundredths place", () => {
		expect(autonumbers(d("autonumber 10.1 .01", "A->>B: hi"))).toEqual([
			{ kind: "autonumber", visible: true, start: 10.1, step: 0.01 },
		]);
		expect(errors(d("autonumber 10.001 1"))[0]?.message).toMatch(
			/at most two decimals, found "10.001"/,
		);
	});

	test("off, and anywhere in the diagram", () => {
		const ast = parse(
			d(
				"autonumber",
				"A->>B: one",
				"loop x",
				"  autonumber off",
				"  B->>A: two",
				"end",
				"autonumber 7 2",
			),
		);
		expect(flat(ast.statements).filter((s) => s.kind === "autonumber")).toEqual(
			[
				{ kind: "autonumber", visible: true },
				{ kind: "autonumber", visible: false },
				{ kind: "autonumber", visible: true, start: 7, step: 2 },
			],
		);
	});

	test("anything else after it is an error", () => {
		expect(errors(d("autonumber fast"))).toHaveLength(1);
	});
});

// ─── Blocks ───────────────────────────────────────────────────────────────────

describe("blocks", () => {
	test("loop with body", () => {
		const ast = parse(
			d(
				"loop every 30s",
				"  Client->Server: Heartbeat",
				"  Server->Client: Ack",
				"end",
				"Client->Server: after",
			),
		);
		expect(kinds(ast.statements)).toEqual(["loop", "message"]);
		expect(ast.statements[0]).toMatchObject({
			kind: "loop",
			label: "every 30s",
		});
		expect(messages(ast)).toHaveLength(3);
	});

	test("opt", () => {
		const ast = parse(
			d(
				"Alice->>Bob: Hello",
				"opt Extra response",
				"  Bob->>Alice: Thanks",
				"end",
				"Alice->>Bob: after",
			),
		);
		expect(kinds(ast.statements)).toEqual(["message", "opt", "message"]);
		expect(ast.statements[1]).toMatchObject({
			kind: "opt",
			label: "Extra response",
		});
	});

	test("alt with else branches, one of them unlabelled", () => {
		const ast = parse(
			d(
				"alt a",
				"  A->>B: one",
				"else b",
				"  A->>B: two",
				"else",
				"  A->>B: three",
				"end",
				"A->>B: after",
			),
		);
		const alt = ast.statements[0];
		expect(alt?.kind).toBe("alt");
		if (alt?.kind !== "alt") return;
		expect(alt.branches.map((b) => [b.condition, b.statements.length])).toEqual(
			[
				["a", 1],
				["b", 1],
				["", 1],
			],
		);
		expect(kinds(ast.statements)).toEqual(["alt", "message"]);
	});

	test("par with and branches", () => {
		const ast = parse(
			d(
				"par notify email",
				"  N->>Email: Send",
				"and notify sms",
				"  N->>SMS: Send",
				"end",
			),
		);
		expect(ast.statements[0]).toMatchObject({
			kind: "par",
			overlap: false,
			branches: [{ label: "notify email" }, { label: "notify sms" }],
		});
	});

	test("par_over is a par that overlaps", () => {
		const ast = parse(
			d(
				"par_over Parallel overlap",
				"  Alice ->> Bob: Message",
				"  Note left of Alice: Alice note",
				"end",
				"Alice->>Bob: after",
			),
		);
		expect(ast.statements[0]).toMatchObject({
			kind: "par",
			overlap: true,
			branches: [{ label: "Parallel overlap" }],
		});
		expect(kinds(ast.statements)).toEqual(["par", "message"]);
	});

	test("critical with options, and with none", () => {
		const ast = parse(
			d(
				"critical Establish a connection to the DB",
				"  Service-->DB: connect",
				"option Network timeout",
				"  Service-->Service: Log error",
				"option Credentials rejected",
				"  Service-->Service: Log different error",
				"end",
				"critical Alone",
				"  Service-->DB: connect",
				"end",
			),
		);
		expect(ast.statements).toHaveLength(2);
		const [first, second] = ast.statements;
		expect(first).toMatchObject({
			kind: "critical",
			label: "Establish a connection to the DB",
			statements: [{ kind: "message", label: "connect" }],
			options: [
				{ label: "Network timeout", statements: [{ label: "Log error" }] },
				{
					label: "Credentials rejected",
					statements: [{ label: "Log different error" }],
				},
			],
		});
		expect(second).toMatchObject({
			kind: "critical",
			label: "Alone",
			options: [],
		});
	});

	test("break and rect", () => {
		const ast = parse(
			d(
				"break circuit open",
				"  Client->>Fallback: cached",
				"end",
				"rect rgba(0, 0, 255, .1)",
				"  Client->>Cache: Read",
				"end",
			),
		);
		expect(ast.statements[0]).toMatchObject({
			kind: "break",
			label: "circuit open",
		});
		expect(ast.statements[1]).toMatchObject({
			kind: "rect",
			color: "rgba(0, 0, 255, .1)",
		});
	});

	test("blocks nest", () => {
		const ast = parse(
			d(
				"loop x",
				"  opt y",
				"    par a",
				"      A->>B: one",
				"    and b",
				"      critical c",
				"        A->>B: two",
				"      end",
				"    end",
				"  end",
				"end",
				"A->>B: after",
			),
		);
		expect(kinds(ast.statements)).toEqual(["loop", "message"]);
		expect(kinds(flat(ast.statements))).toEqual([
			"loop",
			"opt",
			"par",
			"message",
			"critical",
			"message",
			"message",
		]);
	});

	test("a label may be empty, or start with punctuation", () => {
		const ast = parse(
			d(
				"loop",
				"  A->>B: one",
				"end",
				"loop (retry up to 3)",
				"  A->>B: go",
				"end",
				"alt !ok",
				"  B->>A: fail",
				"end",
			),
		);
		expect(ast.statements[0]).toMatchObject({ kind: "loop", label: "" });
		expect(ast.statements[1]).toMatchObject({ label: "(retry up to 3)" });
		expect(ast.statements[2]).toMatchObject({
			branches: [{ condition: "!ok" }],
		});
	});

	test("the word end inside text does not close a block", () => {
		const ast = parse(
			d(
				"loop until the end",
				"  Bob->>Alice: this is the end",
				"  Bob->>Alice: [end]",
				"end",
			),
		);
		expect(ast.statements[0]).toMatchObject({
			kind: "loop",
			label: "until the end",
		});
		expect(messages(ast).map((m) => m.label)).toEqual([
			"this is the end",
			"[end]",
		]);
	});

	test("statements may share a line with the block words", () => {
		const ast = parse(d("loop x; A->>B: one; end; A->>B: after"));
		expect(kinds(ast.statements)).toEqual(["loop", "message"]);
	});

	describe("errors", () => {
		test("end with no open block", () => {
			const result = run(d("Alice->>Bob: hi", "end", "Alice->>Bob: after"));
			expect(result.ok).toBe(false);
			if (result.ok) return;
			expect(result.errors).toEqual([
				{
					message: "end without an open block.",
					line: 3,
					col: 3,
					severity: "error",
				},
			]);
			expect(result.partialAst && messages(result.partialAst)).toHaveLength(2);
		});

		test("a block with no end", () => {
			expect(errors(d("loop forever", "Alice->>Bob: hi"))).toEqual([
				{ message: "loop has no end.", line: 2, col: 3, severity: "error" },
			]);
		});

		test("a branch word outside its block", () => {
			expect(errors(d("loop x", "else y", "end"))[0]?.message).toBe(
				"else outside alt.",
			);
			expect(errors(d("and y"))[0]?.message).toBe("and outside par.");
			expect(errors(d("alt x", "option y", "end"))[0]?.message).toBe(
				"option outside critical.",
			);
		});
	});
});

// ─── Actor menus ──────────────────────────────────────────────────────────────

describe("actor menus", () => {
	test("link adds one entry at a time", () => {
		const ast = parse(
			d(
				"participant Alice",
				"link Alice: Dashboard @ https://dashboard.contoso.com/alice",
				"link Alice: Wiki @ https://wiki.contoso.com/alice",
				"link John: Wiki @ https://wiki.contoso.com/john",
				"Alice->>John: Hello",
			),
		);
		expect(ast.participants).toEqual([
			{
				actor: "Alice",
				kind: "participant",
				links: {
					Dashboard: "https://dashboard.contoso.com/alice",
					Wiki: "https://wiki.contoso.com/alice",
				},
			},
			{
				actor: "John",
				kind: "participant",
				links: { Wiki: "https://wiki.contoso.com/john" },
			},
		]);
		expect(kinds(ast.statements)).toEqual(["message"]);
	});

	test("links takes a JSON object", () => {
		const ast = parse(
			d(
				'links Alice: {"Dashboard": "https://d.example/alice", "Wiki": "https://w.example/alice"}',
			),
		);
		expect(ast.participants[0]?.links).toEqual({
			Dashboard: "https://d.example/alice",
			Wiki: "https://w.example/alice",
		});
	});

	test("properties and details", () => {
		const ast = parse(
			d(
				'properties a: {"class": "internal-service-actor", "icon": "@clock"}',
				"details a: service-card",
			),
		);
		expect(ast.participants[0]).toEqual({
			actor: "a",
			kind: "participant",
			properties: { class: "internal-service-actor", icon: "@clock" },
			details: "service-card",
		});
	});

	test("what is not a label and URL, or not JSON, is an error", () => {
		expect(errors(d("link Alice: Dashboard"))[0]?.message).toMatch(
			/link needs a label and a URL/,
		);
		expect(errors(d("links Alice: Dashboard"))[0]?.message).toMatch(
			/links needs a JSON object/,
		);
		expect(errors(d('properties a: ["x"]'))[0]?.message).toMatch(
			/properties needs a JSON object/,
		);
	});
});

// ─── Title, accessibility, directives ─────────────────────────────────────────

describe("metadata", () => {
	test("title, with or without a colon", () => {
		expect(parse(d("title Ticket Purchase Flow", "A->>B: x")).title).toBe(
			"Ticket Purchase Flow",
		);
		expect(parse(d("title: Diagram Title", "A->>B: x")).title).toBe(
			"Diagram Title",
		);
	});

	test("accTitle and accDescr", () => {
		const ast = parse(
			d(
				"accTitle: This is the title",
				"accDescr: Accessibility Description",
				"Alice->Bob: Hello",
			),
		);
		expect(ast.accTitle).toBe("This is the title");
		expect(ast.accDescr).toBe("Accessibility Description");
		expect(messages(ast)).toHaveLength(1);
	});

	test("accDescr { … } over several lines", () => {
		const ast = parse(
			d(
				"accDescr {",
				"  Accessibility",
				"  Description",
				"}",
				"Alice->Bob: Hello",
			),
		);
		expect(ast.accDescr).toBe("Accessibility\nDescription");
		expect(messages(ast)).toHaveLength(1);
		expect(errors(d("accDescr {", "never closed"))[0]?.message).toBe(
			"accDescr { has no closing }.",
		);
	});

	test("a front matter title names the diagram", () => {
		const ast = parse(
			"---\ntitle: My Sequence\nconfig:\n  theme: default\n---\nsequenceDiagram\n  Alice->>Bob: Hello",
		);
		expect(ast.title).toBe("My Sequence");
		expect(messages(ast)).toHaveLength(1);
	});

	test("comment lines and blank lines are skipped", () => {
		const ast = parse(
			"%% Payment flow\n\n    sequenceDiagram\n\n    %% A->>B: not a message\n    Client->>Payments: Charge card\n",
		);
		expect(messages(ast).map((m) => m.label)).toEqual(["Charge card"]);
	});

	test("an init directive can turn off the mirrored participants", () => {
		const ast = parse(
			"%%{init: {'sequence': {'mirrorActors': false}}}%%\nsequenceDiagram\nAlice->Bob: Hello",
		);
		expect(ast.mirrorActors).toBe(false);
		expect(messages(ast)).toHaveLength(1);
		expect(parse(d("A->B: x")).mirrorActors).toBe(true);
	});

	test("%%{wrap}%% turns wrapping on for the diagram", () => {
		expect(parse("sequenceDiagram\n%%{wrap}%%\nAlice->Bob: Hello").wrap).toBe(
			true,
		);
		expect(
			parse("%%{init: {'theme': 'dark'}}%%\nsequenceDiagram\nAlice->Bob: Hello")
				.wrap,
		).toBe(false);
	});

	test("the header is sequenceDiagram, and nothing else", () => {
		for (const source of [
			"A->>B: hi",
			"sequence\n  A->>B: hi",
			"SEQUENCEDIAGRAM\n  A->>B: hi",
		]) {
			expect(errors(source)[0]).toMatchObject({
				message: "A sequence diagram starts with sequenceDiagram.",
				line: 1,
				col: 1,
			});
		}
	});

	test("every diagram has its boxes, wrap, and mirrorActors", () => {
		expect(parse(d("A->>B: hi"))).toEqual({
			type: "sequenceDiagram",
			participants: [
				{ actor: "A", kind: "participant" },
				{ actor: "B", kind: "participant" },
			],
			boxes: [],
			statements: [
				{ kind: "message", from: "A", to: "B", label: "hi", arrow: "->>" },
			],
			wrap: false,
			mirrorActors: true,
		});
	});

	test("a second header is an error", () => {
		expect(errors(d("sequenceDiagram"))[0]?.message).toMatch(/appears once/);
	});
});

// ─── Termination ──────────────────────────────────────────────────────────────

describe("the parser always returns", () => {
	// Each of these once made parse() loop forever.
	const SOURCES: [string, string][] = [
		["opt", d("opt x", "  A->>B: hi", "end")],
		[
			"critical",
			d("critical x", "  A->>B: hi", "option y", "  A->>B: ho", "end"),
		],
		["box", d("box Purple Team", "participant A", "end", "A->>B: hi")],
		["par_over", d("par_over x", "  A->>B: hi", "end")],
		["a stray end", d("A->>B: hi", "end")],
		["only end", "sequenceDiagram\nend"],
		["end end end", d("end end end", "end")],
		["unclosed blocks", d("loop a", "alt b", "par c", "critical d", "box e")],
		["branch words alone", d("else", "and", "option", "end")],
		["punctuation", d("((((", "))))", ":::", "->>", "+-+-", "@{", "}")],
	];
	for (const [name, source] of SOURCES) {
		test(name, () => {
			const result = run(source);
			expect(result.ok ? result.ast : result.partialAst).toBeDefined();
		});
	}
});

// ─── Round-trip: parse → toPlaintext → parse ─────────────────────────────────

describe("round-trip: parse → toPlaintext → parse", () => {
	const CASES: [string, string][] = [
		[
			"request and response",
			d(
				"participant Client",
				"participant API",
				"Client ->> API: GET /shows",
				"API -->> Client: 200 shows[]",
			),
		],
		[
			"every arrow, central connections, and activations",
			d(
				"A->B: a",
				"A-->B: b",
				"A->>+B: c",
				"B-->>-A: d",
				"A<<->>B: e",
				"A<<-->>B: f",
				"A-xB: g",
				"A--xB: h",
				"A-)B: i",
				"A--)B: j",
				"A-|\\B: k",
				"A--|/B: l",
				"A/|-B: m",
				"A\\|--B: n",
				"A-\\\\B: o",
				"A--//B: p",
				"A//-B: q",
				"A\\\\--B: r",
				"A()->>B: s",
				"A->>()B: t",
				"A()-->>()B: u",
				"A->>A: self",
			),
		],
		[
			"participant types, aliases, and odd ids",
			d(
				"participant Alice Cooper",
				"actor B as Bob<br/>Builder",
				'participant Q@{ "type": "queue", "alias": "Jobs #35;1" }',
				'actor DB@{ "type": "database" } as User Database',
				"participant kebab-case",
				"participant 1 as One",
				"Alice Cooper->>kebab-case: hi",
				"kebab-case-->>Zoë: 你好",
				"1->>2: numbers",
				"1()-->>()2: numbers on dots",
				"note over 1,2: numbers",
			),
		],
		[
			"boxes in every form",
			d(
				"box Purple Alice & John",
				"participant A",
				"actor J as John",
				"end",
				"box Another Group",
				"participant B",
				"end",
				"box rgba(33,66,99,0.5)",
				"participant C",
				"end",
				"box transparent Aqua",
				"participant D",
				"end",
				"box",
				"participant E",
				"end",
				"participant F",
				"A->>F: hi",
			),
		],
		[
			"a box around participants that do not stand together",
			d(
				"participant A",
				"participant B",
				"participant C",
				"box Ends",
				"participant A",
				"participant C",
				"end",
				"A->>C: hi",
			),
		],
		[
			"create and destroy, with participants that first appear later",
			d(
				"Alice->>Bob: Hello",
				"create participant Carl",
				"Alice->>Carl: Hi Carl!",
				"Dave->>Carl: I am new too",
				"create actor D as Donald",
				"Eve->>D: Hi!",
				"destroy Carl",
				"Alice-xCarl: We are too many",
				"destroy Bob",
				"Bob->>Alice: I agree",
			),
		],
		[
			"every block",
			d(
				"loop Heartbeat interval",
				"  Client ->> Server: Ping",
				"  opt maybe",
				"    Server -->> Client: Pong",
				"  end",
				"end",
				"alt authenticated",
				"  Client ->> API: Proceed",
				"else unauthenticated",
				"  Client ->> Auth: Redirect to login",
				"else",
				"  Client ->> Client: give up",
				"end",
				"par a",
				"  Client ->> API: one",
				"and b",
				"  Client ->> Auth: two",
				"end",
				"par_over c",
				"  Client ->> API: three",
				"end",
				"critical d",
				"  Client ->> API: four",
				"option e",
				"  Client ->> API: five",
				"end",
				"break f",
				"  Client ->> API: six",
				"end",
				"rect rgb(0, 255, 0)",
				"  Client ->> API: seven",
				"end",
				"loop",
				"  Client ->> API: eight",
				"end",
			),
		],
		[
			"notes, wrapping, entities, and line breaks",
			d(
				"%%{wrap}%%",
				"A->>B: one<br/>two",
				"A->>B: nowrap: semi#59;colon and hash #35;1 and #9829;",
				"A->>B:",
				"Note right of B: wrap: Text in note",
				"note left of A: (draft)",
				"note over A,B: A typical interaction<br/>But now in two lines",
			),
		],
		[
			"autonumber in every form",
			d(
				"autonumber",
				"A->>B: a",
				"autonumber 10 5",
				"A->>B: b",
				"autonumber 10.1 .01",
				"A->>B: c",
				"autonumber off",
				"A->>B: d",
				"autonumber 3",
				"A->>B: e",
			),
		],
		[
			"menus, title, and accessibility text",
			d(
				"title The Title #59; with a semicolon",
				"accTitle: An accessible title; as written # here",
				"accDescr {",
				"  Two lines",
				"  of description",
				"}",
				"link Alice: Dashboard @ https://dashboard.contoso.com/alice",
				'links John: {"Wiki": "https://wiki.contoso.com/john#35;top"}',
				'properties Alice: {"class": "internal", "weight": 3}',
				"details John: john-card",
				"Alice->>John: Hello",
				"create participant Carl",
				"John->>Carl: Hi",
				"link Carl: Repo @ https://example.com/carl",
			),
		],
		[
			"an init directive",
			"%%{init: {'sequence': {'mirrorActors': false}}}%%\nsequenceDiagram\n  Alice->Bob: Hello\n  accDescr: One line",
		],
	];

	for (const [description, source] of CASES) {
		test(description, () => {
			const ast1 = parse(source);
			const plaintext = new SequenceRenderer(ast1).toPlaintext();
			expect(parse(plaintext), plaintext).toEqual(ast1);
			// Writing is stable: the plaintext of the plaintext is the same.
			expect(new SequenceRenderer(parse(plaintext)).toPlaintext()).toBe(
				plaintext,
			);
		});
	}

	test("plaintext is written the canonical way", () => {
		const ast = parse(
			d(
				"title Sign in",
				"box Purple Front",
				'actor U@{ "type": "boundary" } as User',
				"end",
				"U->>+API: POST /login",
				"API-->>-U: 200",
				"create participant Log",
				"API-)Log: wrote",
				"Note over U,API: done",
			),
		);
		expect(new SequenceRenderer(ast).toPlaintext()).toBe(
			[
				"sequenceDiagram",
				"  title Sign in",
				"  box Purple Front",
				'    participant U@{ "type": "boundary" } as User',
				"  end",
				"  participant API",
				"  U ->> API: POST /login",
				"  activate API",
				"  API -->> U: 200",
				"  deactivate API",
				"  create participant Log",
				"  API -) Log: wrote",
				"  note over U,API: done",
			].join("\n"),
		);
	});
});

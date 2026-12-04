/**
 * Highlighting comes from the same reading as the AST: what the parser took
 * each stretch of a statement for.
 */

import { highlightSpans } from "../../highlight.ts";
import { SequenceDiagram } from "./SequenceDiagram.ts";

const diagram = new SequenceDiagram();

/** Each line of `source` under the header, as its `kind:text` spans. */
function lines(...source: string[]): string[][] {
	const text = ["sequence", ...source.map((l) => `  ${l}`)].join("\n");
	const all = highlightSpans(text, diagram.highlight(text));
	return source.map((_, i) =>
		all
			.filter((s) => s.line === i + 2)
			.map((s) => `${s.kind}:${text.slice(s.from, s.to)}`),
	);
}

/** The spans of one statement. */
const spans = (statement: string) => lines(statement)[0];

describe("sequence highlighting", () => {
	test("the header is a keyword", () => {
		const text = "sequence\n  A->>B: hi";
		expect(highlightSpans(text, diagram.highlight(text))[0]).toMatchObject({
			line: 1,
			col: 1,
			endCol: 9,
			kind: "keyword",
		});
	});

	test("Mermaid's header is a keyword too", () => {
		const text = "sequenceDiagram\n  A->>B: hi";
		expect(highlightSpans(text, diagram.highlight(text))[0]).toMatchObject({
			line: 1,
			col: 1,
			endCol: 16,
			kind: "keyword",
		});
	});

	test("participant declarations: keyword, id, as, label", () => {
		expect(spans("participant A as Alice Johnson")).toEqual([
			"keyword:participant",
			"type:A",
			"keyword:as",
			"label:Alice Johnson",
		]);
		expect(spans("actor Alice Cooper")).toEqual([
			"keyword:actor",
			"type:Alice Cooper",
		]);
	});

	test("@{ … }: quoted keys and values are strings, bare ones a property and its value", () => {
		expect(spans('actor B@{ "type": "database" } as Bob')).toEqual([
			"keyword:actor",
			"type:B",
			'string:"type"',
			'string:"database"',
			"keyword:as",
			"label:Bob",
		]);
		expect(spans("participant Q @{ type: queue, alias: 'Jobs' }")).toEqual([
			"keyword:participant",
			"type:Q",
			"property:type",
			"data:queue",
			"property:alias",
			"string:'Jobs'",
		]);
	});

	test("create and destroy", () => {
		expect(
			lines(
				"create participant C as Carl",
				"A->>C: hi",
				"destroy C",
				"A-xC: bye",
			),
		).toEqual([
			[
				"keyword:create",
				"keyword:participant",
				"type:C",
				"keyword:as",
				"label:Carl",
			],
			["type:A", "operator:->>", "type:C", "label:hi"],
			["keyword:destroy", "type:C"],
			["type:A", "operator:-x", "type:C", "label:bye"],
		]);
	});

	test("boxes: the colour is a value, the rest a label", () => {
		expect(
			lines(
				"box Purple Alice & John",
				"participant A",
				"end",
				"box Team",
				"end",
			),
		).toEqual([
			["keyword:box", "data:Purple", "label:Alice & John"],
			["keyword:participant", "type:A"],
			["keyword:end"],
			["keyword:box", "label:Team"],
			["keyword:end"],
		]);
	});

	test("keywords are keywords in any case", () => {
		expect(
			lines(
				"Participant A",
				"Note right of John: Text in note",
				"Activate Alice Cooper",
				"Loop again",
				"End",
			),
		).toEqual([
			["keyword:Participant", "type:A"],
			["keyword:Note", "keyword:right of", "type:John", "label:Text in note"],
			["keyword:Activate", "type:Alice Cooper"],
			["keyword:Loop", "label:again"],
			["keyword:End"],
		]);
	});

	test("notes: placement, participants, text, and a wrap setting", () => {
		expect(spans("note over A, DB: Audit trail written")).toEqual([
			"keyword:note",
			"keyword:over",
			"type:A",
			"type:DB",
			"label:Audit trail written",
		]);
		expect(spans("note left of A:nowrap: stays on one line")).toEqual([
			"keyword:note",
			"keyword:left of",
			"type:A",
			"keyword:nowrap:",
			"label:stays on one line",
		]);
	});

	test("every block word takes the rest of its line as a label", () => {
		expect(
			lines(
				"loop Some label, with punctuation!",
				"opt maybe",
				"alt first",
				"else second",
				"par one",
				"and two",
				"critical must",
				"option unless",
				"break stop",
				"end",
				"end",
				"end",
				"end",
				"end",
				"end",
				"par_over together",
				"end",
			),
		).toEqual([
			["keyword:loop", "label:Some label, with punctuation!"],
			["keyword:opt", "label:maybe"],
			["keyword:alt", "label:first"],
			["keyword:else", "label:second"],
			["keyword:par", "label:one"],
			["keyword:and", "label:two"],
			["keyword:critical", "label:must"],
			["keyword:option", "label:unless"],
			["keyword:break", "label:stop"],
			["keyword:end"],
			["keyword:end"],
			["keyword:end"],
			["keyword:end"],
			["keyword:end"],
			["keyword:end"],
			["keyword:par_over", "label:together"],
			["keyword:end"],
		]);
		expect(lines("rect rgb(191, 223, 255)", "end")[0]).toEqual([
			"keyword:rect",
			"data:rgb(191, 223, 255)",
		]);
	});

	test("autonumber with its numbers, or off", () => {
		expect(spans("autonumber 10 5")).toEqual([
			"keyword:autonumber",
			"data:10",
			"data:5",
		]);
		expect(spans("autonumber off")).toEqual([
			"keyword:autonumber",
			"keyword:off",
		]);
	});

	test("every arrow is an operator, with what stands against it", () => {
		for (const arrow of [
			"->",
			"-->>",
			"<<->>",
			"<<-->>",
			"-x",
			"--)",
			"-|\\",
			"--|/",
			"/|-",
			"\\|--",
			"-\\\\",
			"--//",
			"//-",
			"\\\\--",
		]) {
			expect(spans(`Alice ${arrow} Bob: hi`)).toEqual([
				"type:Alice",
				`operator:${arrow}`,
				"type:Bob",
				"label:hi",
			]);
		}
		expect(spans("Alice()->>()Bob: hi")).toEqual([
			"type:Alice",
			"operator:()->>()",
			"type:Bob",
			"label:hi",
		]);
		expect(lines("Alice->>+Bob: hi", "Bob-->>-Alice: yo")).toEqual([
			["type:Alice", "operator:->>+", "type:Bob", "label:hi"],
			["type:Bob", "operator:-->>-", "type:Alice", "label:yo"],
		]);
	});

	test("ids with spaces and dashes are one name", () => {
		expect(spans("Alice Cooper->>Alice-in-Wonderland: hi")).toEqual([
			"type:Alice Cooper",
			"operator:->>",
			"type:Alice-in-Wonderland",
			"label:hi",
		]);
	});

	test("actor menus: keyword, participant, then free text", () => {
		expect(spans("link Alice: Dashboard @ https://example.com/alice")).toEqual([
			"keyword:link",
			"type:Alice",
			"label:Dashboard @ https://example.com/alice",
		]);
		expect(spans("properties Alice: {}")).toEqual([
			"keyword:properties",
			"type:Alice",
			"label:{}",
		]);
		// A participant may be named Link: then it is not the keyword.
		expect(spans("Link->>Alice: hi")).toEqual([
			"type:Link",
			"operator:->>",
			"type:Alice",
			"label:hi",
		]);
	});

	test("title and accessibility text", () => {
		expect(
			lines(
				"title: The Title",
				"accTitle: Short",
				"accDescr {",
				"two",
				"lines",
				"}",
			),
		).toEqual([
			["keyword:title", "label:The Title"],
			["keyword:accTitle", "label:Short"],
			["keyword:accDescr"],
			["label:two"],
			["label:lines"],
			[],
		]);
	});

	test("comments: %% lines, directives, and # to the end of the line", () => {
		expect(
			lines(
				"%% a note",
				"%%{wrap}%%",
				"A->>B: hi # not text",
				"# a whole line",
			),
		).toEqual([
			["comment:%% a note"],
			["directive:%%{wrap}%%"],
			["type:A", "operator:->>", "type:B", "label:hi", "comment:# not text"],
			["comment:# a whole line"],
		]);
	});

	test("an entity code is part of the text, not a comment", () => {
		expect(spans("A->>B: I #9829; you; B->>A: ok")).toEqual([
			"type:A",
			"operator:->>",
			"type:B",
			"label:I #9829; you",
			"type:B",
			"operator:->>",
			"type:A",
			"label:ok",
		]);
	});

	test("a statement the parser cannot read is left as it was found", () => {
		expect(lines("frobnicate Alice", "A->>B: hi")).toEqual([
			[],
			["type:A", "operator:->>", "type:B", "label:hi"],
		]);
	});

	test("half-typed source is highlighted as far as it reads", () => {
		expect(spans("participant A as")).toEqual([
			"keyword:participant",
			"type:A",
			"keyword:as",
		]);
		expect(spans("Alice->>")).toEqual(["type:Alice", "operator:->>"]);
		expect(spans("note over")).toEqual(["keyword:note", "keyword:over"]);
	});
});

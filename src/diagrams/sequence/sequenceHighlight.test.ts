/**
 * The sequence classifier: which words of each statement are keywords,
 * participant ids, arrows, and free text.
 */

import { highlight } from "../../api.ts";

/** The spans of one statement, as `kind:text`. */
function spans(statement: string): string[] {
	const source = `sequenceDiagram\n  ${statement}`;
	return highlight(source)
		.filter((s) => s.line === 2)
		.map((s) => `${s.kind}:${source.slice(s.from, s.to)}`);
}

describe("sequence highlighting", () => {
	test("the header is sequenceDiagram, in that case only", () => {
		const first = (source: string) =>
			highlight(source)
				.filter((s) => s.line === 1)
				.map((s) => s.kind);
		expect(first("sequenceDiagram\n  A->>B: hi")).toEqual(["keyword"]);
		expect(first("sequence\n  A->>B: hi")).not.toContain("keyword");
	});

	test("participant declarations: keyword, id, as, label", () => {
		expect(spans("participant A as Alice Johnson")).toEqual([
			"keyword:participant",
			"type:A",
			"keyword:as",
			"label:Alice Johnson",
		]);
		expect(spans('actor B@{ "type": "database" } as Bob')).toEqual([
			"keyword:actor",
			"type:B",
			'string:"type"',
			'string:"database"',
			"keyword:as",
			"label:Bob",
		]);
	});

	test("create and destroy", () => {
		expect(spans("create participant C as Carl")).toEqual([
			"keyword:create",
			"keyword:participant",
			"type:C",
			"keyword:as",
			"label:Carl",
		]);
		expect(spans("destroy Carl")).toEqual(["keyword:destroy", "type:Carl"]);
	});

	test("keywords are keywords in any case", () => {
		expect(spans("Note right of John: Text in note")).toEqual([
			"keyword:Note",
			"keyword:right",
			"keyword:of",
			"type:John",
			"label:Text in note",
		]);
		expect(spans("Participant A")).toEqual(["keyword:Participant", "type:A"]);
		expect(spans("End")).toEqual(["keyword:End"]);
		expect(spans("Activate Alice Cooper")).toEqual([
			"keyword:Activate",
			"type:Alice Cooper",
		]);
	});

	test("every block word takes the rest of its line as a label", () => {
		for (const word of [
			"loop",
			"alt",
			"else",
			"opt",
			"par",
			"par_over",
			"and",
			"critical",
			"option",
			"break",
			"box",
		]) {
			expect(spans(`${word} Some label, with punctuation!`)).toEqual([
				`keyword:${word}`,
				"label:Some label, with punctuation!",
			]);
		}
		expect(spans("rect rgb(191, 223, 255)")).toEqual([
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

	test("every arrow is an operator, with the () of a central connection", () => {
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
	});

	test("actor menus: keyword, participant, then free text", () => {
		expect(spans("link Alice: Dashboard @ https://example.com/alice")).toEqual([
			"keyword:link",
			"type:Alice",
			"label:Dashboard @ https://example.com/alice",
		]);
		expect(spans("properties Alice: x")).toEqual([
			"keyword:properties",
			"type:Alice",
			"label:x",
		]);
		// A participant may be named Link: then it is not the keyword.
		expect(spans("Link->>Alice: hi")).toEqual([
			"type:Link",
			"operator:->>",
			"type:Alice",
			"label:hi",
		]);
	});
});

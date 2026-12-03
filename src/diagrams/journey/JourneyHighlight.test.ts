/**
 * Highlighting comes from the same reading as the AST: what the parser took
 * each stretch of a statement for.
 */

import { highlightSpans } from "../../highlight.ts";
import { JourneyDiagram } from "./JourneyDiagram.ts";

const diagram = new JourneyDiagram();

/** Each line of `source` under the header, as its `kind:text` spans. */
function lines(...source: string[]): string[][] {
	const text = ["journey", ...source.map((l) => `  ${l}`)].join("\n");
	const all = highlightSpans(text, diagram.highlight(text));
	return source.map((_, i) =>
		all
			.filter((s) => s.line === i + 2)
			.map((s) => `${s.kind}:${text.slice(s.from, s.to)}`),
	);
}

/** The spans of one statement. */
const spans = (statement: string) => lines(statement)[0];

describe("journey highlighting", () => {
	test("the header is a keyword", () => {
		const text = "journey\n  Make tea: 5: Me";
		expect(highlightSpans(text, diagram.highlight(text))[0]).toMatchObject({
			line: 1,
			col: 1,
			endCol: 8,
			kind: "keyword",
		});
	});

	test("title and section: keyword, then text", () => {
		expect(spans("title My working day")).toEqual([
			"keyword:title",
			"label:My working day",
		]);
		expect(spans("section Go to work")).toEqual([
			"keyword:section",
			"label:Go to work",
		]);
	});

	test("a task: name, score, and each actor, with what divides them", () => {
		expect(spans("Do work: 1: Me, Cat")).toEqual([
			"label:Do work",
			"operator::",
			"data:1",
			"operator::",
			"type:Me",
			"operator:,",
			"type:Cat",
		]);
		expect(spans("Rest: 4.5")).toEqual([
			"label:Rest",
			"operator::",
			"data:4.5",
		]);
	});

	test("accessibility: keyword, then text, a line at a time in a block", () => {
		expect(spans("accTitle: A day")).toEqual([
			"keyword:accTitle",
			"label:A day",
		]);
		expect(lines("accDescr {", "  From tea", "  to sofa", "}")).toEqual([
			["keyword:accDescr"],
			["label:From tea"],
			["label:to sofa"],
			[],
		]);
	});

	test("comments of both kinds, and directives", () => {
		expect(lines("%% a note", "Rest: 5 # earned", "# alone")).toEqual([
			["comment:%% a note"],
			["label:Rest", "operator::", "data:5", "comment:# earned"],
			["comment:# alone"],
		]);
		const text = "%%{init: {}}%%\njourney";
		expect(
			highlightSpans(text, diagram.highlight(text)).map((s) => s.kind),
		).toEqual(["directive", "keyword"]);
	});

	test("an entity code is part of the text it is in, not a comment", () => {
		expect(spans("#quot;Tea#quot;: 5: A#44;B")).toEqual([
			"label:#quot;Tea#quot;",
			"operator::",
			"data:5",
			"operator::",
			"type:A#44;B",
		]);
	});

	test("a line that cannot be read keeps what was read of it", () => {
		expect(spans("Do work: lots: Me")).toEqual([
			"label:Do work",
			"operator::",
			"data:lots",
		]);
		expect(spans("Do work")).toEqual(["label:Do work"]);
		expect(spans("Do work: 1: Me: Cat")).toEqual([
			"label:Do work",
			"operator::",
			"data:1",
			"operator::",
			"type:Me",
		]);
	});

	test("half-typed source does not throw", () => {
		for (const text of [
			"",
			"jour",
			"journey\n  title",
			"journey\n  A:",
			"journey\n  accDescr {",
		]) {
			expect(() => diagram.highlight(text)).not.toThrow();
		}
	});
});

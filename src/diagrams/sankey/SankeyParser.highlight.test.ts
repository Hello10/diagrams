/**
 * Highlighting comes from the same reading as the AST: what the parser took
 * each field of a row for.
 */

import { highlightSpans } from "../../highlight.ts";
import { SankeyParser } from "./SankeyParser.ts";

const highlight = (source: string) => new SankeyParser(source).highlight();

/** Each line of `source`, as its `kind:text` spans. */
function lines(...source: string[]): string[][] {
	const text = source.join("\n");
	const all = highlightSpans(text, highlight(text));
	return source.map((_, i) =>
		all
			.filter((s) => s.line === i + 1)
			.map((s) => `${s.kind}:${text.slice(s.from, s.to)}`),
	);
}

describe("sankey highlighting", () => {
	test("the header is a keyword", () => {
		expect(lines("sankey", "a,b,1")[0]).toEqual(["keyword:sankey"]);
		expect(lines("  sankey-beta", "a,b,1")[0]).toEqual(["keyword:sankey-beta"]);
	});

	test("a row: two names and a value, the commas plain", () => {
		expect(
			lines("sankey", "Pumped heat, District heating ,193.026")[1],
		).toEqual(["type:Pumped heat", "type:District heating", "data:193.026"]);
	});

	test("a quoted field is a string, quotes and all", () => {
		expect(
			lines("sankey", 'Pumped heat,"Heating and cooling, ""homes""","7"')[1],
		).toEqual([
			"type:Pumped heat",
			'string:"Heating and cooling, ""homes"""',
			'string:"7"',
		]);
	});

	test("a quoted field over two lines is a string on each", () => {
		expect(lines("sankey", '"two', 'lines",b,1').slice(1)).toEqual([
			['string:"two'],
			['string:lines"', "type:b", "data:1"],
		]);
	});

	test("comments, and blank lines with nothing to mark", () => {
		expect(lines("sankey", "", "%% source,target,value", "a,b,1")).toEqual([
			["keyword:sankey"],
			[],
			["comment:%% source,target,value"],
			["type:a", "type:b", "data:1"],
		]);
	});

	test("a half-typed row keeps what was read of it", () => {
		expect(lines("sankey", "a,b,1", "Coal,Sol")[2]).toEqual([
			"type:Coal",
			"type:Sol",
		]);
		expect(lines("sankey", 'Coal,"Solid, bla')[1]).toEqual([
			"type:Coal",
			'string:"Solid, bla',
		]);
	});

	test("highlighting never throws, whatever the source", () => {
		for (const source of [
			"",
			"sankey",
			"sankey\n,",
			'sankey\n"',
			"sankey\né",
		]) {
			expect(() => highlight(source)).not.toThrow();
		}
	});
});

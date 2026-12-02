/**
 * Highlighting comes from the same reading as the AST: what the parser took
 * each stretch of a statement for.
 */

import { highlightSpans } from "../../highlight.ts";
import { XyChartParser } from "./XyChartParser.ts";

/** Each line of `source`, as its `kind:text` spans. */
function lines(...source: string[]): string[][] {
	const text = source.join("\n");
	const all = highlightSpans(text, new XyChartParser(text).highlight());
	return source.map((_, i) =>
		all
			.filter((s) => s.line === i + 1)
			.map((s) => `${s.kind}:${text.slice(s.from, s.to)}`),
	);
}

/** The spans of one statement under the header. */
const spans = (statement: string) => lines("xychart", `  ${statement}`)[1];

describe("xychart highlighting", () => {
	test("the header and its orientation are keywords", () => {
		expect(lines("xychart-beta horizontal")[0]).toEqual([
			"keyword:xychart-beta",
			"keyword:horizontal",
		]);
	});

	test("title: keyword, then a string or a bare word", () => {
		expect(spans('title "Sales Revenue"')).toEqual([
			"keyword:title",
			'string:"Sales Revenue"',
		]);
		expect(spans("title Revenue")).toEqual(["keyword:title", "label:Revenue"]);
	});

	test("x-axis: keyword, title, and each category", () => {
		expect(spans('x-axis "Month" [jan, "feb 26", mar]')).toEqual([
			"keyword:x-axis",
			'string:"Month"',
			"label:jan",
			'string:"feb 26"',
			"label:mar",
		]);
	});

	test("a range: numbers are data and the arrow an operator", () => {
		expect(spans("y-axis Revenue 4000 --> 11000")).toEqual([
			"keyword:y-axis",
			"label:Revenue",
			"data:4000",
			"operator:-->",
			"data:11000",
		]);
	});

	test("line and bar: keyword, title, values, and the labels of points", () => {
		expect(spans('line "Plan" [25 "Launch", -4.5, +.5]')).toEqual([
			"keyword:line",
			'string:"Plan"',
			"data:25",
			'string:"Launch"',
			"data:-4.5",
			"data:+.5",
		]);
		expect(spans("BAR totals [1, 2]")).toEqual([
			"keyword:BAR",
			"label:totals",
			"data:1",
			"data:2",
		]);
	});

	test("comments, on a line of their own and after a statement", () => {
		expect(lines("xychart", "%% note", "line [1] %% trailing")).toEqual([
			["keyword:xychart"],
			["comment:%% note"],
			["keyword:line", "data:1", "comment:%% trailing"],
		]);
	});

	test("accTitle and accDescr: keyword and text", () => {
		expect(spans("accTitle: Revenue by month")).toEqual([
			"keyword:accTitle",
			"label:Revenue by month",
		]);
	});

	test("a line that cannot be read keeps what was read of it", () => {
		expect(spans('line "Plan" [1, two]')).toEqual([
			"keyword:line",
			'string:"Plan"',
			"data:1",
		]);
		expect(spans("pie [1]")).toEqual([]);
	});

	test("a string that spans lines is a string on each", () => {
		expect(lines("xychart", 'title "Sales', '  revenue"', "line [1]")).toEqual([
			["keyword:xychart"],
			["keyword:title", 'string:"Sales'],
			['string:  revenue"'],
			["keyword:line", "data:1"],
		]);
	});
});

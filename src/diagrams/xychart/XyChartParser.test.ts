import type { ParseError } from "../../types.ts";
import { XyChartParser } from "./XyChartParser.ts";
import type { XyChartAST } from "./xyChartTypes.ts";

/** The AST of a source that parses, with its warnings. */
function read(source: string): { ast: XyChartAST; warnings: ParseError[] } {
	const result = new XyChartParser(source).parse();
	if (!result.ok) {
		throw new Error(result.errors.map((e) => e.message).join("; "));
	}
	return { ast: result.ast, warnings: result.warnings ?? [] };
}

const ast = (source: string) => read(source).ast;

/** The errors of a source that does not parse, as `line:col message`. */
function errors(source: string): string[] {
	const result = new XyChartParser(source).parse();
	if (result.ok) throw new Error("Expected the parse to fail.");
	return result.errors
		.filter((e) => e.severity === "error")
		.map((e) => `${e.line}:${e.col} ${e.message}`);
}

/** The statements under a header and one line, which a chart needs. */
const chart = (...statements: string[]) =>
	["xychart", ...statements, "line [1, 2]"].join("\n");

describe("the header", () => {
	test("xychart and xychart-beta both open a chart, vertical unless it says", () => {
		expect(ast("xychart\nline [1]").orientation).toBe("vertical");
		expect(ast("xychart-beta\nline [1]").orientation).toBe("vertical");
		expect(ast("xychart vertical\nline [1]").orientation).toBe("vertical");
		expect(ast("xychart        horizontal        \nline [1]").orientation).toBe(
			"horizontal",
		);
		expect(ast("xychart-beta HORIZONTAL\nline [1]").orientation).toBe(
			"horizontal",
		);
	});

	test("the AST has the type, both axes, and the series", () => {
		expect(ast("xychart\nline [1]")).toEqual({
			type: "xychart",
			orientation: "vertical",
			xAxis: {},
			yAxis: {},
			series: [{ kind: "line", points: [{ value: 1 }] }],
		});
	});

	test("anything else after it is an error", () => {
		expect(errors("xychart abc\nline [1]")).toEqual([
			'1:9 Expected vertical or horizontal after xychart, found "abc".',
		]);
		expect(errors("xychart-1")).toEqual([
			'1:8 Expected vertical or horizontal after xychart, found "-1".',
		]);
	});

	test("it is read in the case Mermaid's detector reads it in", () => {
		expect(errors("XYCHART\nline [1]")).toEqual([
			"1:1 An XY chart starts with xychart.",
		]);
	});

	test("it appears once", () => {
		expect(errors("xychart\nline [1]\nxychart horizontal")).toEqual([
			"3:1 xychart is the header: it appears once.",
		]);
	});

	test("a chart with no line or bar is an error, as it is when Mermaid draws it", () => {
		expect(errors("xychart")).toEqual([
			"1:1 An XY chart needs a line or a bar to draw.",
		]);
		expect(errors('xychart\n  title "Empty"')).toEqual([
			"1:1 An XY chart needs a line or a bar to draw.",
		]);
	});
});

describe("title", () => {
	test("in quotes, as a bare word, or as a markdown string", () => {
		expect(ast(chart('title "This is a title"')).title).toBe("This is a title");
		expect(ast(chart("title oneLinertitle")).title).toBe("oneLinertitle");
		expect(ast(chart('title "`**Sales** revenue`"')).title).toBe(
			"Sales revenue",
		);
	});

	test("a bare word holds letters, digits, and + = * . # - _ &", () => {
		expect(ast(chart("title v1.2_final-R&D")).title).toBe("v1.2_final-R&D");
	});

	test("bare words are joined, as Mermaid joins them, with a warning", () => {
		const { ast, warnings } = read(chart("title Sales Revenue"));
		expect(ast.title).toBe("SalesRevenue");
		expect(warnings).toEqual([
			{
				message:
					'Mermaid reads this as one word, "SalesRevenue": text with spaces goes in quotes.',
				line: 2,
				col: 7,
				severity: "warning",
			},
		]);
	});

	test("entity codes in a quoted string are their characters", () => {
		expect(ast(chart('title "5 #gt; 3 #quot;always#quot;"')).title).toBe(
			'5 > 3 "always"',
		);
	});

	test("a quoted string may span lines", () => {
		expect(ast(chart('title "Sales\n    revenue"')).title).toBe(
			"Sales revenue",
		);
	});

	test("the last title wins", () => {
		expect(ast(chart('title "One"', 'title "Two"')).title).toBe("Two");
	});

	test("a title needs text", () => {
		expect(errors(chart("title"))).toEqual([
			"2:6 Expected the title, found end of line.",
		]);
		expect(errors(chart('title ""'))).toEqual([
			"2:9 Expected the title, found end of line.",
		]);
		expect(errors(chart('title "unclosed'))).toEqual([
			'2:7 This " has no closing ".',
		]);
	});

	test("a keyword is not a bare word", () => {
		expect(errors(chart("title bar"))).toEqual([
			"2:7 Expected the title, found the keyword bar: as text it goes in quotes.",
		]);
		expect(ast(chart("title Barcelona")).title).toBe("Barcelona");
	});

	test("what a bare word cannot hold is an error where it starts", () => {
		expect(errors(chart("title Sales (2024)"))).toEqual([
			'2:13 Unexpected "(2024)". Text that is more than one word of letters and digits goes in quotes.',
		]);
	});
});

describe("x-axis", () => {
	test("a title alone", () => {
		expect(ast(chart("x-axis xAxisName")).xAxis).toEqual({
			title: "xAxisName",
		});
		expect(
			ast(chart('x-axis    "  xAxisName has space   "    ')).xAxis,
		).toEqual({
			title: "xAxisName has space",
		});
	});

	test("categories, bare or quoted, with or without a title", () => {
		expect(ast(chart('x-axis    [  "cat1"  ,   cat2a  ]   ')).xAxis).toEqual({
			categories: ["cat1", "cat2a"],
		});
		expect(
			ast(chart('x-axis "this is x axis" [category1, "category 2", category3]'))
				.xAxis,
		).toEqual({
			title: "this is x axis",
			categories: ["category1", "category 2", "category3"],
		});
	});

	test("a bare category may be digits and dashes", () => {
		expect(ast(chart("x-axis [2024, 2025-H1, v1.5]")).xAxis.categories).toEqual(
			["2024", "2025-H1", "v1.5"],
		);
	});

	test("a numeric range, with or without a title", () => {
		expect(ast(chart("x-axis xAxisName    45.5   -->   33   ")).xAxis).toEqual({
			title: "xAxisName",
			range: { min: 45.5, max: 33 },
		});
		expect(ast(chart("x-axis   45.5   -->   .34")).xAxis).toEqual({
			range: { min: 45.5, max: 0.34 },
		});
		expect(ast(chart('x-axis "Load" -10 --> +10')).xAxis).toEqual({
			title: "Load",
			range: { min: -10, max: 10 },
		});
	});

	test("a later statement replaces the axis; a title alone keeps what it had", () => {
		expect(ast(chart('x-axis "T" [a, b]', 'x-axis "U"')).xAxis).toEqual({
			title: "U",
			categories: ["a", "b"],
		});
		expect(ast(chart('x-axis "T" [a, b]', "x-axis 1 --> 2")).xAxis).toEqual({
			range: { min: 1, max: 2 },
		});
	});

	test("on an axis line digits are a number, so a bare title ends at one", () => {
		expect(ast(chart("x-axis sales2024 --> 2030")).xAxis).toEqual({
			title: "sales",
			range: { min: 2024, max: 2030 },
		});
		expect(errors(chart("x-axis Q1 [a, b]"))).toEqual([
			'2:11 Expected --> after 1, found "[a,". A title with digits in it goes in quotes.',
		]);
	});

	test("what is wrong with it is an error where it goes wrong", () => {
		expect(errors(chart("x-axis"))).toEqual([
			"2:7 Expected the x-axis title, [categories], or a range (min --> max), found end of line.",
		]);
		expect(errors(chart("x-axis [a, b"))).toEqual([
			"2:13 Expected , or ] after a category, found end of line.",
		]);
		expect(errors(chart("x-axis [a, b,]"))).toEqual([
			'2:14 Expected a category, found "]".',
		]);
		expect(errors(chart("x-axis []"))).toEqual([
			'2:9 Expected a category, found "]".',
		]);
		expect(errors(chart("x-axis [line, bar]"))).toEqual([
			"2:9 Expected a category, found the keyword line: as text it goes in quotes.",
		]);
		expect(errors(chart("x-axis 5"))).toEqual([
			"2:9 Expected --> after 5, found end of line.",
		]);
		expect(errors(chart("x-axis 5 --> abc"))).toEqual([
			'2:14 Expected a number after -->, found "abc".',
		]);
	});

	test("categories stay on the line of their axis", () => {
		expect(errors(chart("x-axis [a,", "b]"))).toHaveLength(2);
	});
});

describe("y-axis", () => {
	test("a title, a range, or both", () => {
		expect(ast(chart("y-axis yAxisName")).yAxis).toEqual({
			title: "yAxisName",
		});
		expect(ast(chart('y-axis "Revenue (in $)" 4000 --> 11000')).yAxis).toEqual({
			title: "Revenue (in $)",
			range: { min: 4000, max: 11000 },
		});
		expect(ast(chart("y-axis    45.5   -->   .33")).yAxis).toEqual({
			range: { min: 45.5, max: 0.33 },
		});
	});

	test("it takes no categories", () => {
		expect(errors(chart("y-axis yAxisName    [ 45.3,   33 ]"))).toEqual([
			"2:21 The y-axis is numeric: it takes a range, min --> max, not categories.",
		]);
	});

	test("a range needs two numbers", () => {
		expect(errors(chart("y-axis yAxisName 45.5 --> abc"))).toEqual([
			'2:27 Expected a number after -->, found "abc".',
		]);
	});
});

describe("line and bar", () => {
	const series = (statement: string) => ast(`xychart\n${statement}`).series;

	test("numbers with a sign, a fraction, or only a fraction", () => {
		expect(series("line [  +23 , -45  , 56.6 , .33, 012]")).toEqual([
			{
				kind: "line",
				points: [
					{ value: 23 },
					{ value: -45 },
					{ value: 56.6 },
					{ value: 0.33 },
					{ value: 12 },
				],
			},
		]);
	});

	test("a title, bare or quoted, names the series", () => {
		expect(series("bar barTitle1 [23, 45]")[0]?.title).toBe("barTitle1");
		expect(series('line "lineTitle with space" [1]')[0]?.title).toBe(
			"lineTitle with space",
		);
	});

	test("series keep their order and their kind", () => {
		expect(
			series("bar [1]\nline [2]\nbar [3]").map((each) => each.kind),
		).toEqual(["bar", "line", "bar"]);
	});

	test("a quoted string after a value is that point's label", () => {
		expect(
			series('line [25 "Launch", 45, 72, 90 "Target Hit"]')[0]?.points,
		).toEqual([
			{ value: 25, label: "Launch" },
			{ value: 45 },
			{ value: 72 },
			{ value: 90, label: "Target Hit" },
		]);
	});

	test("a bar's labels are read, with a warning that they are not drawn", () => {
		const { ast, warnings } = read('xychart\nbar [10 "A", 20]');
		expect(ast.series[0]?.points).toEqual([
			{ value: 10, label: "A" },
			{ value: 20 },
		]);
		expect(warnings).toEqual([
			{
				message: "The labels on a bar's values are not drawn.",
				line: 2,
				col: 1,
				severity: "warning",
			},
		]);
	});

	test("more values than categories is a warning", () => {
		const { warnings } = read("xychart\nx-axis [a, b]\nline [1, 2, 3, 4]");
		expect(warnings.map((w) => `${w.line}:${w.col} ${w.message}`)).toEqual([
			"3:1 This line has 4 values for 2 categories: the last 2 are not drawn.",
		]);
		expect(
			read("xychart\nline [1, 2, 3]\nx-axis [a, b]").warnings,
		).toHaveLength(1);
		expect(read("xychart\nx-axis [a, b]\nline [1]").warnings).toEqual([]);
	});

	test("what is wrong with it is an error where it goes wrong", () => {
		const bad = (statement: string) => errors(`xychart\n${statement}`);
		expect(bad('line "lineTitle with space"   ')).toEqual([
			"2:31 line needs its values in brackets, as in line [1, 2, 3]: found end of line.",
		]);
		expect(bad('bar "t"  [ ] ')).toEqual([
			'2:12 Expected a number, found "]".',
		]);
		expect(bad("line [1, 2,]")).toEqual(['2:12 Expected a number, found "]".']);
		expect(bad("bar [ +23 , -4aa5  , 56.6 ]")).toEqual([
			'2:15 Expected , or ] after a value, found "aa5".',
		]);
		expect(bad("line [1, 2")).toEqual([
			"2:11 Expected , or ] after a value, found end of line.",
		]);
		expect(bad("line [1, 2\n3]")).toHaveLength(2);
		expect(bad('line [1 "`markdown`"]')).toEqual([
			"2:9 A point's label is a plain string.",
		]);
		expect(bad("line [1e3]")).toEqual([
			'2:8 Expected , or ] after a value, found "e3]".',
		]);
	});
});

describe("statements", () => {
	test("keywords are read in any case", () => {
		expect(
			ast("xychart\nTITLE Up\nX-Axis [A]\nY-AXIS 0 --> 5\nLINE [1]\nBar [2]"),
		).toMatchObject({
			title: "Up",
			xAxis: { categories: ["A"] },
			yAxis: { range: { min: 0, max: 5 } },
			series: [{ kind: "line" }, { kind: "bar" }],
		});
	});

	test("a statement ends at the end of its line, at a ;, or where the next begins", () => {
		expect(
			ast('xychart; title "t"; line [1, 2]\nbar [3, 4] line [5, 6]'),
		).toMatchObject({
			title: "t",
			series: [{ kind: "line" }, { kind: "bar" }, { kind: "line" }],
		});
		expect(ast("xychart horizontal title x line [1, 2]")).toMatchObject({
			orientation: "horizontal",
			title: "x",
		});
	});

	test("digits stay a number to the end of an axis line, as in Mermaid's lexer", () => {
		expect(errors("xychart\nx-axis [a]; title v2\nline [1]")).toHaveLength(1);
		expect(ast("xychart\nx-axis [a]\ntitle v2\nline [1]").title).toBe("v2");
	});

	test("comments on their own line and after a statement are skipped", () => {
		expect(
			ast(
				"xychart\n%% a comment\nline [1, 2] %% another\n%%{init: {}}%%\nbar [3]",
			).series,
		).toHaveLength(2);
	});

	test("accTitle and accDescr, in any case", () => {
		expect(
			ast("xychart\naccTitle: Revenue\nACCDESCR: By month\nline [1]"),
		).toMatchObject({ accTitle: "Revenue", accDescr: "By month" });
		expect(
			ast("xychart\naccDescr {\n  Revenue\n  by month\n}\nline [1]").accDescr,
		).toBe("Revenue\nby month");
	});

	test("what is not a statement is an error, and the rest is still read", () => {
		const result = new XyChartParser(
			"xychart\nfoo bar\nline [1]\npie [2]",
		).parse();
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.map((e) => `${e.line}:${e.col} ${e.message}`)).toEqual(
			[
				'2:1 "foo" is not a statement: an XY chart has title, x-axis, y-axis, line, and bar.',
				'4:1 "pie" is not a statement: an XY chart has title, x-axis, y-axis, line, and bar.',
			],
		);
		expect(result.partialAst?.series).toHaveLength(1);
	});

	test("Windows line endings read the same", () => {
		expect(
			ast('xychart\r\ntitle "T"\r\nx-axis [a, b]\r\nline [1, 2]\r\n'),
		).toEqual(ast('xychart\ntitle "T"\nx-axis [a, b]\nline [1, 2]\n'));
	});

	test("nothing throws on half-typed source", () => {
		const whole =
			'xychart horizontal\n  title "T"\n  x-axis "X" [a, "b c"]\n  y-axis "Y" 0 --> 10\n  line "L" [1 "one", 2]\n  accDescr {\n   text\n  }';
		for (let end = 0; end <= whole.length; end++) {
			const parser = new XyChartParser(whole.slice(0, end));
			expect(() => parser.parse()).not.toThrow();
			expect(() => parser.highlight()).not.toThrow();
		}
	});
});

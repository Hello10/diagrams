import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { highlight, parse, render, toPlaintext } from "../../api.ts";
import { clearRegistry, registerDiagram } from "../../registry.ts";
import { assertOk } from "../../testUtils.ts";
import { XyChartDiagram } from "./XyChartDiagram.ts";
import type { XyChartAST } from "./xyChartTypes.ts";

const xyChart = new XyChartDiagram();

beforeAll(() => {
	clearRegistry();
	registerDiagram(xyChart);
});

describe("xychart detect()", () => {
	test("detects xychart and xychart-beta, alone or with what follows", () => {
		expect(xyChart.detect("xychart")).toBe(true);
		expect(xyChart.detect("    xychart-beta")).toBe(true);
		expect(xyChart.detect("xychart horizontal")).toBe(true);
		expect(xyChart.detect("xychart;line [1, 2]")).toBe(true);
	});

	test("reads the header whole, in its own case", () => {
		expect(xyChart.detect("XYCHART")).toBe(false);
		expect(xyChart.detect("xycharts")).toBe(false);
		expect(xyChart.detect("xychart-alpha")).toBe(false);
	});

	test("does not detect other diagram types", () => {
		expect(xyChart.detect("sequenceDiagram")).toBe(false);
		expect(xyChart.detect("quadrantChart")).toBe(false);
	});
});

describe("xychart through the api", () => {
	test("a title statement names the chart; front matter does when there is none", () => {
		const titled =
			'---\ntitle: From front matter\n---\nxychart\n  title "Own"\n  line [1]';
		expect(assertOk<XyChartAST>(parse(titled)).title).toBe("Own");
		const untitled = "---\ntitle: From front matter\n---\nxychart\n  line [1]";
		expect(assertOk<XyChartAST>(parse(untitled)).title).toBe(
			"From front matter",
		);
	});

	test("an error keeps its line under front matter", () => {
		const result = parse(
			"---\nconfig:\n  xyChart:\n    width: 900\n---\nxychart\n  pie [1]",
		);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.errors[0]).toMatchObject({ line: 7, col: 3 });
	});
});

describe("xychart toPlaintext()", () => {
	const WHOLE = `xychart horizontal
  title "Monthly #quot;revenue#quot; #35;1"
  accTitle: Revenue
  accDescr {
    Bars for revenue,
    a line for the plan.
  }
  x-axis "Month (2026)" [Jan, "Feb 26", 2026-03]
  y-axis "Revenue ($K)" -10 --> 100.5
  bar "Subscriptions" [42, -4.5, .5]
  bar [1 "one", 2, 3]
  line "Plan" [40 "Plan set", 44, 48 "Year end"]`;

	test("writes the canonical source", () => {
		const ast = assertOk<XyChartAST>(
			parse(
				'xychart horizontal\ntitle Revenue\nx-axis Month [jan, "feb 26"]\ny-axis 0 --> 10\nline Plan [+1, .5 "low"]\nbar [2, 3]',
			),
		);
		expect(toPlaintext(ast)).toBe(
			[
				"xychart horizontal",
				'  title "Revenue"',
				'  x-axis "Month" ["jan", "feb 26"]',
				"  y-axis 0 --> 10",
				'  line "Plan" [1, 0.5 "low"]',
				"  bar [2, 3]",
			].join("\n"),
		);
	});

	test.each([
		["every statement", WHOLE],
		["the least a chart can be", "xychart\n  line [1]"],
		["a numeric x-axis", 'xychart\n  x-axis "Load" 0 --> 500\n  line [1, 2]'],
		[
			"a title alone on each axis",
			"xychart\n  x-axis X\n  y-axis Y\n  bar [1]",
		],
		[
			"text with quotes, a hash, and a semicolon",
			'xychart\n  title "a #quot;b#quot; #35;1; c"\n  x-axis ["x;y", "#35;2"]\n  line "l#quot;" [1 "p#35;", 2]',
		],
		[
			"very large and very small values",
			"xychart\n  line [0.0000001, 1000000000000000000000]",
		],
	])("%s parses back to the same AST", (_, source) => {
		const ast = assertOk<XyChartAST>(parse(source));
		const text = toPlaintext(ast);
		expect(assertOk<XyChartAST>(parse(text))).toEqual(ast);
		expect(toPlaintext(assertOk<XyChartAST>(parse(text)))).toBe(text);
	});
});

describe("the examples of Mermaid's XY chart documentation", () => {
	const docs = readFileSync(
		resolve(dirname(fileURLToPath(import.meta.url)), "fixtures/xyChart.md"),
		"utf8",
	);
	const examples = [...docs.matchAll(/```mermaid-example\n([\s\S]*?)```/g)].map(
		(m) => m[1] ?? "",
	);

	test("there are 8", () => {
		expect(examples).toHaveLength(8);
	});

	test.each(examples.map((source, i) => [i + 1, source] as const))(
		"example %i parses, draws, highlights, and writes back",
		(_, source) => {
			const result = parse<XyChartAST>(source);
			const ast = assertOk<XyChartAST>(result);
			expect(result.ok && result.warnings).toBeFalsy();

			const svg = render(ast);
			expect(svg).toMatch(/^<svg /);
			expect(svg).not.toMatch(/NaN|undefined|Infinity/);
			for (const series of ast.series) {
				expect(series.points.length).toBeGreaterThan(0);
			}

			const kinds = new Set(highlight(source).map((span) => span.kind));
			expect(kinds).toContain("keyword");
			expect(kinds).toContain("data");

			expect(assertOk<XyChartAST>(parse(toPlaintext(ast)))).toEqual(ast);
		},
	);
});

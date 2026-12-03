/**
 * What the SankeyParser reads: the header, CSV rows with Mermaid's quoting,
 * and the rows it turns away, each with its line and column.
 */

import { SankeyParser } from "./SankeyParser.ts";
import type { SankeyLink } from "./sankeyTypes.ts";

/** Rows under `sankey`, one per line. */
function d(...rows: string[]): string {
	return ["sankey", ...rows].join("\n");
}

function linksOf(src: string): SankeyLink[] {
	const result = new SankeyParser(src).parse();
	if (!result.ok) {
		throw new Error(
			`Parse failed: ${result.errors.map((e) => e.message).join("; ")}`,
		);
	}
	return result.ast.links;
}

/** Every error and warning, as `line:col message`. */
function problemsOf(src: string): string[] {
	const result = new SankeyParser(src).parse();
	const problems = result.ok ? (result.warnings ?? []) : result.errors;
	return problems.map((e) => `${e.line}:${e.col} ${e.message}`);
}

describe("header", () => {
	test("sankey and sankey-beta both open a diagram", () => {
		expect(linksOf("sankey\na,b,1")).toEqual([
			{ source: "a", target: "b", value: 1 },
		]);
		expect(linksOf("sankey-beta\na,b,1")).toEqual([
			{ source: "a", target: "b", value: 1 },
		]);
	});

	test("blank lines, comments, and an indent may come before it", () => {
		expect(linksOf("\n%% energy\n  sankey\na,b,1")).toHaveLength(1);
	});

	test("the AST is a sankey with its links", () => {
		expect(new SankeyParser("sankey\na,b,1").parse()).toEqual({
			ok: true,
			ast: { type: "sankey", links: [{ source: "a", target: "b", value: 1 }] },
		});
	});

	test("the rows start on the next line", () => {
		expect(problemsOf("sankey a,b,1")).toEqual([
			"1:7 The rows start on the line after sankey.",
		]);
		expect(problemsOf("sankey-betas\na,b,1")).toEqual([
			"1:12 The rows start on the line after sankey.",
		]);
	});

	test("the header is spelled as Mermaid's detector takes it", () => {
		expect(problemsOf("Sankey\na,b,1")).toEqual([
			"1:1 A Sankey diagram starts with sankey.",
		]);
	});

	test("a diagram with no rows is an error, as it is to Mermaid", () => {
		expect(problemsOf("sankey")).toEqual([
			"1:7 A Sankey diagram has at least one source,target,value row.",
		]);
		expect(problemsOf("sankey\n\n%% nothing yet\n")).toEqual([
			"1:7 A Sankey diagram has at least one source,target,value row.",
		]);
	});
});

describe("rows", () => {
	test("source,target,value, in the order written", () => {
		expect(linksOf(d("Coal,Solid,75.571", "Solid,Industry,46.477"))).toEqual([
			{ source: "Coal", target: "Solid", value: 75.571 },
			{ source: "Solid", target: "Industry", value: 46.477 },
		]);
	});

	test("fields are trimmed, and a name keeps the spaces inside it", () => {
		expect(
			linksOf(d("  Pumped heat , Heating and cooling - homes ,  7 ")),
		).toEqual([
			{
				source: "Pumped heat",
				target: "Heating and cooling - homes",
				value: 7,
			},
		]);
	});

	test("a name holds any printable ASCII but a comma and a quote", () => {
		expect(
			linksOf(d("Agricultural 'waste',Lighting & appliances / 50%,1")),
		).toEqual([
			{
				source: "Agricultural 'waste'",
				target: "Lighting & appliances / 50%",
				value: 1,
			},
		]);
	});

	test("blank lines, lines of spaces, and comments may sit among the rows", () => {
		expect(
			linksOf(d("", "a,b,1", "", "   ", "%% the rest", "b,c,2", "")),
		).toEqual([
			{ source: "a", target: "b", value: 1 },
			{ source: "b", target: "c", value: 2 },
		]);
	});

	test("Windows line endings read as ordinary ones", () => {
		expect(linksOf('sankey\r\n\r\na,b,1\r\nb,"c, d","2"\r\n')).toEqual([
			{ source: "a", target: "b", value: 1 },
			{ source: "b", target: "c, d", value: 2 },
		]);
	});

	test("the same pair twice is two links", () => {
		expect(linksOf(d("a,b,1", "a,b,2"))).toHaveLength(2);
	});

	test("a name may be empty, as Mermaid allows", () => {
		expect(linksOf(d("a,,1"))).toEqual([{ source: "a", target: "", value: 1 }]);
	});

	test("names that are properties of every object are ordinary names", () => {
		expect(linksOf(d("__proto__,A,0.597", "A,constructor,0.403"))).toEqual([
			{ source: "__proto__", target: "A", value: 0.597 },
			{ source: "A", target: "constructor", value: 0.403 },
		]);
	});
});

describe("quoted fields", () => {
	test("a quoted field holds commas", () => {
		expect(
			linksOf(d('Pumped heat,"Heating and cooling, homes",193.026')),
		).toEqual([
			{
				source: "Pumped heat",
				target: "Heating and cooling, homes",
				value: 193.026,
			},
		]);
	});

	test("a quote inside one is written twice", () => {
		expect(
			linksOf(d('"""Pumped"" heat","Heating and cooling, ""homes""",1'))[0],
		).toEqual({
			source: '"Pumped" heat',
			target: 'Heating and cooling, "homes"',
			value: 1,
		});
		expect(linksOf(d('"""",b,1'))[0]?.source).toBe('"');
	});

	test("any field may be quoted, the value too", () => {
		expect(linksOf(d('"a","b","12.5"'))).toEqual([
			{ source: "a", target: "b", value: 12.5 },
		]);
	});

	test("what is inside the quotes is trimmed like any field", () => {
		expect(linksOf(d('" a ",b,1'))[0]?.source).toBe("a");
	});

	test("a quoted field may run over lines, less the blank ones", () => {
		expect(linksOf(d('"two', "", 'lines",b,1'))[0]?.source).toBe("two\nlines");
	});

	test("space may follow the last field's closing quote", () => {
		expect(linksOf(d('a,b,"1"  ', "b,c,2"))).toHaveLength(2);
	});

	test('"" is not an empty field', () => {
		expect(problemsOf(d('a,"",1'))).toEqual([
			'2:3 Mermaid does not read "" as a field: an empty field is left empty.',
		]);
	});

	test("a quoted field is quoted whole", () => {
		expect(problemsOf(d('a, "b",1'))).toEqual([
			'2:4 A quoted field starts at its " with no space before it.',
		]);
		expect(problemsOf(d('  "a",b,1'))).toEqual([
			'2:3 A quoted field starts at its " with no space before it.',
		]);
		expect(problemsOf(d('a,b"c",1'))).toEqual([
			'2:4 A field that holds a " is quoted whole, with the quote written "".',
		]);
		expect(problemsOf(d('a,"b" ,1'))).toEqual([
			'2:6 A quoted field ends at its closing ": a comma or the end of the line comes next.',
		]);
		expect(problemsOf(d('a,"b"c,1'))).toEqual([
			'2:6 A quoted field ends at its closing ": a comma or the end of the line comes next.',
		]);
	});

	test("a quote that never closes", () => {
		expect(problemsOf(d("a,b,1", 'b,"c,2', "c,d,3"))).toEqual([
			'3:3 This " is never closed.',
		]);
	});
});

describe("rows that are not source,target,value", () => {
	test("too few fields", () => {
		expect(problemsOf(d("a"))).toEqual([
			"2:2 A row is source,target,value: this one stops after the source.",
		]);
		expect(problemsOf(d("a,b"))).toEqual([
			"2:4 A row is source,target,value: this one stops after the target.",
		]);
	});

	test("too many fields", () => {
		expect(problemsOf(d("a,b,1,2"))).toEqual([
			"2:6 A row is source,target,value and no more. A field that holds a comma goes in double quotes.",
		]);
	});

	test("characters Mermaid's CSV does not read", () => {
		expect(problemsOf(d("Café,b,1"))).toEqual([
			'2:4 Mermaid reads printable ASCII only in a Sankey row: "é" is not.',
		]);
		expect(problemsOf(d("\ta,b,1"))).toEqual([
			'2:1 Mermaid reads printable ASCII only in a Sankey row: "\\t" is not.',
		]);
		expect(problemsOf(d('a,"naïve",1'))).toEqual([
			'2:6 Mermaid reads printable ASCII only in a Sankey row: "ï" is not.',
		]);
	});

	test("each bad row is its own error, and the good rows are kept", () => {
		const result = new SankeyParser(d("a,b,1", "b", "b,c,2", "c,d,e")).parse();
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.map((e) => e.line)).toEqual([3, 5]);
		expect(result.partialAst?.links).toEqual([
			{ source: "a", target: "b", value: 1 },
			{ source: "b", target: "c", value: 2 },
		]);
	});
});

describe("values", () => {
	test("a value is a number, as parseFloat reads one", () => {
		const values = (...written: string[]) =>
			linksOf(d(...written.map((v, i) => `a${i},b,${v}`))).map((l) => l.value);
		expect(values("0", "7", "0.597", ".5", "5.", "1e3", "+2", "-0")).toEqual([
			0, 7, 0.597, 0.5, 5, 1000, 2, 0,
		]);
	});

	test("text after the number is ignored, with a warning", () => {
		const result = new SankeyParser(d("a,b,12 units")).parse();
		expect(result).toEqual({
			ok: true,
			ast: { type: "sankey", links: [{ source: "a", target: "b", value: 12 }] },
			warnings: [
				{
					message: 'Mermaid reads "12 units" as 12 and ignores the rest.',
					line: 2,
					col: 5,
					severity: "warning",
				},
			],
		});
	});

	test("no number", () => {
		expect(problemsOf(d("a,b,lots"))).toEqual(['2:5 "lots" is not a number.']);
		expect(problemsOf(d("a,b,"))).toEqual([
			"2:5 A flow needs a value: source,target,value.",
		]);
	});

	test("a negative or infinite number", () => {
		expect(problemsOf(d("a,b,-3"))).toEqual([
			"2:5 A flow's value is zero or more, and finite: -3 is not.",
		]);
		expect(problemsOf(d("a,b,Infinity"))).toEqual([
			"2:5 A flow's value is zero or more, and finite: Infinity is not.",
		]);
	});
});

describe("loops", () => {
	test("a flow back to its own node", () => {
		expect(problemsOf(d("a,a,1"))).toEqual([
			"2:1 A flow goes from one node to another.",
		]);
	});

	test("the row that closes a loop is the error", () => {
		expect(problemsOf(d("a,b,1", "b,c,1", "c,d,1", "  c,a,1"))).toEqual([
			'5:3 This flow closes a loop: "a" already flows to "c".',
		]);
	});

	test("two ways from one node to another are not a loop", () => {
		expect(linksOf(d("a,b,1", "b,c,1", "a,c,1"))).toHaveLength(3);
	});
});

test("accTitle and accDescr are not Sankey syntax", () => {
	expect(problemsOf(d("accTitle: Energy", "a,b,1"))).toEqual([
		"2:17 A row is source,target,value: this one stops after the source.",
	]);
});

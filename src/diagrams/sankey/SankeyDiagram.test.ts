/**
 * The Sankey diagram through the package's API: detection, Mermaid's own
 * documentation examples, and source written back from the AST.
 */

import { highlight, parse, render, toPlaintext } from "../../api.ts";
import { registerDiagram } from "../../registry.ts";
import { assertOk } from "../../testUtils.ts";
import { SankeyDiagram } from "./SankeyDiagram.ts";
import type { SankeyAST } from "./sankeyTypes.ts";
import { docExamples, example } from "./testSources.ts";

const sankey = new SankeyDiagram();
registerDiagram(sankey);

describe("sankey detect()", () => {
	test("detects the two headers Mermaid has", () => {
		expect(sankey.detect("sankey")).toBe(true);
		expect(sankey.detect("sankey-beta")).toBe(true);
	});

	test("the header is spelled as Mermaid spells it", () => {
		expect(sankey.detect("Sankey")).toBe(false);
		expect(sankey.detect("sankey-v2")).toBe(false);
		expect(sankey.detect("sankeys")).toBe(false);
	});

	test("does not detect other types", () => {
		expect(sankey.detect("sequenceDiagram")).toBe(false);
		expect(sankey.detect("flowchart LR")).toBe(false);
	});
});

describe("Mermaid's documentation examples", () => {
	test("there are eight", () => {
		expect(docExamples).toHaveLength(8);
	});

	test("every one parses, draws, highlights, and writes back", () => {
		const passed = docExamples.filter((source) => {
			const result = parse<SankeyAST>(source);
			if (!result.ok || result.warnings) return false;
			const svg = render(result.ast);
			const back = parse<SankeyAST>(toPlaintext(result.ast));
			return (
				svg.startsWith("<svg") &&
				!/NaN/.test(svg) &&
				highlight(source).some((span) => span.kind === "data") &&
				back.ok &&
				JSON.stringify(back.ast) === JSON.stringify(result.ast)
			);
		});
		expect(`${passed.length} of ${docExamples.length}`).toBe("8 of 8");
	});

	test("the energy example is read whole", () => {
		const ast = assertOk<SankeyAST>(parse(docExamples[0] ?? ""));
		expect(ast.links).toHaveLength(68);
		expect(new Set(ast.links.flatMap((l) => [l.source, l.target])).size).toBe(
			48,
		);
		expect(ast.links[0]).toEqual({
			source: "Agricultural 'waste'",
			target: "Bio-conversion",
			value: 124.729,
		});
	});

	test("front matter is a directive, and its config changes nothing", () => {
		const source = docExamples[0] ?? "";
		const bare = source.replace(/^---[\s\S]*?---\n/, "");
		expect(bare).not.toBe(source);
		expect(highlight(source)[0]).toMatchObject({ line: 1, kind: "directive" });
		expect(assertOk<SankeyAST>(parse(source)).links).toEqual(
			assertOk<SankeyAST>(parse(bare)).links,
		);
	});
});

describe("sankey toPlaintext()", () => {
	const roundTrip = (source: string) => {
		const ast = assertOk<SankeyAST>(parse(source));
		const written = toPlaintext(ast);
		expect(assertOk<SankeyAST>(parse(written))).toEqual(ast);
		return written;
	};

	test("writes the header, a blank line, and a row per link", () => {
		expect(roundTrip("sankey-beta\n\n  a , b , 1.50\n\n%% more\nb,c,2")).toBe(
			"sankey\n\na,b,1.5\nb,c,2",
		);
	});

	test("quotes a name that holds a comma, a quote, or a line break", () => {
		expect(
			roundTrip(
				'sankey\n"Heating, homes","say ""hi""",1\n"plain","two\nlines",2',
			),
		).toBe('sankey\n\n"Heating, homes","say ""hi""",1\nplain,"two\nlines",2');
	});

	test("quotes a name that would read as a comment", () => {
		expect(roundTrip('sankey\n"%% of total",b,1')).toBe(
			'sankey\n\n"%% of total",b,1',
		);
	});

	test("an empty name is left empty", () => {
		expect(roundTrip("sankey\n,b,1")).toBe("sankey\n\n,b,1");
	});

	test("values keep their precision", () => {
		expect(roundTrip("sankey\na,b,0.1\na,c,1e21\na,d,1e-7\na,e,0")).toBe(
			"sankey\n\na,b,0.1\na,c,1e+21\na,d,1e-7\na,e,0",
		);
	});

	test("a title goes back as front matter", () => {
		expect(roundTrip("---\ntitle: Energy flows\n---\nsankey\na,b,1")).toBe(
			"---\ntitle: Energy flows\n---\nsankey\n\na,b,1",
		);
	});

	test("the worked example round-trips, and draws", () => {
		roundTrip(example);
		const ast = assertOk<SankeyAST>(parse(example));
		expect(ast.title).toBe("Where a month's pay goes");
		expect(ast.links).toHaveLength(13);
		expect(render(ast)).toContain("&quot;Fun&quot; money");
	});
});

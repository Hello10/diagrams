import { parse, render, toPlaintext } from "./api.ts";
import { readDocumentSettings } from "./documentSettings.ts";
import { assertOk } from "./testUtils.ts";

const FLOW = "flowchart TD\n  a[Start] --> b[End]";
const front = (...lines: string[]) => ["---", ...lines, "---", ""].join("\n");

describe("a document's settings", () => {
	test("front matter gives a title and theme variables, and is blanked", () => {
		const source = `${front(
			"title: Checkout",
			"config:",
			"  themeVariables:",
			'    mainBkg: "#161b22"',
			"    lineColor: '#8b949e'",
		)}${FLOW}`;
		const settings = readDocumentSettings(source);
		expect(settings.title).toBe("Checkout");
		expect(settings.themeVariables).toEqual({
			mainBkg: "#161b22",
			lineColor: "#8b949e",
		});
		expect(settings.warnings).toEqual([]);
		expect(settings.body).toHaveLength(source.length);
		expect(settings.body.split("\n")).toHaveLength(source.split("\n").length);
		expect(settings.body.trimStart()).toBe(FLOW);
	});

	test("a Mermaid theme block is taken by name; what we do not draw with is passed over", () => {
		// The example in Mermaid's theming documentation.
		const ast = assertOk(
			parse(
				`${front(
					"config:",
					"  theme: 'base'",
					"  themeVariables:",
					"    primaryColor: '#BB2528'",
					"    primaryTextColor: '#fff'",
					"    primaryBorderColor: '#7C0000'",
					"    lineColor: '#F8B229'",
					"    secondaryColor: '#006100'",
					"    tertiaryColor: '#fff'",
				)}${FLOW}`,
			),
		);
		expect(ast.themeVariables).toEqual({
			primaryColor: "#BB2528",
			primaryTextColor: "#fff",
			lineColor: "#F8B229",
		});
		expect(render(ast)).toContain('stroke="#F8B229"');
	});

	test("an init directive is laid over the front matter", () => {
		const settings = readDocumentSettings(
			`${front("config:", "  themeVariables:", "    mainBkg: '#111111'", "    lineColor: '#222222'")}%%{init: {'themeVariables': {'mainBkg': '#333333'}}}%%\n${FLOW}`,
		);
		expect(settings.themeVariables).toEqual({
			mainBkg: "#333333",
			lineColor: "#222222",
		});
	});

	test("series is a list of colours", () => {
		const settings = readDocumentSettings(
			`${front("config:", "  themeVariables:", "    series:", "      - '#111111'", "      - '#222222'")}${FLOW}`,
		);
		expect(settings.themeVariables).toEqual({ series: ["#111111", "#222222"] });
	});

	test("a value that cannot be drawn with is left out, with a warning where it is", () => {
		const result = parse(
			`${front(
				"config:",
				"  themeVariables:",
				"    mainBkg: #161b22",
				"    lineColor: nope",
				'    fontFamily: "x\\"><script>"',
				"    textColor: '#eeeeee'",
			)}${FLOW}`,
		);
		const ast = assertOk(result);
		expect(ast.themeVariables).toEqual({ textColor: "#eeeeee" });
		expect(result.ok && result.warnings).toEqual([
			{
				message:
					"themeVariables.mainBkg has no value. A colour that starts with # goes in quotes.",
				line: 4,
				col: 5,
				severity: "warning",
			},
			{
				message: 'themeVariables.lineColor is a colour, got "nope".',
				line: 5,
				col: 5,
				severity: "warning",
			},
			{
				message: "themeVariables.fontFamily is a list of font names.",
				line: 6,
				col: 5,
				severity: "warning",
			},
		]);
		expect(render(ast)).not.toContain("script");
	});

	test("theme variables in a form that is not read are a warning; the rest of the config is Mermaid's", () => {
		const unread = parse(
			`${front("config:", "  themeVariables: { mainBkg: '#111' }")}${FLOW}`,
		);
		expect(unread.ok && unread.warnings?.map((w) => w.message)).toEqual([
			'"themeVariables" is written in a form that is not read; write it as indented keys.',
		]);
		const other = parse(
			`${front("config:", "  flowchart: { curve: linear }", "  look: neo")}${FLOW}`,
		);
		expect(other.ok && other.warnings).toBeUndefined();
	});
});

describe("canonical source", () => {
	const variables = [
		"config:",
		"  themeVariables:",
		'    textColor: "#eeeeee"',
		'    mainBkg: "#161b22"',
		"    series:",
		'      - "#111111"',
		'      - "#222222"',
	];

	test("theme variables go in the front matter a title already opens", () => {
		const ast = assertOk(
			parse(`${front("title: Checkout", ...variables)}${FLOW}`),
		);
		const text = toPlaintext(ast);
		expect(text.split("\n").slice(0, 10)).toEqual([
			"---",
			"title: Checkout",
			...variables,
			"---",
		]);
		expect(assertOk(parse(text))).toEqual(ast);
		expect(toPlaintext(assertOk(parse(text)))).toBe(text);
	});

	test("or in a block of their own, for every type", () => {
		for (const diagram of [
			FLOW,
			"sequenceDiagram\n  A->>B: Hello",
			"stateDiagram-v2\n  [*] --> A",
			"persona: Visitor\naction: sign up\nbenefit: start",
		]) {
			const ast = assertOk(parse(`${front(...variables)}${diagram}`));
			const text = toPlaintext(ast);
			expect(text.startsWith(`${front(...variables)}`)).toBe(true);
			expect(assertOk(parse(text))).toEqual(ast);
		}
	});
});

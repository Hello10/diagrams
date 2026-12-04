import { readFileSync } from "node:fs";

import { diagramExtensions } from "../../src/index.ts";
import {
	extendMarkdownIt,
	type MarkdownIt,
	markdownHighlight,
	markdownProblems,
} from "./markdown.ts";

const DOCUMENT = [
	"# Checkout",
	"",
	"```dgrm flow",
	"flowchart TD",
	"  A --> B",
	"```",
	"",
	"- The story:",
	"",
	"  ```story",
	"  persona: Author",
	"  action: save a spec",
	"  benefit: keep it",
	"  ```",
].join("\n");

describe("markdownHighlight()", () => {
	test("colors each fenced diagram where it is in the document", () => {
		const ranges = markdownHighlight(DOCUMENT);
		expect(ranges).toContainEqual({
			line: 4,
			col: 1,
			endCol: 10,
			kind: "keyword",
		});
		// The story is indented by its list item.
		expect(ranges).toContainEqual({
			line: 11,
			col: 3,
			endCol: 10,
			kind: "keyword",
		});
		expect(new Set(ranges.map((range) => range.line))).toEqual(
			new Set([4, 5, 11, 12, 13]),
		);
	});

	test("a document with no diagrams has nothing to color", () => {
		expect(markdownHighlight("# Title\n\n```ts\nconst a = 1;\n```")).toEqual(
			[],
		);
	});
});

describe("markdownProblems()", () => {
	test("a sound document has none", () => {
		expect(markdownProblems(DOCUMENT)).toEqual([]);
	});

	test("places each problem on its line of the document", () => {
		const broken = DOCUMENT.replace(
			"  A --> B",
			"  A --> B\n  subgraph S",
		).replace("  action: save a spec\n", "");
		expect(markdownProblems(broken)).toEqual([
			expect.objectContaining({ line: 6, severity: "error" }),
			expect.objectContaining({ line: 12, col: 3, severity: "error" }),
		]);
	});

	test("a story fence is read as a story whatever its first line", () => {
		const [problem] = markdownProblems("```story\nflowchart TD\n```");
		expect(problem).toMatchObject({ line: 2, severity: "error" });
		expect(problem?.message).not.toContain("Unknown diagram type");
	});
});

describe("extendMarkdownIt()", () => {
	/** A stand-in for markdown-it that renders one fenced block. */
	function rendered(info: string, content: string, line = 0): string {
		const md: MarkdownIt = {
			renderer: {
				rules: { fence: (tokens) => `<pre>${tokens[0]?.content}</pre>\n` },
			},
			utils: {
				escapeHtml: (text) =>
					text.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
			},
		};
		const fence = extendMarkdownIt(md).renderer.rules.fence;
		const token = { info, content, map: [line, line + 2] as [number, number] };
		return (
			fence?.(
				[token],
				0,
				{},
				{},
				{
					renderAttrs: () => ` data-line="${line}"`,
				},
			) ?? ""
		);
	}

	test("draws a fenced diagram in place of its source", () => {
		const html = rendered("dgrm flow", "flowchart TD\n  A --> B\n");
		expect(html).toMatch(/^<div data-line="0"><div class="dgrm">/);
		expect(html).toContain('<div class="dgrm-drawing"><svg');
		expect(html).toContain('<ul class="dgrm-problems"></ul>');
		expect(html).not.toContain("<pre>");
	});

	test("draws a story fence as a story", () => {
		const html = rendered(
			"story",
			"persona: Author\naction: save a spec\nbenefit: keep it\n",
		);
		expect(html).toContain("<svg");
		expect(html).toContain("Author");
	});

	test("lists problems by their line in the document, over what could be drawn", () => {
		const html = rendered("dgrm", "flowchart TD\n  A --> B\n  subgraph S\n", 9);
		expect(html).toMatch(/<li class="error">13: [^<]+<\/li>/);
		expect(html).toContain('<div class="dgrm-drawing stale"><svg');
	});

	test("a block with nothing to draw keeps its source under its problems", () => {
		const html = rendered("dgrm", "a <b> c\n", 4);
		expect(html).toMatch(/<li class="error">6: [^<]*a &lt;b> c[^<]*<\/li>/);
		expect(html).toContain("<pre>a <b> c\n</pre>");
		expect(html).not.toContain("<svg");
	});

	test("leaves every other fenced block as it was", () => {
		expect(rendered("ts", "const a = 1;\n")).toBe(
			"<pre>const a = 1;\n</pre>\n",
		);
	});
});

describe("the extension manifest", () => {
	const manifest = JSON.parse(
		readFileSync(new URL("../package.json", import.meta.url), "utf8"),
	);

	test("claims the file extensions the library names", () => {
		expect(manifest.contributes.languages[0].extensions).toEqual([
			...diagramExtensions,
		]);
	});

	test("wakes for Markdown and offers its preview a plugin", () => {
		expect(manifest.activationEvents).toContain("onLanguage:markdown");
		expect(manifest.contributes["markdown.markdownItPlugins"]).toBe(true);
	});
});

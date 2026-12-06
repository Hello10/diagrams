import { readdirSync, readFileSync } from "node:fs";
import { posix, resolve, sep } from "node:path";

import { renderPages } from "@diso.io/doc";
import { readMarkdown, slug } from "@diso.io/doc/vite";

import { fencedDiagrams } from "../../src/index.ts";
import { read } from "../../src/reading.ts";
import { markdown } from "./markdown.ts";
import { NAV } from "./nav.ts";
import site from "./site.ts";

const DOCS_DIR = resolve(import.meta.dirname, "../../docs");

/** The names of the pages in `docs/`: their paths there, without their extension. */
const docNames = readdirSync(DOCS_DIR, { recursive: true, encoding: "utf8" })
	.filter((file) => file.endsWith(".md"))
	.map((file) => file.slice(0, -".md".length).split(sep).join("/"))
	.sort();

const docSource = (name: string): string =>
	readFileSync(resolve(DOCS_DIR, `${name}.md`), "utf8");

describe("the pages of docs/", () => {
	test("every page is in the sidebar, and the sidebar names only pages", () => {
		expect(
			NAV.flatMap((item) =>
				typeof item === "string" ? [item] : [...item.pages],
			).sort(),
		).toEqual(docNames);
	});

	for (const name of docNames) {
		const source = docSource(name);

		test(`${name}: every diagram reads with nothing to report`, () => {
			const reported = fencedDiagrams(source).flatMap((fence) =>
				read(fence.source).problems.map(
					(problem) =>
						`${name}.md:${fence.line + problem.line - 1} ${problem.message}`,
				),
			);
			expect(reported).toEqual([]);
		});

		test(`${name}: every link to a page leads to one, and to a heading it has`, () => {
			const prose = source.replace(/^(```+|~~~+)[\s\S]*?^\1[ \t]*$/gm, "");
			const missing: string[] = [];
			for (const [, link, , heading] of prose.matchAll(
				/\]\(([\w./-]+)\.md(#([\w-]+))?\)/g,
			)) {
				// A link is written from the page's own folder.
				const page = posix.join(posix.dirname(name), link ?? "");
				if (!docNames.includes(page)) {
					missing.push(`${page}.md`);
					continue;
				}
				const ids = readMarkdown(docSource(page), `${page}.md`, {
					markdown,
				}).headings.map((each) => each.id);
				if (heading && !ids.includes(heading)) {
					missing.push(`${page}.md#${heading}`);
				}
			}
			expect(missing).toEqual([]);
		});

		test(`${name}: opens with its title`, () => {
			expect(source).toMatch(/^# \S/);
		});
	}
});

describe("how a page of docs/ is read", () => {
	const { title, markup } = readMarkdown(
		[
			"# A page",
			"",
			"See [the state page](state.md#notes) and [the start](index.md).",
			"",
			"## Two `words`",
			"",
			"```dgrm",
			"flowchart TD",
			'  A --> B["a & b"]',
			"```",
			"",
			"```ts",
			"const a = 1 < 2;",
			"```",
		].join("\n"),
		"page.md",
		{ markdown },
	);
	const content = markup.join("");

	test("the title is the first heading", () => {
		expect(title).toBe("A page");
	});

	test("a link to a page of docs/ leads to that page of the site", () => {
		expect(content).toContain('<a href="state#notes">');
		expect(content).toContain('<a href="./">');
	});

	test("a heading can be linked to", () => {
		expect(content).toContain(`<h2 id="${slug("Two words")}">`);
	});

	test("a second-level heading and what follows it are a section", () => {
		expect(content).toMatch(
			/<\/p>\n<section>\n<h2 id="two-words">[\s\S]*<\/pre>\n<\/section>\n$/,
		);
	});

	test("a diagram is an example that carries its source", () => {
		expect(content).toContain(
			'<dgrm-example source="flowchart TD\n  A --&gt; B[&quot;a &amp; b&quot;]"></dgrm-example>',
		);
	});

	test("any other fenced block is left as code", () => {
		expect(content).toContain('<pre><code class="language-ts">');
		expect(content).toContain(" &lt; ");
		expect(content).not.toContain('<dgrm-example source="const');
	});
});

describe("the site", async () => {
	const pages = await renderPages(site);
	const at = (path: string) => pages.find((page) => page.path === path);

	test("has a page for each page of docs/, the reference, the playground, and not found", () => {
		expect(pages.map((page) => page.path).sort()).toEqual(
			[
				...docNames.map((name) => (name === "index" ? "/" : `/${name}`)),
				"/404",
				"/playground",
				"/guide/reference",
			].sort(),
		);
	});

	test("the reference has a heading for what the library exports", () => {
		expect(at("/guide/reference")?.html).toContain(
			'<h3 id="parse"><code>parse</code></h3>',
		);
		expect(at("/guide/reference")?.markdown?.text).toContain("## flowchart\n");
	});

	test("a page marks itself in the sidebar and says which page it is", () => {
		const state = at("/diagrams/state");
		expect(state?.title).toBe("State · @hello10/diagrams");
		expect(state?.html).toMatch(
			/<a\s+href="\/diagrams\/state"\s+aria-current="page"\s*>State<\/a/,
		);
		expect(state?.html).toContain('data-path="/diagrams/state"');
	});

	test("a diagram is drawn as the page is written, beside its source", () => {
		const start = at("/")?.html ?? "";
		expect(start).toMatch(
			/<figure class="example"><div class="example-source"><div class="editor"[^>]*>state\n/,
		);
		expect(start).toMatch(/<div class="drawing"><svg /);
	});

	test("a page of docs/ is served as the Markdown it was made from, headed with its place", () => {
		expect(at("/diagrams/state")?.markdown).toEqual({
			path: "/diagrams/state.md",
			// Headed with where the page is in the site.
			text: docSource("diagrams/state").replace(
				/^# .*$/m,
				"# Diagram types › State",
			),
		});
	});

	test("the playground takes the full width and is left out of the sidebar", () => {
		expect(at("/playground")?.html).toMatch(
			/<div\s+class="docs-body wide"\s*>/,
		);
		expect(at("/playground")?.html).toContain('id="example-selector"');
		expect(at("/")?.html).not.toMatch(/docs-nav[\s\S]*href="\/playground"/);
	});
});

import { fencedDiagrams } from "../src/index.ts";
import { read } from "../src/reading.ts";
import { NAV } from "./nav.ts";
import { buildPages, docNames, docSource, renderDoc, slug } from "./pages.ts";

describe("the pages of docs/", () => {
	test("every page is in the sidebar, and the sidebar names only pages", () => {
		expect(NAV.flatMap((group) => group.pages).sort()).toEqual(docNames());
	});

	for (const name of docNames()) {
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
			for (const [, page, , heading] of prose.matchAll(
				/\]\(([\w-]+)\.md(#([\w-]+))?\)/g,
			)) {
				if (!page || !docNames().includes(page)) {
					missing.push(`${page}.md`);
					continue;
				}
				const headings = [...docSource(page).matchAll(/^#{1,6} (.+)$/gm)].map(
					(match) => slug(match[1] as string),
				);
				if (heading && !headings.includes(heading)) {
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

describe("renderDoc()", () => {
	const { title, content } = renderDoc(
		[
			"# A page",
			"",
			"See [the state page](state.md#notes) and [the start](index.md).",
			"",
			"## Two `words`",
			"",
			"```dgrm",
			"flowchart TD",
			"  A --> B",
			"```",
			"",
			"```dgrm",
			"story",
			"persona: Author",
			"```",
			"",
			"```ts",
			"const a = 1 < 2;",
			"```",
		].join("\n"),
	);

	test("the title is the first heading", () => {
		expect(title).toBe("A page");
	});

	test("a link to a page of docs/ leads to that page of the site", () => {
		expect(content).toContain('<a href="/state#notes">');
		expect(content).toContain('<a href="/">');
	});

	test("a heading can be linked to", () => {
		expect(content).toContain('<h2 id="two-words">');
	});

	test("a second-level heading and what follows it are a section", () => {
		expect(content).toMatch(
			/<\/p>\n<section>\n<h2 id="two-words">[\s\S]*<\/pre>\n<\/section>\n$/,
		);
	});

	test("a diagram is drawn, beside its source", () => {
		expect(content).toMatch(
			/<figure class="example"><div class="example-source"><div class="editor"[^>]*>flowchart TD\n {2}A --&gt; B<\/div>/,
		);
		expect(content).toMatch(/<div class="drawing"><svg /);
	});

	test("a diagram that does not read lists what is wrong with it", () => {
		expect(content).toMatch(/<li class="error">\d+: /);
	});

	test("any other fenced block is left as code", () => {
		expect(content).toContain("const a = 1 &lt; 2;");
	});
});

describe("buildPages()", () => {
	const pages = buildPages();

	test("makes a page for each page of docs/, the playground, and not found", () => {
		expect(pages.map((page) => page.name).sort()).toEqual(
			[...docNames(), "404", "playground"].sort(),
		);
	});

	test("a page marks itself in the sidebar", () => {
		const state = pages.find((page) => page.name === "state");
		expect(state?.html).toContain('<a href="/state" aria-current="page">');
		expect(state?.html).toContain("<title>State · @hello10/diagrams");
	});

	test("a page of docs/ says which page it is", () => {
		const state = pages.find((page) => page.name === "state");
		expect(state?.html).toContain('<main class="page" data-page="state">');
	});
});

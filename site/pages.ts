import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import MarkdownIt, { type MarkdownIt as Markdown } from "markdown-it";

import { diagramFence } from "../src/index.ts";
import { read } from "../src/reading.ts";
import { NAV, REPOSITORY_URL } from "./nav.ts";

/**
 * The site's pages, made from the Markdown in `docs/`.
 *
 * A page is written once, as Markdown, and reads the same on the site, in
 * the repository, and in the package. Here each becomes a page of HTML: a
 * fenced diagram is drawn as it is built, so the page shows it with no
 * script, and carries its source for the page's script to make editable.
 */

export type Page = {
	/** The file the page is served from, without `.html`. */
	name: string;
	title: string;
	html: string;
};

const here = import.meta.dirname;
export const DOCS_DIR = resolve(here, "../docs");

/** The names of the pages in `docs/`, without their extension. */
export function docNames(): string[] {
	return readdirSync(DOCS_DIR)
		.filter((file) => file.endsWith(".md"))
		.map((file) => file.slice(0, -".md".length))
		.sort();
}

export function docSource(name: string): string {
	return readFileSync(resolve(DOCS_DIR, `${name}.md`), "utf8");
}

/** Where a page is served: the introduction at the root, the rest by name. */
export function pagePath(name: string): string {
	return name === "index" ? "/" : `/${name}`;
}

/** A heading as the fragment that links to it. */
export function slug(heading: string): string {
	return heading
		.toLowerCase()
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/`/g, "")
		.replace(/[^\w\s-]/g, "")
		.trim()
		.replace(/\s+/g, "-");
}

/** A link to another page of `docs/`, as the site serves that page. */
function siteLink(href: string): string {
	const page = /^([\w-]+)\.md(#.*)?$/.exec(href);
	return page ? `${pagePath(page[1] as string)}${page[2] ?? ""}` : href;
}

function markdown(): Markdown {
	const md = new MarkdownIt({ html: false });
	const escape = md.utils.escapeHtml;

	const plainFence = md.renderer.rules.fence;
	md.renderer.rules.fence = (tokens, index, options, env, self) => {
		const token = tokens[index];
		const fence = token && diagramFence(token.info);
		if (!token || !fence) {
			return plainFence?.(tokens, index, options, env, self) ?? "";
		}
		const source = token.content.replace(/\n$/, "");
		const reading = read(source);
		const problems = reading.problems
			.map(
				({ severity, line, message }) =>
					`<li class="${severity}">${escape(`${line}: ${message}`)}</li>`,
			)
			.join("");
		return [
			`<figure class="example">`,
			`<div class="example-source"><div class="editor" contenteditable="plaintext-only" spellcheck="false" role="textbox" aria-multiline="true" aria-label="Diagram source">${escape(source)}</div></div>`,
			`<div class="example-result"><ul class="problems">${problems}</ul><div class="drawing${reading.failed ? " stale" : ""}">${reading.svg ?? ""}</div></div>`,
			"</figure>\n",
		].join("");
	};

	// A heading can be linked to.
	md.renderer.rules.heading_open = (tokens, index, options, _env, self) => {
		const text = tokens[index + 1]?.content ?? "";
		tokens[index]?.attrSet("id", slug(text));
		return self.renderToken(tokens, index, options);
	};

	md.renderer.rules.link_open = (tokens, index, options, _env, self) => {
		const token = tokens[index];
		const href = token?.attrGet("href");
		if (token && href) token.attrSet("href", siteLink(String(href)));
		return self.renderToken(tokens, index, options);
	};

	// A second-level heading and what follows it, up to the next, are a
	// section.
	md.core.ruler.push("sections", (state) => {
		const sectioned: typeof state.tokens = [];
		let open = false;
		const mark = (html: string) => {
			const token = new state.Token("html_block", "", 0);
			token.content = html;
			sectioned.push(token);
		};
		for (const token of state.tokens) {
			if (token.type === "heading_open" && token.tag === "h2") {
				if (open) mark("</section>\n");
				mark("<section>\n");
				open = true;
			}
			sectioned.push(token);
		}
		if (open) mark("</section>\n");
		state.tokens = sectioned;
	});

	// A table wider than the page scrolls on its own.
	md.renderer.rules.table_open = () => '<div class="table"><table>';
	md.renderer.rules.table_close = () => "</table></div>";
	return md;
}

/** A page of `docs/` as the HTML of its content, and its title. */
export function renderDoc(source: string): { title: string; content: string } {
	const title = /^# (.+)$/m.exec(source)?.[1]?.trim() ?? "";
	return { title, content: markdown().render(source) };
}

function sidebar(current: string, titles: Map<string, string>): string {
	return NAV.map(
		({ group, pages }) =>
			`<h2>${group}</h2><ul>${pages
				.map((name) => {
					const here = name === current ? ' aria-current="page"' : "";
					return `<li><a href="${pagePath(name)}"${here}>${titles.get(name) ?? name}</a></li>`;
				})
				.join("")}</ul>`,
	).join("");
}

/** Everything around a page's content. */
function shell(page: {
	title: string;
	main: string;
	script: string;
	/** The sidebar, on a page that has one. */
	side?: string;
}): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title} · @hello10/diagrams</title>
<link rel="stylesheet" href="/style.css">
</head>
<body${page.side === undefined ? ' class="wide"' : ""}>
<header class="top">
<a class="brand" href="/">@hello10/diagrams</a>
<nav><a href="/">Docs</a><a href="/playground">Playground</a><a href="${REPOSITORY_URL}">GitHub</a></nav>
</header>
${page.side === undefined ? page.main : `<div class="layout"><nav class="side" aria-label="Pages">${page.side}</nav>${page.main}</div>`}
<script type="module" src="${page.script}"></script>
</body>
</html>
`;
}

/** Every page of the site: one for each page of `docs/`, the playground,
 * and the page for an address that is none of them. */
export function buildPages(): Page[] {
	const docs = docNames().map((name) => ({
		name,
		...renderDoc(docSource(name)),
	}));
	const titles = new Map(docs.map((doc) => [doc.name, doc.title]));
	const pages: Page[] = docs.map(({ name, title, content }) => ({
		name,
		title,
		html: shell({
			title,
			side: sidebar(name, titles),
			script: "/client/docs.ts",
			main: `<main class="page" data-page="${name}">${content}<footer><a href="/${name}.md">This page as Markdown</a></footer></main>`,
		}),
	}));
	pages.push({
		name: "playground",
		title: "Playground",
		html: shell({
			title: "Playground",
			script: "/client/playground.ts",
			main: readFileSync(resolve(here, "partials/playground.html"), "utf8"),
		}),
	});
	pages.push({
		name: "404",
		title: "Not found",
		html: shell({
			title: "Not found",
			side: sidebar("", titles),
			script: "/client/docs.ts",
			main: '<main class="page"><h1>Not found</h1><p>There is no page at this address. The pages are listed beside this one.</p></main>',
		}),
	});
	return pages;
}

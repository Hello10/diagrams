import { pages, type Site } from "@diso.io/doc";

import { defineExample } from "./example.ts";
import { NAV, REPOSITORY_URL } from "./nav.ts";

defineExample();

/**
 * The site: a page for each page of `docs/`, and the playground.
 *
 * A page is written once, as Markdown, and reads the same on the site, in
 * the repository, and in the package.
 */
const site: Site = {
	title: "@hello10/diagrams",
	description:
		"Diagrams written as text: a grammar, a parser to a typed AST, and an SVG renderer for class, filetree, flowchart, gitgraph, journey, sankey, sequence, state, story, ui and xychart diagrams. No runtime dependencies.",
	links: [
		{ label: "Docs", href: "/" },
		{ label: "Playground", href: "/playground" },
		{ label: "GitHub", href: REPOSITORY_URL },
	],
	pages: [
		...pages(
			import.meta.glob("../docs/*.md", { eager: true, import: "default" }),
			NAV,
		),
		{
			path: "/playground",
			title: "Playground",
			wide: true,
			unlisted: true,
			load: () => import("./playground.ts").then((made) => made.default),
		},
	],
};

export default site;

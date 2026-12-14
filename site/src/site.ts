import { type Group, type Page, pages, type Site } from "@diso.io/doc";

import { defineExample } from "../../src/example/index.ts";
import reference from "../../src/index.ts?reference";
import hello10 from "./images/hello10.png";
import { NAV, REPOSITORY_URL } from "./nav.ts";

defineExample();

/** The pages of `docs/` as the sidebar lists them: the home page, the guide, then the other groups. */
const [home, guide, ...others] = pages(
	import.meta.glob("../../docs/**/*.md", { eager: true, import: "default" }),
	NAV,
) as [Page, Group, ...Group[]];

/**
 * The site: a page for each page of `docs/`, the reference made from the
 * code's comments, and the playground.
 *
 * A page is written once, as Markdown, and reads the same on the site, in
 * the repository, and in the package.
 */
const site: Site = {
	title: "@hello10/diagrams",
	description:
		"Diagrams written as text: a grammar, a parser to a typed AST, and an SVG renderer for class, filetree, flowchart, gitgraph, journey, sankey, sequence, state, story, ui and xychart diagrams. No runtime dependencies.",
	// Who makes it, linked back to.
	logo: {
		src: hello10,
		alt: "Hello10",
		href: "https://hello10.com/code",
		invert: true,
	},
	links: [
		{ label: "Docs", href: "/" },
		{ label: "Playground", href: "/playground" },
		{ label: "GitHub", href: REPOSITORY_URL },
	],
	pages: [
		home,
		{
			title: "Guide",
			pages: [
				...guide.pages,
				{ path: "/guide/reference", ...reference, title: "Reference" },
			],
		},
		...others,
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

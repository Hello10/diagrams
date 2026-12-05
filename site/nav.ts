/** The pages of the site, in the order the sidebar lists them. A page is
 * a file in `docs/`, named here without its extension. */
export const NAV: ReadonlyArray<{ group: string; pages: readonly string[] }> = [
	{
		group: "Guide",
		pages: [
			"index",
			"overview",
			"api",
			"theming",
			"markdown",
			"vscode",
			"mermaid",
		],
	},
	{
		group: "Diagram types",
		pages: [
			"class",
			"filetree",
			"flowchart",
			"gitgraph",
			"journey",
			"sankey",
			"sequence",
			"state",
			"story",
			"ui",
			"xychart",
		],
	},
];

/** Where the site is served, and where its source lives. */
export const SITE_URL = "https://diagrams.hello10.com";
export const REPOSITORY_URL = "https://github.com/Hello10/diagrams";

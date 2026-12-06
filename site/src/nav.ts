/** The pages of the site, in the order the sidebar lists them: the home page,
 * then each group. A page is a file in `docs/`, named here by its path there
 * without its extension, and each group's pages are in a folder of their own. */
export const NAV = [
	"index",
	{
		title: "Guide",
		pages: [
			"guide/overview",
			"guide/api",
			"guide/theming",
			"guide/markdown",
			"guide/vscode",
			"guide/mermaid",
		],
	},
	{
		title: "Diagram types",
		pages: [
			"diagrams/class",
			"diagrams/filetree",
			"diagrams/flowchart",
			"diagrams/gitgraph",
			"diagrams/journey",
			"diagrams/sankey",
			"diagrams/sequence",
			"diagrams/state",
			"diagrams/story",
			"diagrams/ui",
			"diagrams/xychart",
		],
	},
] as const;

/** Where the site is served, and where its source lives. */
export const SITE_URL = "https://diagrams.hello10.com";
export const REPOSITORY_URL = "https://github.com/Hello10/diagrams";

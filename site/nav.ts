/** The pages of the site, in the order the sidebar lists them. A page is
 * a file in `docs/`, named here without its extension. */
export const NAV: ReadonlyArray<{ group: string; pages: readonly string[] }> = [
	{ group: "Guide", pages: ["index", "mermaid"] },
	{ group: "Diagram types", pages: ["state", "filetree"] },
];

/** Where the site is served, and where its source lives. */
export const SITE_URL = "https://diagrams.hello10.com";
export const REPOSITORY_URL = "https://github.com/Hello10/diagrams";

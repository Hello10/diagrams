import type { MarkdownOptions } from "@diso.io/doc/vite";

const escape = (text: string): string =>
	text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

/**
 * What a fenced block of a page of `docs/` becomes. A diagram becomes a
 * `<dgrm-example>`, which draws it as the site is built and lets it be edited
 * in the page.
 */
export const blocks: NonNullable<MarkdownOptions["blocks"]> = {
	dgrm: (content) =>
		`<dgrm-example source="${escape(content)}"></dgrm-example>`,
};

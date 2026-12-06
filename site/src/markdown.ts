import type { MarkdownOptions } from "@diso.io/doc/vite";

import { diagramFence } from "../../src/index.ts";

/**
 * How the site reads a page of `docs/`. A fenced diagram becomes a
 * `<dgrm-example>`, which draws it as the site is built and lets it be edited
 * in the page.
 */
export const markdown: NonNullable<MarkdownOptions["markdown"]> = (md) => {
	const escape = md.utils.escapeHtml;

	const plainFence = md.renderer.rules.fence;
	md.renderer.rules.fence = (tokens, index, options, env, self) => {
		const token = tokens[index];
		if (!token || !diagramFence(token.info)) {
			return plainFence?.(tokens, index, options, env, self) ?? "";
		}
		const source = token.content.replace(/\n$/, "");
		return `<dgrm-example source="${escape(source)}"></dgrm-example>\n`;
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
};

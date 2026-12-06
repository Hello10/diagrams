import docs from "@diso.io/doc/vite";
import { defineConfig } from "vite-plus";

import { markdown } from "./src/markdown.ts";

/** The site is the pages `site.ts` lists, built by @diso.io/doc: each as HTML
 * with its content in it, and as the Markdown it was made from. */
export default defineConfig({
	root: import.meta.dirname,
	plugins: [docs({ site: "src/site.ts", markdown })],
	build: { outDir: "dist", emptyOutDir: true },
});

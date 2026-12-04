import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { defineConfig, type Plugin } from "vite-plus";

import { buildPages, DOCS_DIR, docNames } from "./pages.ts";

const root = import.meta.dirname;

/** Write every page beside this file, and each page of `docs/` as the
 * Markdown it was made from. Says which files are pages. */
function writePages(): string[] {
	const publicDir = resolve(root, "public");
	mkdirSync(publicDir, { recursive: true });
	for (const name of docNames()) {
		copyFileSync(
			resolve(DOCS_DIR, `${name}.md`),
			resolve(publicDir, `${name}.md`),
		);
	}
	return buildPages().map((page) => {
		const file = resolve(root, `${page.name}.html`);
		writeFileSync(file, page.html);
		return file;
	});
}

/** The pages are files Vite serves and builds like any it is given. They
 * are written when it starts, and again when what they are made from
 * changes. */
function pages(): Plugin {
	return {
		name: "diagrams:pages",
		config() {
			return { build: { rollupOptions: { input: writePages() } } };
		},
		configureServer(server) {
			const sources = [DOCS_DIR, resolve(root, "partials")];
			server.watcher.add(sources);
			server.watcher.on("all", (_event, file) => {
				if (!sources.some((dir) => file.startsWith(dir))) return;
				writePages();
				server.ws.send({ type: "full-reload" });
			});
		},
	};
}

export default defineConfig({
	root,
	plugins: [pages()],
	build: { outDir: "dist", emptyOutDir: true },
});

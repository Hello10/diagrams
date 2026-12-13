import docs from "@diso.io/doc/vite";
import { fmt, lint, staged } from "@hello10/config-vite-plus/base";
import { defineConfig } from "vite-plus";

import { diagram } from "./src/reading.ts";

export default defineConfig({
	// The site's tests read its pages, and a page is a Markdown file.
	plugins: [
		docs({
			site: "site/src/site.ts",
			blocks: { dgrm: (source) => diagram(source, "example") },
		}),
	],
	staged,
	lint,
	fmt: {
		...fmt,
		ignorePatterns: [
			...fmt.ignorePatterns,
			"src/__snapshots__/**",
			"site/dist/**",
		],
	},
	test: {
		globals: true,
		include: [
			"src/**/*.test.ts",
			"vscode/src/**/*.test.ts",
			"site/**/*.test.ts",
		],
	},
	pack: [
		{
			entry: { index: "src/index.ts", example: "src/example/index.ts" },
			format: ["esm"],
			dts: { generator: "tsgo" },
			sourcemap: true,
			target: "es2022",
			// Keep dist/index.js and dist/index.d.ts, which package.json exports.
			fixedExtension: false,
			exports: {
				customExports: (exports) => ({
					...exports,
					"./example.css": "./example.css",
				}),
			},
		},
		// The VS Code extension: one file, with the library inside it.
		{
			entry: ["vscode/src/extension.ts"],
			outDir: "vscode/dist",
			format: ["cjs"],
			dts: false,
			target: "es2022",
			deps: { neverBundle: ["vscode"] },
		},
	],
});

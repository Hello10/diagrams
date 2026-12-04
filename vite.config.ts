import { fmt, lint, staged } from "@hello10/config-vite-plus/base";
import { defineConfig } from "vite-plus";

export default defineConfig({
	staged,
	lint,
	fmt: {
		...fmt,
		ignorePatterns: [
			...fmt.ignorePatterns,
			"src/__snapshots__/**",
			"site/*.html",
			"site/dist/**",
			"site/public/**",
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
			entry: ["src/index.ts"],
			format: ["esm"],
			dts: { generator: "tsgo" },
			sourcemap: true,
			target: "es2022",
			// Keep dist/index.js and dist/index.d.ts, which package.json exports.
			fixedExtension: false,
			exports: true,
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

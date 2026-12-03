import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parse, render } from "./api.ts";
import {
	parseUiApp,
	renderUiApp,
	renderUiFlow,
	renderUiStoryboard,
} from "./diagrams/ui/index.ts";
import type { UiAST } from "./diagrams/ui/uiTypes.ts";
import {
	COLOR_TEXT,
	DEFAULT_THEME_VARIABLES,
	type ThemeVariables,
	withThemeVariables,
} from "./style.ts";
import { assertOk } from "./testUtils.ts";

const here = dirname(fileURLToPath(import.meta.url));
const examples = resolve(here, "../examples/diagrams");

/** A theme no token of which has its default value, nor any other's. */
const SENTINEL: ThemeVariables = (() => {
	const color = (i: number) => `#7e57${i.toString(16).padStart(2, "0")}`;
	const theme: Record<string, string | string[]> = {};
	Object.keys(DEFAULT_THEME_VARIABLES).forEach((key, i) => {
		theme[key] = color(i);
	});
	theme.fontFamily = "sentinel-sans";
	theme.fontMono = "sentinel-mono";
	theme.series = DEFAULT_THEME_VARIABLES.series.map((_, i) => color(0x80 + i));
	return theme as unknown as ThemeVariables;
})();

const DEFAULT_VALUES = [
	...new Set(
		Object.values(DEFAULT_THEME_VARIABLES).flatMap((value) =>
			typeof value === "string" ? [value] : [...value],
		),
	),
];

/** The default values still in `svg`, but for those its source wrote. */
function survivors(svg: string, source: string): string[] {
	const written = source.toLowerCase();
	return DEFAULT_VALUES.filter((value) => {
		if (written.includes(value.toLowerCase())) return false;
		const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const whole = value.startsWith("#")
			? new RegExp(`${escaped}(?![0-9a-fA-F])`, "i")
			: new RegExp(escaped);
		return whole.test(svg);
	});
}

const SENTINEL_VALUES = new Set(
	Object.values(SENTINEL).flatMap((value) =>
		typeof value === "string" ? [value] : [...value],
	),
);

/** The colours in `svg` that are neither the theme's nor its source's:
 * each is one a renderer wrote for itself. */
function strays(svg: string, source: string): string[] {
	const written = source.toLowerCase();
	const paints = [
		...svg.matchAll(
			/\b(?:fill|stroke|stop-color|flood-color|color)\s*[=:]\s*"?([^";<>]+)/g,
		),
	].map((match) => (match[1] ?? "").trim());
	return [...new Set(paints)].filter(
		(paint) =>
			!SENTINEL_VALUES.has(paint) &&
			!["none", "transparent", "currentColor"].includes(paint) &&
			!paint.startsWith("url(") &&
			!written.includes(paint.toLowerCase()),
	);
}

/** A ui drawing numbers its clip paths on from the drawing before it. */
function numbered(svg: string): string {
	return svg.replace(/ui-clip-\d+/g, "ui-clip");
}

function documents(): Array<[string, string]> {
	const found: Array<[string, string]> = [];
	for (const file of readdirSync(examples)) {
		if (file.endsWith(".dgrm")) {
			found.push([file, readFileSync(resolve(examples, file), "utf8")]);
		}
	}
	for (const type of ["class", "story"]) {
		const dir = resolve(here, `diagrams/${type}/fixtures`);
		for (const file of readdirSync(dir)) {
			if (file.endsWith(".dgrm")) {
				found.push([
					`${type}/${file}`,
					readFileSync(resolve(dir, file), "utf8"),
				]);
			}
		}
	}
	return found;
}

describe("every drawing takes the theme it is given", () => {
	for (const [name, source] of documents()) {
		test(name, () => {
			const ast = assertOk(parse(source));
			const plain = render(ast);
			const themed = render(ast, { themeVariables: SENTINEL });
			expect(survivors(themed, source)).toEqual([]);
			expect(strays(themed, source)).toEqual([]);
			expect(themed).toContain("sentinel-sans");
			// Text that names no colour takes the theme's from the root.
			expect(themed).toMatch(
				new RegExp(`^<svg [^>]*fill="${SENTINEL.textColor}"`),
			);
			// The theme is put back: the next drawing is the plain one.
			expect(numbered(render(ast))).toBe(numbered(plain));
		});
	}

	test("the ui flow and storyboard views", () => {
		const source = readFileSync(resolve(examples, "ui.dgrm"), "utf8");
		const ast = assertOk<UiAST>(parse(source));
		const options = { themeVariables: SENTINEL };
		for (const themed of [
			renderUiFlow(ast, options),
			renderUiStoryboard(ast, options),
		]) {
			expect(survivors(themed, source)).toEqual([]);
			expect(strays(themed, source)).toEqual([]);
		}
	});

	test("a ui app of several documents", () => {
		const sources = ["shell", "discovery", "tickets", "library", "account"].map(
			(name) =>
				[
					`${name}::ui`,
					readFileSync(resolve(examples, `ui/${name}.dgrm`), "utf8"),
				] as const,
		);
		const app = assertOk(
			parseUiApp({ documents: Object.fromEntries(sources) }),
		);
		const themed = renderUiApp(app, { themeVariables: SENTINEL });
		const written = sources.map(([, source]) => source).join("\n");
		expect(survivors(themed, written)).toEqual([]);
		expect(strays(themed, written)).toEqual([]);
	});
});

describe("theme", () => {
	const source = "flowchart TD\n  a[Start] --> b[End]";

	test("a theme names only what it changes", () => {
		const ast = assertOk(parse(source));
		const themed = render(ast, { themeVariables: { nodeBorder: "#aa0000" } });
		expect(themed).toContain('stroke="#aa0000"');
		expect(themed).toContain(`fill="${DEFAULT_THEME_VARIABLES.mainBkg}"`);
	});

	test("the theme is put back when drawing throws", () => {
		expect(() =>
			withThemeVariables({ textColor: "#aa0000" }, () => {
				expect(COLOR_TEXT).toBe("#aa0000");
				throw new Error("stop");
			}),
		).toThrow("stop");
		expect(COLOR_TEXT).toBe(DEFAULT_THEME_VARIABLES.textColor);
	});

	test("a theme inside a theme lays over it", () => {
		withThemeVariables({ textColor: "#aa0000", label: "#00aa00" }, () => {
			withThemeVariables({ textColor: "#0000aa" }, () => {
				expect(COLOR_TEXT).toBe("#0000aa");
			});
			expect(COLOR_TEXT).toBe("#aa0000");
		});
	});

	test("a ui document's own ink and accent come before the theme's", () => {
		const ui = (directive: string) =>
			assertOk<UiAST>(
				parse(
					`ui\n${directive}  use "@hello10/diagrams/ui" Button\n  screen Home route=/\n    Button "Go" $click => go Home\n  end\nend`,
				),
			);
		const themeVariables = { uiInk: "#aa0000", uiAccent: "#00aa00" };
		const plain = render(ui(""), { themeVariables });
		expect(plain).toContain("#aa0000");
		expect(plain).toContain("#00aa00");
		const own = render(ui("  %%{theme ink=#002676 accent=#FDB515}%%\n"), {
			themeVariables,
		});
		expect(own).toContain("#002676");
		expect(own).toContain("#FDB515");
		expect(own).not.toContain("#00aa00");
	});
});

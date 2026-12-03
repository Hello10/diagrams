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
			withThemeVariables([{ textColor: "#aa0000" }], () => {
				expect(COLOR_TEXT).toBe("#aa0000");
				throw new Error("stop");
			}),
		).toThrow("stop");
		expect(COLOR_TEXT).toBe(DEFAULT_THEME_VARIABLES.textColor);
	});

	test("a theme inside a theme lays over it", () => {
		withThemeVariables([{ textColor: "#aa0000", label: "#00aa00" }], () => {
			withThemeVariables([{ textColor: "#0000aa" }], () => {
				expect(COLOR_TEXT).toBe("#0000aa");
			});
			expect(COLOR_TEXT).toBe("#aa0000");
		});
	});

	test("a document's own theme variables come before the ones it is drawn with", () => {
		const document = (front: string) =>
			assertOk(parse(`${front}flowchart TD\n  a[Start] --> b[End]`));
		const themeVariables = { mainBkg: "#aa0000", lineColor: "#00aa00" };
		const plain = render(document(""), { themeVariables });
		expect(plain).toContain('fill="#aa0000"');
		expect(plain).toContain('stroke="#00aa00"');
		const own = render(
			document(
				'---\nconfig:\n  themeVariables:\n    mainBkg: "#002676"\n---\n',
			),
			{ themeVariables },
		);
		expect(own).toContain('fill="#002676"');
		expect(own).not.toContain("#aa0000");
		// What the document does not name stays the host's.
		expect(own).toContain('stroke="#00aa00"');
	});

	test("each document of a ui app is drawn in its own theme variables", () => {
		const screen = (name: string, route: string, ink: string) =>
			`---\nconfig:\n  themeVariables:\n    uiInk: "${ink}"\n---\nui\n  use "@hello10/diagrams/ui" Text\n  screen ${name} route=${route}\n    Text "${name}"\n  end\nend`;
		const app = assertOk(
			parseUiApp({
				documents: {
					"one::ui": screen("Home", "/", "#aa0000"),
					"two::ui": screen("Other", "/other", "#0000aa"),
				},
			}),
		);
		const svg = renderUiApp(app);
		// The flow overview comes first, in the lead document's variables;
		// each document's own frames come after it.
		const inks = (label: string) =>
			[
				...svg.matchAll(
					new RegExp(
						`<text [^>]*fill="(#[0-9a-f]+)"[^>]*>${label}</text>`,
						"g",
					),
				),
			].map((match) => match[1]);
		expect(inks("Home").at(-1)).toBe("#aa0000");
		expect(inks("Other").at(0)).toBe("#aa0000");
		expect(inks("Other").at(-1)).toBe("#0000aa");
	});
});

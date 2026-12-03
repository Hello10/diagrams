import { DEFAULT_THEME_VARIABLES, type ThemeVariables } from "./style.ts";
import { isCssColor } from "./styling.ts";
import type { ParseError } from "./types.ts";
import { readYaml } from "./yaml.ts";

/**
 * What a document says of itself before its diagram: Mermaid's front
 * matter (a `---` block holding a `title` and a `config`) and its
 * `%%{init: …}%%` directive, which holds the same `config` as JSON. Of the
 * config, the `themeVariables` are read; the rest is settings for
 * Mermaid's own renderer.
 */
export type DocumentSettings = {
	/** The source with the front matter blanked, not removed, so every
	 * line of the diagram keeps its number. */
	body: string;
	/** Where the front matter ends in the source, when there is one. */
	block?: number;
	title?: string;
	themeVariables?: Partial<ThemeVariables>;
	warnings: ParseError[];
};

const FRONT_MATTER =
	/^(\s*)---[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*---[ \t]*(?=\r?\n|$)/;

const INIT = /^\s*(?:init|initialize)\s*:([\s\S]*)$/i;

export function readDocumentSettings(source: string): DocumentSettings {
	const warnings: ParseError[] = [];
	const warn = (message: string, line: number, col: number) => {
		warnings.push({ message, line, col, severity: "warning" });
	};
	const themeVariables: Partial<ThemeVariables> = {};
	const settings: DocumentSettings = { body: source, warnings };

	const match = FRONT_MATTER.exec(source);
	if (match) {
		const before = (match[1] ?? "").split("\n").length;
		const yaml = readYaml(match[2] ?? "", before + 1);
		const title = yaml.value.title;
		if (
			(typeof title === "string" && title !== "") ||
			typeof title === "number" ||
			typeof title === "boolean"
		) {
			settings.title = String(title);
		}
		settings.block = match[0].length;
		settings.body =
			match[0].replace(/[^\n]/g, " ") + source.slice(match[0].length);

		// Only what could hold theme variables is worth a warning: the rest
		// of the config is Mermaid's.
		for (const problem of yaml.problems) {
			const [first, second] = problem.path;
			if (
				first === "config" &&
				(second ?? "themeVariables") === "themeVariables"
			) {
				warn(problem.message, problem.line, problem.col);
			}
		}
		const config = yaml.value.config;
		if (isRecord(config) && isRecord(config.themeVariables)) {
			const top = yaml.where.get("config.themeVariables");
			takeThemeVariables(
				config.themeVariables,
				themeVariables,
				(key) => {
					const at = yaml.where.get(`config.themeVariables.${key}`) ?? top;
					return [at?.line ?? 1, at?.col ?? 1];
				},
				warn,
			);
		}
	}

	// A directive's config is laid over the front matter's, as Mermaid's is.
	for (const directive of settings.body.matchAll(/%%\{([\s\S]*?)\}%%/g)) {
		const config = readInitDirective(directive[1] ?? "");
		if (!config || !isRecord(config.themeVariables)) continue;
		const upTo = settings.body.slice(0, directive.index).split("\n");
		const line = upTo.length;
		const col = (upTo.at(-1) ?? "").length + 1;
		takeThemeVariables(
			config.themeVariables,
			themeVariables,
			() => [line, col],
			warn,
		);
	}

	if (Object.keys(themeVariables).length > 0) {
		settings.themeVariables = themeVariables;
	}
	return settings;
}

/** The config an `init` directive holds, given what is written between
 * `%%{` and `}%%`. Mermaid takes it in single quotes as well as double. */
export function readInitDirective(
	written: string,
): Record<string, unknown> | undefined {
	const init = INIT.exec(written);
	if (!init?.[1]) return undefined;
	try {
		const config: unknown = JSON.parse(init[1].replace(/'/g, '"'));
		return isRecord(config) ? config : undefined;
	} catch {
		return undefined;
	}
}

/** A face is a list of font names: nothing that could end the attribute
 * or the style rule it is written into. */
const FACE = /^[\w ,.'-]+$/;

/** Put the theme variables `written` names into `into`. A name that is
 * none of ours is one of Mermaid's we do not draw with, and is passed
 * over; a value that cannot be drawn with is reported and left out. */
function takeThemeVariables(
	written: Record<string, unknown>,
	into: Partial<ThemeVariables>,
	where: (key: string) => [line: number, col: number],
	warn: (message: string, line: number, col: number) => void,
): void {
	const out = into as Record<string, string | string[]>;
	for (const [key, value] of Object.entries(written)) {
		if (!Object.hasOwn(DEFAULT_THEME_VARIABLES, key)) continue;
		const problem = (message: string) => warn(message, ...where(key));
		if (value === null || value === undefined) {
			problem(
				`themeVariables.${key} has no value. A colour that starts with # goes in quotes.`,
			);
		} else if (key === "series") {
			if (Array.isArray(value) && value.length > 0 && value.every(isColor)) {
				out[key] = value;
			} else {
				problem("themeVariables.series is a list of colours.");
			}
		} else if (key === "fontFamily" || key === "fontMono") {
			if (typeof value === "string" && FACE.test(value)) out[key] = value;
			else problem(`themeVariables.${key} is a list of font names.`);
		} else if (isColor(value)) {
			out[key] = value;
		} else {
			problem(
				`themeVariables.${key} is a colour, got ${JSON.stringify(value)}.`,
			);
		}
	}
}

function isColor(value: unknown): value is string {
	return typeof value === "string" && isCssColor(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `text`, a diagram's canonical source, with `themeVariables` written
 * into its front matter: the block the diagram already opens with, or one
 * of its own. */
export function withThemeVariablesWritten(
	text: string,
	themeVariables: Partial<ThemeVariables> | undefined,
): string {
	const given = themeVariables as Record<string, string | string[]> | undefined;
	// In the order the variables are declared, so the same theme is always
	// written the same way.
	const keys = Object.keys(DEFAULT_THEME_VARIABLES).filter(
		(key) => given?.[key] !== undefined,
	);
	if (!given || keys.length === 0) return text;
	const lines = ["config:", "  themeVariables:"];
	for (const key of keys) {
		const value = given[key] as string | string[];
		if (typeof value === "string") {
			lines.push(`    ${key}: ${JSON.stringify(value)}`);
		} else {
			lines.push(
				`    ${key}:`,
				...value.map((v) => `      - ${JSON.stringify(v)}`),
			);
		}
	}
	const block = FRONT_MATTER.exec(text);
	if (!block) return ["---", ...lines, "---", text].join("\n");
	const close = block[0].lastIndexOf("---");
	return `${text.slice(0, close)}${lines.join("\n")}\n${text.slice(close)}`;
}

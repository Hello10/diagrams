import { FONT_SIZE_BODY } from "./style.ts";
import { estimateTextWidth, svgEsc } from "./svg.ts";

/**
 * Label text as Mermaid writes it, for every diagram: entity codes, line
 * breaks, and the bold and italic runs of a markdown string
 * (`` "`**bold** and *italic*`" ``).
 */

/** How a label was written, when not as plain text. A markdown label
 * carries `**bold**`, `*italic*`, and line breaks. */
export type LabelType = "markdown";

/** Text read from source: what it says, and how it was written. */
export type Text = { text: string; type?: LabelType };

const NAMED_ENTITIES: Record<string, string> = {
	quot: '"',
	amp: "&",
	lt: "<",
	gt: ">",
	apos: "'",
	nbsp: "\u00a0",
	copy: "©",
	reg: "®",
	trade: "™",
	hearts: "♥",
	larr: "←",
	rarr: "→",
	uarr: "↑",
	darr: "↓",
	harr: "↔",
	hellip: "…",
	mdash: "—",
	ndash: "–",
	laquo: "«",
	raquo: "»",
	deg: "°",
	plusmn: "±",
	times: "×",
	divide: "÷",
	euro: "€",
	pound: "£",
	yen: "¥",
	cent: "¢",
	sect: "§",
	para: "¶",
	bull: "•",
	middot: "·",
	check: "✓",
	cross: "✗",
	infin: "∞",
	ne: "≠",
	le: "≤",
	ge: "≥",
};

/** `<br>` in any spelling. */
const BREAK = /<br\s*\/?>/gi;

/** Label text as it displays: `<br>` and `\n` become line breaks, and
 * entity codes (`#quot;`, `#9829;`) become their characters. */
export function decodeText(raw: string): string {
	return decodeEntities(raw.replace(BREAK, "\n").replace(/\\n/g, "\n"));
}

/** `decodeText` for the diagrams where Mermaid draws a backslash-n as the
 * two characters it is: only `<br>` becomes a line break. */
export function decodeMarkup(raw: string): string {
	return decodeEntities(raw.replace(BREAK, "\n"));
}

/** Entity codes as their characters. A code that names no character stays
 * as it is written. */
function decodeEntities(text: string): string {
	return text.replace(/#(\w+);/g, (whole, code: string) => {
		if (!/^\d+$/.test(code)) return NAMED_ENTITIES[code] ?? whole;
		const point = Number(code);
		return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
	});
}

/** `"string"` or `` "`markdown`" `` starting at `at` in `src`, which may
 * span lines: its text, and the offset just past it. Undefined when
 * neither starts there or it never closes. */
export function readQuoted(
	src: string,
	at: number,
): { text: Text; end: number } | undefined {
	const lines = (raw: string) =>
		raw
			.split("\n")
			.map((line) => line.trim())
			.join("\n");
	if (src.startsWith('"`', at)) {
		const close = src.indexOf('`"', at + 2);
		if (close === -1) return undefined;
		return {
			text: { text: lines(src.slice(at + 2, close)).trim(), type: "markdown" },
			end: close + 2,
		};
	}
	if (src[at] === '"') {
		const close = src.indexOf('"', at + 1);
		if (close === -1) return undefined;
		return {
			text: { text: decodeText(lines(src.slice(at + 1, close))) },
			end: close + 1,
		};
	}
	return undefined;
}

export type TextRun = { text: string; bold?: boolean; italic?: boolean };
export type TextLine = TextRun[];

/** Distance between the baselines of two lines of a label. */
export const LABEL_LINE_HEIGHT = 15;

/** Font Awesome references (`fa:fa-user`): there is no icon font to draw
 * them with, so they are left out of the text. */
const ICON_REF = /\bfa[bsrldk]?:fa-[\w-]+[ \t]*/g;

/** A label as lines of runs. */
export function labelLines(label: string, type?: LabelType): TextLine[] {
	const text = label.replace(ICON_REF, "");
	return text.split("\n").map((line) => {
		const trimmed = line.trim();
		return type === "markdown" ? markdownRuns(trimmed) : [{ text: trimmed }];
	});
}

/** A label on one line with its markdown markers gone: for places that
 * draw plain text only. */
export function plainLabel(label: string, type?: LabelType): string {
	return labelLines(label, type)
		.map((line) => line.map((run) => run.text).join(""))
		.filter(Boolean)
		.join(" ");
}

export function linesWidth(
	lines: TextLine[],
	fontSize: number = FONT_SIZE_BODY,
): number {
	let width = 0;
	for (const line of lines) {
		let w = 0;
		for (const run of line) {
			w += estimateTextWidth(run.text, fontSize) * (run.bold ? 1.06 : 1);
		}
		width = Math.max(width, w);
	}
	return width;
}

export function linesHeight(lines: TextLine[]): number {
	return Math.max(1, lines.length) * LABEL_LINE_HEIGHT;
}

/** `<text>` centred on (`cx`, `cy`). A single plain line is one bare
 * `<text>`; anything more gets a `<tspan>` per line and per styled run. */
export function renderLines(
	lines: TextLine[],
	cx: number,
	cy: number,
	attrs = "",
): string {
	const single = lines.length === 1 ? lines[0] : undefined;
	const plain = single?.length === 1 && !single[0]?.bold && !single[0]?.italic;
	if (single && plain) {
		return `<text x="${cx}" y="${cy + 4}" text-anchor="middle"${attrs}>${svgEsc(single[0]?.text ?? "")}</text>`;
	}
	const first = cy + 4 - ((lines.length - 1) * LABEL_LINE_HEIGHT) / 2;
	const spans = lines.map((line, i) => {
		const runs = line
			.map((run) => {
				const style = `${run.bold ? ' font-weight="bold"' : ""}${run.italic ? ' font-style="italic"' : ""}`;
				return style
					? `<tspan${style}>${svgEsc(run.text)}</tspan>`
					: svgEsc(run.text);
			})
			.join("");
		return `<tspan x="${cx}" y="${first + i * LABEL_LINE_HEIGHT}">${runs}</tspan>`;
	});
	return `<text x="${cx}" y="${first}" text-anchor="middle"${attrs}>${spans.join("")}</text>`;
}

/** `**bold**`, `*italic*`, and `_italic_` as runs. A marker with no partner
 * stays as text. */
function markdownRuns(line: string): TextRun[] {
	const runs: TextRun[] = [];
	const pattern = /\*\*(.+?)\*\*|\*(.+?)\*|(?<![\w])_(.+?)_(?![\w])/g;
	let last = 0;
	for (let m = pattern.exec(line); m; m = pattern.exec(line)) {
		if (m.index > last) runs.push({ text: line.slice(last, m.index) });
		if (m[1] !== undefined) runs.push({ text: m[1], bold: true });
		else runs.push({ text: m[2] ?? m[3] ?? "", italic: true });
		last = m.index + m[0].length;
	}
	if (last < line.length || runs.length === 0) {
		runs.push({ text: line.slice(last) });
	}
	return runs;
}

/** `text` broken at spaces so that no line is wider than `maxWidth`. Lines
 * already broken stay broken; a word wider than the limit keeps its line. */
export function wrapLabel(
	text: string,
	maxWidth: number,
	fontSize: number = FONT_SIZE_BODY,
): string {
	const out: string[] = [];
	for (const line of text.split("\n")) {
		let current = "";
		for (const word of line.split(/\s+/).filter(Boolean)) {
			const next = current ? `${current} ${word}` : word;
			if (current && estimateTextWidth(next, fontSize) > maxWidth) {
				out.push(current);
				current = word;
			} else {
				current = next;
			}
		}
		out.push(current);
	}
	return out.join("\n");
}

/** Text as it is written inside a quoted string, so that `decodeText`
 * gives it back: `"` and `#` as entity codes, and a line break as `<br/>`. */
export function encodeText(text: string): string {
	return text
		.replace(/#/g, "#35;")
		.replace(/"/g, "#quot;")
		.replace(/\n/g, "<br/>");
}

/** The front matter that gives a diagram its title, as source lines. A
 * title in quotes of its own is quoted again, so the reader's unquoting
 * gives it back. */
export function titleFrontMatter(title: string): string[] {
	const quoted = /^(".*"|'.*')$/.test(title);
	return ["---", `title: ${quoted ? `"${title}"` : title}`, "---"];
}

/** `accTitle` and `accDescr` as source lines, each indented by `indent`.
 * A description of several lines goes in the block form. */
export function accessibilitySource(
	ast: { accTitle?: string; accDescr?: string },
	indent = "  ",
): string[] {
	const lines: string[] = [];
	if (ast.accTitle) lines.push(`${indent}accTitle: ${ast.accTitle}`);
	if (ast.accDescr?.includes("\n")) {
		lines.push(
			`${indent}accDescr {`,
			...ast.accDescr.split("\n").map((line) => `${indent}  ${line}`),
			`${indent}}`,
		);
	} else if (ast.accDescr) {
		lines.push(`${indent}accDescr: ${ast.accDescr}`);
	}
	return lines;
}

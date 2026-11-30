import { FONT_SIZE_BODY } from "../../style.ts";
import { estimateTextWidth, svgEsc } from "../../svg.ts";
import type { FlowLabelType } from "./flowchartTypes.ts";

/**
 * Label text for flowcharts: line breaks, and the bold and italic runs of a
 * markdown string (`` "`**bold** and *italic*`" ``).
 */

export type TextRun = { text: string; bold?: boolean; italic?: boolean };
export type TextLine = TextRun[];

/** Distance between the baselines of two lines of a label. */
export const LABEL_LINE_HEIGHT = 15;

/** Font Awesome references (`fa:fa-user`): there is no icon font to draw
 * them with, so they are left out of the text. */
const ICON_REF = /\bfa[bsrldk]?:fa-[\w-]+[ \t]*/g;

/** A label as lines of runs. */
export function labelLines(label: string, type?: FlowLabelType): TextLine[] {
	const text = label.replace(ICON_REF, "");
	return text.split("\n").map((line) => {
		const trimmed = line.trim();
		return type === "markdown" ? markdownRuns(trimmed) : [{ text: trimmed }];
	});
}

/** A label on one line with its markdown markers gone: for places that
 * draw plain text only. */
export function plainLabel(label: string, type?: FlowLabelType): string {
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

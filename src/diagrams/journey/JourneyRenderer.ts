import { DiagramRenderer } from "../../DiagramRenderer.ts";
import { tenths } from "../../numbers.ts";
import {
	COLOR_CHROME_LIGHT,
	COLOR_COMPOUND_HEADER_FILL,
	COLOR_EDGE_DASHED,
	COLOR_NODE_FILL,
	COLOR_NODE_STROKE,
	COLOR_TEXT,
	COLOR_TEXT_DIM,
	FONT_SIZE_LABEL,
	FONT_SIZE_TITLE,
	PADDING_OUTER,
	RADIUS_COMPOUND,
	RADIUS_NODE,
	STROKE_BOLD,
	STROKE_EMPHASIZED,
	seriesColor,
} from "../../style.ts";
import { readableOn } from "../../styling.ts";
import {
	edgeLabel,
	estimateTextWidth,
	renderCompoundFrame,
	renderTitle,
	svgEsc,
} from "../../svg.ts";
import {
	accessibilitySource,
	LABEL_LINE_HEIGHT,
	labelLines,
	linesWidth,
	renderLines,
	type TextLine,
	wrapLabel,
} from "../../text.ts";
import type {
	JourneyDiagramAST,
	JourneySection,
	JourneyTask,
} from "./journeyTypes.ts";

// ─── Layout constants (diagram-specific) ────────────────────────────────────

/** The narrowest a task box is: names wrap to it. */
const TASK_WIDTH = 120;
const TASK_GAP = 16;
/** Between a task box's edge and what it holds. */
const TASK_PAD = 10;

/** Between a section's frame and its tasks, on every side. */
const BAND_PAD = 14;
const BAND_GAP = 18;
const HEADER_HEIGHT = 28;

/** An actor's dot, on a task and in the legend. */
const DOT_R = 7;
const DOT_GAP = 4;
const DOT_FONT_SIZE = 9;
/** From the last line of a task's name down to its first row of dots. */
const DOTS_TOP = 6;

const LEGEND_ROW = 22;
/** Between two entries of the legend, and between a dot and its name. */
const LEGEND_GAP = 20;
const LEGEND_NAME_GAP = 6;
/** The legend wraps to the sections' width, and to no less than this. */
const LEGEND_MIN_WIDTH = 240;
/** Between the legend and the sections under it. */
const LEGEND_BOTTOM = 12;

const SCORES = [5, 4, 3, 2, 1];
/** Between the lines of two whole scores. */
const SCORE_STEP = 30;
/** From the task boxes down to the top of a face at the best score. */
const SCORE_TOP = 20;
const FACE_R = 12;
/** From a face down to the baseline of the score written under it. */
const SCORE_LABEL = 14;
/** How far the mouth of a face at the best or the worst score bends. */
const MOUTH_BEND = 7;

/** A task as it is drawn: its name in lines, and the centre of its column. */
type Column = { task: JourneyTask; name: TextLine[]; cx: number };

/** A section as it is drawn: a frame around its tasks' columns. */
type Band = { name?: TextLine[]; x: number; width: number; columns: Column[] };

type LegendEntry = { actor: string; width: number };

export class JourneyRenderer extends DiagramRenderer<JourneyDiagramAST> {
	protected readonly width: number;
	protected readonly height: number;

	/** Everyone a task names, in the order Mermaid gives them their
	 * colours: sorted by name. */
	private readonly actors: string[];
	private readonly bands: Band[];
	private readonly legend: LegendEntry[][];

	private readonly taskWidth: number;
	private readonly taskHeight: number;
	/** Height of the names in the task boxes, the tallest of them. */
	private readonly nameHeight: number;
	private readonly dotsPerRow: number;
	/** Height of the strip a named section's name is in; 0 when no section
	 * has a name. */
	private readonly headerHeight: number;
	private readonly bandTop: number;
	private readonly bandBottom: number;
	private readonly taskTop: number;

	constructor(ast: JourneyDiagramAST) {
		super(ast);
		const tasks = ast.sections.flatMap((section) => section.tasks);
		this.actors = [...new Set(tasks.flatMap((task) => task.actors))].sort();

		// Every task box is the same size. A name wraps to the narrowest
		// box, and a word too wide for that widens them all.
		const names = new Map(
			tasks.map((task) => [
				task,
				labelLines(wrapLabel(task.name, TASK_WIDTH - 2 * TASK_PAD)),
			]),
		);
		const lines = [...names.values()];
		this.taskWidth = Math.max(
			TASK_WIDTH,
			Math.ceil(Math.max(0, ...lines.map((name) => linesWidth(name)))) +
				2 * TASK_PAD,
		);
		this.nameHeight =
			Math.max(1, ...lines.map((name) => name.length)) * LABEL_LINE_HEIGHT;
		const dotPitch = 2 * DOT_R + DOT_GAP;
		this.dotsPerRow = Math.floor(
			(this.taskWidth - 2 * TASK_PAD + DOT_GAP) / dotPitch,
		);
		const dotRows = Math.max(
			0,
			...tasks.map((task) => Math.ceil(task.actors.length / this.dotsPerRow)),
		);
		this.taskHeight =
			2 * TASK_PAD +
			this.nameHeight +
			(dotRows > 0 ? DOTS_TOP + dotRows * dotPitch - DOT_GAP : 0);

		// A section is as wide as its tasks, or as one task when it has
		// none, and no narrower than a word of its name.
		const sized = ast.sections.map((section) => {
			const slots = Math.max(1, section.tasks.length);
			const inner = slots * this.taskWidth + (slots - 1) * TASK_GAP;
			const name =
				section.name === undefined
					? undefined
					: labelLines(wrapLabel(section.name, inner));
			const width =
				Math.max(inner, name ? Math.ceil(linesWidth(name)) : 0) + 2 * BAND_PAD;
			return { section, name, inner, width };
		});
		const bandsWidth =
			sized.reduce((sum, band) => sum + band.width, 0) +
			Math.max(0, sized.length - 1) * BAND_GAP;

		const titleWidth = estimateTextWidth(ast.title ?? "", FONT_SIZE_TITLE);
		this.legend = legendRows(
			this.actors,
			Math.max(bandsWidth, titleWidth, LEGEND_MIN_WIDTH),
		);
		const content = Math.ceil(
			Math.max(bandsWidth, titleWidth, ...this.legend.map(rowWidth)),
		);
		this.width = content + 2 * PADDING_OUTER;

		// The sections stand side by side, centred under the title.
		let x = PADDING_OUTER + Math.round((content - bandsWidth) / 2);
		this.bands = sized.map(({ section, name, inner, width }) => {
			const first = x + (width - inner) / 2 + this.taskWidth / 2;
			const columns = section.tasks.map((task, i) => ({
				task,
				name: names.get(task) ?? [],
				cx: first + i * (this.taskWidth + TASK_GAP),
			}));
			const band = { name, x, width, columns };
			x += width + BAND_GAP;
			return band;
		});

		const headerLines = Math.max(
			0,
			...this.bands.map((band) => band.name?.length ?? 0),
		);
		this.headerHeight =
			headerLines > 0
				? Math.max(HEADER_HEIGHT, headerLines * LABEL_LINE_HEIGHT + 12)
				: 0;
		const top = this.topOffset();
		this.bandTop =
			top +
			(this.legend.length > 0
				? this.legend.length * LEGEND_ROW + LEGEND_BOTTOM
				: 0);
		this.taskTop = this.bandTop + this.headerHeight + BAND_PAD;
		this.bandBottom = this.scoreY(1) + FACE_R + SCORE_LABEL + BAND_PAD;
		this.height =
			this.bands.length > 0 ? this.bandBottom + PADDING_OUTER : this.bandTop;
	}

	/** Where a score is on the scale every section shares: 5 at the top. */
	private scoreY(score: number): number {
		const best = this.taskTop + this.taskHeight + SCORE_TOP + FACE_R;
		return best + (5 - score) * SCORE_STEP;
	}

	protected renderBody(): string {
		const columns = this.bands.flatMap((band) => band.columns);
		return [
			renderTitle(this.titleText(), this.width / 2, PADDING_OUTER - 12),
			...this.renderLegend(),
			...this.bands.map((band) => this.renderBand(band)),
			...this.renderScale(),
			this.renderCourse(columns),
			...columns.map((column) => this.renderTask(column)),
			...columns.map((column) => this.renderScore(column)),
		]
			.filter(Boolean)
			.join("\n");
	}

	/** Who each colour is: a dot and a name for every actor, in rows
	 * centred over the sections. */
	private renderLegend(): string[] {
		return this.legend.flatMap((row, i) => {
			const cy = this.topOffset() + i * LEGEND_ROW + LEGEND_ROW / 2;
			let x = (this.width - rowWidth(row)) / 2;
			return row.map((entry) => {
				const dot = this.renderDot(entry.actor, x + DOT_R, cy);
				const name = `<text x="${tenths(x + 2 * DOT_R + LEGEND_NAME_GAP)}" y="${cy + 4}" fill="${COLOR_TEXT}">${svgEsc(entry.actor)}</text>`;
				x += entry.width + LEGEND_GAP;
				return dot + name;
			});
		});
	}

	/** An actor's dot: their colour, with their initial on it, so that two
	 * actors are told apart by more than colour. */
	private renderDot(actor: string, cx: number, cy: number): string {
		const fill = seriesColor(this.actors.indexOf(actor));
		const first = actor.codePointAt(0);
		const initial =
			first === undefined ? "" : String.fromCodePoint(first).toUpperCase();
		return [
			`<g><title>${svgEsc(actor)}</title>`,
			`<circle cx="${tenths(cx)}" cy="${cy}" r="${DOT_R}" fill="${fill}"/>`,
			`<text x="${tenths(cx)}" y="${cy + 3}" text-anchor="middle" font-size="${DOT_FONT_SIZE}" font-weight="bold" fill="${readableOn(fill)}">${svgEsc(initial)}</text>`,
			"</g>",
		].join("");
	}

	/** A section's frame, with its name in a strip across the top. Tasks
	 * that come before any section stand in a frame with no strip. */
	private renderBand(band: Band): string {
		const { x, width, name } = band;
		if (!name) {
			const y = this.bandTop + this.headerHeight;
			return `<rect x="${x}" y="${y}" width="${width}" height="${this.bandBottom - y}" rx="${RADIUS_COMPOUND}" ry="${RADIUS_COMPOUND}" fill="${COLOR_NODE_FILL}" stroke="${COLOR_COMPOUND_HEADER_FILL}" stroke-width="${STROKE_EMPHASIZED}"/>`;
		}
		// A name on one line is the frame's own label; one on several is
		// drawn over a frame with none.
		const [only] = name.length === 1 ? name : [];
		const frame = renderCompoundFrame({
			x,
			y: this.bandTop,
			width,
			height: this.bandBottom - this.bandTop,
			headerHeight: this.headerHeight,
			label: only ? only.map((run) => run.text).join("") : "",
		});
		if (only) return frame;
		return (
			frame +
			renderLines(
				name,
				x + width / 2,
				this.bandTop + this.headerHeight / 2,
				' fill="white" font-weight="600"',
			)
		);
	}

	/** The scale: a line across every section at each whole score, with
	 * the score written at its left end. */
	private renderScale(): string[] {
		const first = this.bands[0];
		if (!first) return [];
		return SCORES.flatMap((score) => {
			const y = this.scoreY(score);
			return [
				edgeLabel(first.x - 8, y + 4, String(score), "end", COLOR_TEXT_DIM),
				...this.bands.map(
					(band) =>
						`<line x1="${band.x + 1}" y1="${y}" x2="${band.x + band.width - 1}" y2="${y}" stroke="${COLOR_CHROME_LIGHT}" stroke-width="1"/>`,
				),
			];
		});
	}

	/** The course of the journey: one line through every task's score. */
	private renderCourse(columns: Column[]): string {
		if (columns.length < 2) return "";
		const d = columns
			.map(
				({ task, cx }, i) =>
					`${i === 0 ? "M" : "L"} ${tenths(cx)} ${tenths(this.scoreY(task.score))}`,
			)
			.join(" ");
		return `<path d="${d}" fill="none" stroke="${COLOR_EDGE_DASHED}" stroke-width="${STROKE_EMPHASIZED}"/>`;
	}

	/** A task: its name in a box, and under the name a dot for each actor
	 * who takes part. */
	private renderTask({ task, name, cx }: Column): string {
		const top = this.taskTop;
		const parts = [
			`<rect x="${tenths(cx - this.taskWidth / 2)}" y="${top}" width="${this.taskWidth}" height="${this.taskHeight}" rx="${RADIUS_NODE}" ry="${RADIUS_NODE}" fill="${COLOR_NODE_FILL}" stroke="${COLOR_NODE_STROKE}" stroke-width="${STROKE_BOLD}"/>`,
			renderLines(
				name,
				cx,
				top + TASK_PAD + this.nameHeight / 2,
				` fill="${COLOR_TEXT}"`,
			),
		];
		const pitch = 2 * DOT_R + DOT_GAP;
		for (let from = 0; from < task.actors.length; from += this.dotsPerRow) {
			const row = task.actors.slice(from, from + this.dotsPerRow);
			const cy =
				top +
				TASK_PAD +
				this.nameHeight +
				DOTS_TOP +
				DOT_R +
				(from / this.dotsPerRow) * pitch;
			const left = cx - ((row.length - 1) * pitch) / 2;
			row.forEach((actor, i) => {
				parts.push(this.renderDot(actor, left + i * pitch, cy));
			});
		}
		return parts.join("");
	}

	/** A task's score, three ways: how high its face stands on the scale,
	 * how far the face's mouth bends up or down, and the number under it. */
	private renderScore({ task, cx }: Column): string {
		const { score } = task;
		const cy = this.scoreY(score);
		const bend = ((score - 3) / 2) * MOUTH_BEND;
		const mouth = cy + 5 - bend / 4;
		const eye = (dx: number) =>
			`<circle cx="${tenths(cx + dx)}" cy="${tenths(cy - 3.5)}" r="1.4" fill="${COLOR_TEXT}"/>`;
		return [
			`<line x1="${tenths(cx)}" y1="${this.taskTop + this.taskHeight}" x2="${tenths(cx)}" y2="${tenths(cy - FACE_R)}" stroke="${COLOR_EDGE_DASHED}" stroke-width="1" stroke-dasharray="3 3"/>`,
			`<circle cx="${tenths(cx)}" cy="${tenths(cy)}" r="${FACE_R}" fill="${COLOR_NODE_FILL}" stroke="${COLOR_NODE_STROKE}" stroke-width="${STROKE_BOLD}"/>`,
			eye(-4),
			eye(4),
			`<path d="M ${tenths(cx - 5)} ${tenths(mouth)} Q ${tenths(cx)} ${tenths(mouth + bend)} ${tenths(cx + 5)} ${tenths(mouth)}" fill="none" stroke="${COLOR_TEXT}" stroke-width="1.4" stroke-linecap="round"/>`,
			`<text x="${tenths(cx)}" y="${tenths(cy + FACE_R + SCORE_LABEL)}" text-anchor="middle" font-size="${FONT_SIZE_LABEL}" font-weight="bold" fill="${COLOR_TEXT}">${score}</text>`,
		].join("");
	}

	toPlaintext(): string {
		const ast = this.ast;
		const lines = ["journey"];
		if (ast.title) lines.push(`  title ${written(ast.title)}`);
		lines.push(...accessibilitySource(ast));
		for (const section of ast.sections) {
			lines.push(...sectionSource(section));
		}
		return lines.join("\n");
	}
}

// ─── Legend ──────────────────────────────────────────────────────────────────

/** The legend's entries in rows no wider than `width`, an entry wider than
 * that on a row of its own. */
function legendRows(actors: string[], width: number): LegendEntry[][] {
	const rows: LegendEntry[][] = [];
	for (const actor of actors) {
		const entry = {
			actor,
			width: 2 * DOT_R + LEGEND_NAME_GAP + estimateTextWidth(actor),
		};
		const row = rows.at(-1);
		if (row && rowWidth(row) + LEGEND_GAP + entry.width <= width) {
			row.push(entry);
		} else {
			rows.push([entry]);
		}
	}
	return rows;
}

function rowWidth(row: LegendEntry[]): number {
	return (
		row.reduce((sum, entry) => sum + entry.width, 0) +
		(row.length - 1) * LEGEND_GAP
	);
}

// ─── Source ──────────────────────────────────────────────────────────────────

/** A section as source: its header, when it has a name, and its tasks. */
function sectionSource(section: JourneySection): string[] {
	const named = section.name !== undefined;
	const lines = named ? [`  section ${written(section.name ?? "", ":")}`] : [];
	for (const task of section.tasks) {
		const actors = task.actors.map((actor) => written(actor, ":,")).join(", ");
		lines.push(
			`${named ? "    " : "  "}${taskName(task.name)}: ${task.score}${actors ? `: ${actors}` : ""}`,
		);
	}
	return lines;
}

/** How each character that cannot be written as itself is written. */
const WRITTEN: Record<string, string> = {
	"#": "#35;",
	";": "#59;",
	":": "#58;",
	",": "#44;",
	"<": "#lt;",
	"\n": "<br/>",
};

/** Text as source that reads back as `text`. A `#` would start a comment
 * and a `;` is no part of a journey, so both are written as entity codes,
 * as is each character of `ends`, which would end the text where it goes;
 * a line break is written `<br/>`, and a `<br>` that is text is not one. */
function written(text: string, ends = ""): string {
	return text.replace(/[#;:,\n]|<(?=br\s*\/?>)/gi, (found) =>
		(found === ":" || found === ",") && !ends.includes(found)
			? found
			: (WRITTEN[found] ?? found),
	);
}

/** What Mermaid's lexer reads, where a statement starts, as something
 * other than a task's name. */
const NOT_A_NAME = /^(?:journey(?!\w)|title\s|section\s|accDescr\s*\{|%%)/i;

/** A task's name as source. One that would read as another statement has
 * its first character written as an entity code. */
function taskName(name: string): string {
	const text = written(name, ":");
	return NOT_A_NAME.test(text)
		? `#${text.codePointAt(0)};${text.slice(1)}`
		: text;
}

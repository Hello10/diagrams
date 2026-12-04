import type { RenderDiagnostics } from "../../diagnostics.ts";
import { DiagramRenderer } from "../../DiagramRenderer.ts";
import {
	COLOR_EDGE_DASHED,
	COLOR_SUBDUED,
	COLOR_TEXT,
	FONT_MONO,
	FONT_SIZE_BODY,
	FONT_SIZE_TITLE,
	PADDING_OUTER,
	STROKE_DEFAULT,
} from "../../style.ts";
import {
	estimateTextWidth,
	proseWidth,
	renderTitle,
	svgEsc,
} from "../../svg.ts";
import { titleFrontMatter } from "../../text.ts";
import {
	type FileTreeAST,
	type FileTreeEntry,
	isDirectory,
} from "./fileTreeTypes.ts";

/** The height of one entry's row. */
const ROW = 22;
/** How far in each level sits from the one above it. */
const INDENT = 22;
/** Where a directory's guide line runs, in from the start of its name. */
const GUIDE_INSET = 5;
/** Between the end of a branch line and the name it reaches. */
const BRANCH_GAP = 5;
/** Between the widest name and the descriptions. */
const DESCRIPTION_GAP = 28;
/** From the middle of a row down to its text's baseline. */
const BASELINE = 4;

type Row = {
	entry: FileTreeEntry;
	/** The row of the directory that holds it. */
	parent?: Row;
	level: number;
	x: number;
	/** The middle of the row. */
	y: number;
	nameWidth: number;
};

/**
 * Draws a file tree: one row to an entry, each level set in from the one
 * above, a guide line down from a directory with a branch to each entry
 * it holds, and the descriptions in a column of their own.
 */
export class FileTreeRenderer extends DiagramRenderer<FileTreeAST> {
	protected readonly width: number;
	protected readonly height: number;
	private readonly rows: Row[] = [];
	private readonly descriptionX: number;

	constructor(ast: FileTreeAST) {
		super(ast);
		this.place(ast.entries, 0);
		const namesRight = Math.max(
			PADDING_OUTER,
			...this.rows.map((row) => row.x + row.nameWidth),
		);
		this.descriptionX = namesRight + DESCRIPTION_GAP;
		const right = Math.max(
			namesRight,
			...this.rows.map((row) =>
				row.entry.description === undefined
					? 0
					: this.descriptionX + proseWidth(row.entry.description),
			),
			PADDING_OUTER +
				(ast.title ? estimateTextWidth(ast.title, FONT_SIZE_TITLE) : 0),
		);
		this.width = Math.ceil(right + PADDING_OUTER);
		this.height = this.topOffset() + this.rows.length * ROW + PADDING_OUTER;
	}

	/** Give each entry its row, a directory's entries straight after it. */
	private place(entries: FileTreeEntry[], level: number, parent?: Row): void {
		for (const entry of entries) {
			const row: Row = {
				entry,
				parent,
				level,
				x: PADDING_OUTER + level * INDENT,
				y: this.topOffset() + this.rows.length * ROW + ROW / 2,
				nameWidth: estimateTextWidth(entry.name),
			};
			this.rows.push(row);
			this.place(entry.children, level + 1, row);
		}
	}

	/** The guide line down from each directory and the branch to each
	 * entry it holds, as the segments of one line. */
	private guides(): Array<{ directory: Row; d: string; rows: Row[] }> {
		const held = new Map<Row, Row[]>();
		for (const row of this.rows) {
			if (!row.parent) continue;
			held.set(row.parent, [...(held.get(row.parent) ?? []), row]);
		}
		return [...held].map(([directory, rows]) => {
			const x = directory.x + GUIDE_INSET;
			const last = rows.at(-1) as Row;
			return {
				directory,
				rows,
				d: [
					`M${x} ${directory.y + ROW / 2 - 2}V${last.y}`,
					...rows.map((row) => `M${x} ${row.y}H${row.x - BRANCH_GAP}`),
				].join(""),
			};
		});
	}

	protected renderBody(): string {
		const parts: string[] = [];
		parts.push(
			renderTitle(this.titleText(), this.width / 2, PADDING_OUTER - 12),
		);
		for (const guide of this.guides()) {
			parts.push(
				`<path d="${guide.d}" fill="none" stroke="${COLOR_EDGE_DASHED}" stroke-width="${STROKE_DEFAULT}"/>`,
			);
		}
		for (const row of this.rows) {
			const { entry } = row;
			const weight = isDirectory(entry) ? ' font-weight="bold"' : "";
			parts.push(
				`<text x="${row.x}" y="${row.y + BASELINE}" style="font-family:${FONT_MONO}"${weight} fill="${COLOR_TEXT}">${svgEsc(entry.name)}</text>`,
			);
			if (entry.description !== undefined) {
				parts.push(
					`<text x="${this.descriptionX}" y="${row.y + BASELINE}" fill="${COLOR_SUBDUED}">${svgEsc(entry.description)}</text>`,
				);
			}
		}
		return parts.filter(Boolean).join("\n");
	}

	/** What is drawn, as geometry: each name and description as a label,
	 * each guide and branch as a segment. */
	diagnostics(): RenderDiagnostics {
		const text = (x: number, y: number, w: number) => ({
			x,
			y: y - FONT_SIZE_BODY / 2,
			w,
			h: FONT_SIZE_BODY,
		});
		return {
			boxes: [],
			markers: [],
			labels: this.rows.flatMap((row) => [
				{ text: row.entry.name, rect: text(row.x, row.y, row.nameWidth) },
				...(row.entry.description === undefined
					? []
					: [
							{
								text: row.entry.description,
								rect: text(
									this.descriptionX,
									row.y,
									proseWidth(row.entry.description),
								),
							},
						]),
			]),
			segments: this.guides().flatMap(({ directory, rows }) => {
				const x = directory.x + GUIDE_INSET;
				const edge = `guide:${directory.entry.name}@${directory.y}`;
				return [
					{
						edge,
						ends: [],
						a: { x, y: directory.y + ROW / 2 - 2 },
						b: { x, y: (rows.at(-1) as Row).y },
					},
					...rows.map((row) => ({
						edge,
						ends: [],
						a: { x, y: row.y },
						b: { x: row.x - BRANCH_GAP, y: row.y },
					})),
				];
			}),
		};
	}

	toPlaintext(): string {
		const lines: Array<{ entry: string; description?: string }> = [];
		const write = (entries: FileTreeEntry[], level: number) => {
			for (const entry of entries) {
				lines.push({
					entry: "  ".repeat(level) + entry.name,
					description: entry.description,
				});
				write(entry.children, level + 1);
			}
		};
		write(this.ast.entries, 0);
		// The descriptions start in one column, two spaces past the longest entry.
		const column = Math.max(0, ...lines.map((line) => line.entry.length)) + 2;
		return [
			...(this.ast.title ? titleFrontMatter(this.ast.title) : []),
			"filetree",
			...lines.map((line) =>
				line.description === undefined
					? line.entry
					: `${line.entry.padEnd(column)}# ${line.description}`,
			),
		].join("\n");
	}
}

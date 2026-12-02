import type { RenderDiagnostics } from "../../diagnostics.ts";
import { DiagramRenderer } from "../../DiagramRenderer.ts";
import type { Rect } from "../../geometry.ts";
import { tenths } from "../../numbers.ts";
import {
	COLOR_SUBDUED,
	COLOR_TEXT,
	FONT_SIZE_BODY,
	FONT_SIZE_LABEL,
	FONT_SIZE_TITLE,
	PADDING_OUTER,
	seriesColor,
} from "../../style.ts";
import { estimateTextWidth, renderTitle, svgEsc } from "../../svg.ts";
import { LABEL_LINE_HEIGHT, titleFrontMatter } from "../../text.ts";
import {
	layoutSankey,
	type SankeyBand,
	type SankeyLayout,
	type SankeyNodeBox,
} from "./sankeyLayout.ts";
import type { SankeyAST } from "./sankeyTypes.ts";

// ─── Layout constants (diagram-specific) ────────────────────────────────────

const NODE_WIDTH = 12;
/** Between a node and its label, and between the name and the total. */
const LABEL_GAP = 6;
/** Clear space past the end of a label, before whatever comes next. */
const LABEL_CLEARANCE = 10;
/** The least distance between two columns: room for a band to bend. */
const MIN_COLUMN_GAP = 110;
/** How solid a band is. Bands cross, and what is under one shows through. */
const BAND_OPACITY = 0.38;
/** The thinnest a band or a node is drawn, so that a small value can be
 * seen. */
const HAIRLINE = 1;

/** A node's label: its name and its total, on one line beside it. */
interface Label {
	name: string;
	total: string;
	/** Where the text is anchored, and on which side of that it runs. */
	x: number;
	anchor: "start" | "end";
	baseline: number;
	/** The room the text takes. */
	rect: Rect;
}

export class SankeyRenderer extends DiagramRenderer<SankeyAST> {
	private readonly layout: SankeyLayout;
	/** The left edge of each column. */
	private readonly columnX: number[];
	private readonly labels: Map<SankeyNodeBox, Label>;
	/** The width of the columns, and how far in they start: a title wider
	 * than the columns has them centred under it. */
	private readonly bodyWidth: number;
	private readonly inset: number;
	protected readonly width: number;
	protected readonly height: number;

	constructor(ast: SankeyAST) {
		super(ast);
		this.layout = layoutSankey(ast.links);
		this.columnX = this.placeColumns();
		this.labels = new Map(
			this.layout.nodes.map((node) => [node, this.labelOf(node)]),
		);
		const last = this.columnX[this.columnX.length - 1];
		this.bodyWidth = last === undefined ? 0 : last + NODE_WIDTH;
		const titleWidth = estimateTextWidth(
			this.titleText() ?? "",
			FONT_SIZE_TITLE,
		);
		this.inset = Math.max(0, Math.ceil((titleWidth - this.bodyWidth) / 2));
		this.width = Math.ceil(this.bodyWidth + (this.inset + PADDING_OUTER) * 2);
		this.height = Math.ceil(
			this.layout.height + this.topOffset() + PADDING_OUTER,
		);
	}

	// ─── Across the page ─────────────────────────────────────────────────────

	/** A label reads to the right of its node, over the bands that leave
	 * it. A node in the last column has nothing to its right, so its label
	 * reads to the left. */
	private labelsLeft(node: SankeyNodeBox): boolean {
		return node.column === this.layout.columns.length - 1;
	}

	/** The x of each column. Two columns stand as far apart as the labels
	 * between them need: every label ends short of the next column, and
	 * where a label from either side sits at one height the two fit end to
	 * end. */
	private placeColumns(): number[] {
		const { columns } = this.layout;
		const xs: number[] = [];
		let x = 0;
		for (const [c, column] of columns.entries()) {
			xs.push(x);
			const next = columns[c + 1];
			if (!next) break;
			const facing = next.filter((node) => this.labelsLeft(node));
			let gap = MIN_COLUMN_GAP;
			for (const node of [...column, ...facing]) {
				gap = Math.max(gap, labelWidth(node) + LABEL_GAP + LABEL_CLEARANCE);
			}
			for (const node of column) {
				for (const other of facing) {
					if (Math.abs(middle(node) - middle(other)) < LABEL_LINE_HEIGHT) {
						gap = Math.max(
							gap,
							labelWidth(node) +
								labelWidth(other) +
								LABEL_GAP * 2 +
								LABEL_CLEARANCE,
						);
					}
				}
			}
			x += NODE_WIDTH + Math.ceil(gap);
		}
		return xs;
	}

	private labelOf(node: SankeyNodeBox): Label {
		const left = this.labelsLeft(node);
		const nodeX = this.columnX[node.column] ?? 0;
		const x = left ? nodeX - LABEL_GAP : nodeX + NODE_WIDTH + LABEL_GAP;
		const w = labelWidth(node);
		const baseline = middle(node) + 4;
		return {
			name: node.name,
			total: totalText(node),
			x,
			anchor: left ? "end" : "start",
			baseline,
			rect: {
				x: left ? x - w : x,
				y: baseline - FONT_SIZE_BODY,
				w,
				h: FONT_SIZE_BODY + 2,
			},
		};
	}

	// ─── Drawing ─────────────────────────────────────────────────────────────

	protected renderBody(): string {
		const topOffset = this.topOffset();
		// Thick bands first, so a thin one is never buried under them.
		const bands = [...this.layout.bands].sort((a, b) => b.width - a.width);
		return [
			`<g transform="translate(${PADDING_OUTER + this.inset}, ${topOffset})">`,
			renderTitle(
				this.titleText(),
				this.bodyWidth / 2,
				-topOffset + PADDING_OUTER - 12,
			),
			...bands.map((band) => this.renderBand(band)),
			...this.layout.nodes.map((node) => this.renderNode(node)),
			...this.layout.nodes.map((node) => this.renderLabel(node)),
			`</g>`,
		].join("\n");
	}

	/** A band from the right edge of its source to the left edge of its
	 * target, in its source's color. Its two edges are one curve, one band
	 * width apart, so it is as thick as its value all the way along. */
	private renderBand(band: SankeyBand): string {
		const color = seriesColor(band.source.index);
		const x0 = (this.columnX[band.source.column] ?? 0) + NODE_WIDTH;
		const x1 = this.columnX[band.target.column] ?? 0;
		const mid = tenths((x0 + x1) / 2);
		const curve = (fromY: number, toY: number, toX: number) =>
			`C ${mid} ${tenths(fromY)}, ${mid} ${tenths(toY)}, ${tenths(toX)} ${tenths(toY)}`;
		if (band.width < HAIRLINE) {
			const from = band.sourceY + band.width / 2;
			const to = band.targetY + band.width / 2;
			return `<path d="M ${tenths(x0)} ${tenths(from)} ${curve(from, to, x1)}" fill="none" stroke="${color}" stroke-width="${HAIRLINE}" stroke-opacity="${BAND_OPACITY}"/>`;
		}
		const d = [
			`M ${tenths(x0)} ${tenths(band.sourceY)}`,
			curve(band.sourceY, band.targetY, x1),
			`L ${tenths(x1)} ${tenths(band.targetY + band.width)}`,
			curve(band.targetY + band.width, band.sourceY + band.width, x0),
			"Z",
		].join(" ");
		return `<path d="${d}" fill="${color}" fill-opacity="${BAND_OPACITY}"/>`;
	}

	private renderNode(node: SankeyNodeBox): string {
		const rect = this.nodeRect(node);
		return `<rect x="${tenths(rect.x)}" y="${tenths(rect.y)}" width="${rect.w}" height="${tenths(rect.h)}" fill="${seriesColor(node.index)}"/>`;
	}

	private nodeRect(node: SankeyNodeBox): Rect {
		return {
			x: this.columnX[node.column] ?? 0,
			y: node.y,
			w: NODE_WIDTH,
			h: Math.max(HAIRLINE, node.height),
		};
	}

	/** The name in text ink and the total, smaller and quieter, after it.
	 * A white edge keeps both readable over the bands. */
	private renderLabel(node: SankeyNodeBox): string {
		const label = this.labels.get(node);
		if (!label) return "";
		const anchor = label.anchor === "end" ? ' text-anchor="end"' : "";
		const total = `<tspan${label.name ? ` dx="${LABEL_GAP}"` : ""} font-size="${FONT_SIZE_LABEL}" fill="${COLOR_SUBDUED}">${svgEsc(label.total)}</tspan>`;
		return `<text x="${tenths(label.x)}" y="${tenths(label.baseline)}"${anchor} fill="${COLOR_TEXT}" stroke="white" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${svgEsc(label.name)}${total}</text>`;
	}

	// ─── Diagnostics ─────────────────────────────────────────────────────────

	/** The nodes and their labels, for the check that no label sits on a
	 * node or on another label. Bands are left out: they cross nodes and
	 * each other by design. */
	diagnostics(): RenderDiagnostics {
		return {
			boxes: this.layout.nodes.map((node) => ({
				id: node.name,
				rect: this.nodeRect(node),
				solid: true,
			})),
			segments: [],
			labels: [...this.labels.values()].map((label) => ({
				text: label.name,
				rect: label.rect,
			})),
			markers: [],
		};
	}

	// ─── Plaintext ───────────────────────────────────────────────────────────

	toPlaintext(): string {
		const ast = this.ast;
		return [
			// A title is front matter, the only place a Sankey takes one from.
			...(ast.title ? titleFrontMatter(ast.title) : []),
			"sankey",
			"",
			...ast.links.map((link) =>
				[field(link.source), field(link.target), String(link.value)].join(","),
			),
		].join("\n");
	}
}

/** A name as a CSV field: in quotes, with each quote doubled, when it
 * holds what a bare field cannot, or would start a `%%` comment. */
function field(name: string): string {
	return /[",\n]|^%%/.test(name) ? `"${name.replaceAll('"', '""')}"` : name;
}

const middle = (node: SankeyNodeBox) => node.y + node.height / 2;

/** A node's total as its label gives it: to two decimals, as Mermaid's. */
function totalText(node: SankeyNodeBox): string {
	return String(Math.round(node.total * 100) / 100);
}

function labelWidth(node: SankeyNodeBox): number {
	return (
		estimateTextWidth(node.name, FONT_SIZE_BODY) +
		(node.name ? LABEL_GAP : 0) +
		estimateTextWidth(totalText(node), FONT_SIZE_LABEL)
	);
}

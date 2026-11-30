import { DiagramRenderer } from "../../DiagramRenderer.ts";
import {
	COLOR_ACTIVATION_FILL,
	COLOR_ACTIVATION_STROKE,
	COLOR_CHROME_MID,
	COLOR_COMPOUND_HEADER_FILL,
	COLOR_EDGE,
	COLOR_EDGE_DASHED,
	COLOR_LABEL,
	COLOR_NODE_FILL,
	COLOR_NOTE_BORDER,
	COLOR_NOTE_FILL,
	COLOR_NOTE_FOLD,
	COLOR_SUBGRAPH_BORDER,
	COLOR_TEXT,
	FONT_SIZE_BODY,
	FONT_SIZE_LABEL,
} from "../../style.ts";
import {
	arrowMarker,
	edgeLabel,
	estimateTextWidth,
	renderStickyNote,
	renderTitle,
	svgEsc,
} from "../../svg.ts";
import {
	LABEL_LINE_HEIGHT,
	labelLines,
	linesWidth,
	renderLines,
	type TextLine,
} from "../flowchart/flowchartText.ts";
import {
	encodeLabel,
	isColorName,
	isColorValue,
	oneLine,
	wrapText,
} from "./sequenceText.ts";
import type {
	ActivationStatement,
	ArrowType,
	AutonumberStatement,
	MessageStatement,
	NoteStatement,
	Participant,
	ParticipantBox,
	ParticipantKind,
	RectStatement,
	BlockStatement,
	SequenceDiagramAST,
	SequenceStatement,
} from "./sequenceTypes.ts";

// ─── Layout constants (diagram-specific) ────────────────────────────────────

const ACTOR_WIDTH = 100;
const ACTOR_HEIGHT = 40;
const ACTOR_SPACING = 160;
/** Clear space kept between two neighbouring participant symbols. */
const ACTOR_GAP = ACTOR_SPACING - ACTOR_WIDTH;
/** Height of the drawing in a symbol that has its label underneath. */
const ICON_HEIGHT = 25;
const LIFELINE_PADDING_TOP = 60;
const STMT_HEIGHT = 40;
const PADDING = 20;

const NOTE_MIN_WIDTH = 100;
const NOTE_RIGHT_GAP = 20; // gap between a lifeline and a note beside it
const NOTE_HORIZONTAL_PAD = 12;
const NOTE_FOLD = 8;
/** Width a wrapped message or note keeps to when nothing else sets one. */
const WRAP_WIDTH = 150;

const GROUP_HEADER = 24;
const GROUP_BOTTOM_PAD = 10;
const GROUP_GAP = 12; // space after each top-level / nested group, for visual separation
const GROUP_SIDE_PAD = 30; // horizontal padding from outermost participant to group rect edge
const GROUP_NEST_PAD = 10; // a frame stands this far outside a frame it holds
const BRANCH_HEADER = 18;
const TAG_WIDTH = 48;

const BOX_PAD = 10;
const BOX_TITLE = 18;

const ACTIVATION_WIDTH = 8;
const AUTONUMBER_RADIUS = 11;
const SELF_LOOP = 32;
const CENTRAL_RADIUS = 5;

// ─── Arrows ──────────────────────────────────────────────────────────────────

type Head =
	| "filled"
	| "open"
	| "cross"
	| "half-top"
	| "half-bottom"
	| "stick-top"
	| "stick-bottom";

type ArrowStyle = { dashed: boolean; start?: Head; end?: Head };

/** The head at either end of each arrow, by its solid form: the dotted
 * forms differ in the line only. */
const HEADS: Record<string, { start?: Head; end?: Head }> = {
	"->": {},
	"->>": { end: "filled" },
	"<<->>": { start: "filled", end: "filled" },
	"-x": { end: "cross" },
	"-)": { end: "open" },
	"-|\\": { end: "half-top" },
	"-|/": { end: "half-bottom" },
	"-\\\\": { end: "stick-top" },
	"-//": { end: "stick-bottom" },
	"/|-": { start: "half-top" },
	"\\|-": { start: "half-bottom" },
	"//-": { start: "stick-top" },
	"\\\\-": { start: "stick-bottom" },
};

/** How an arrow is drawn: its line, and the head at either end. */
function arrowStyle(arrow: ArrowType): ArrowStyle {
	return {
		dashed: arrow.includes("--"),
		...HEADS[arrow.replace("--", "-")],
	};
}

function markerId(head: Head, start: boolean): string {
	const base = head === "filled" ? "arr" : `arr-${head}`;
	return start ? `${base}-start` : base;
}

/** A `<marker>` for one head. A head at the start of a line is drawn
 * mirrored, so that it works where `auto-start-reverse` does not. */
function markerDef(head: Head, start: boolean): string {
	const id = markerId(head, start);
	if (id === "arr") return arrowMarker("arr");
	const stroke = `fill="none" stroke="${COLOR_EDGE}" stroke-width="1.2"`;
	const fill = `fill="${COLOR_EDGE}"`;
	// Each head is drawn pointing right in a box `size` wide, tip at `tip`.
	const shapes: Record<
		Head,
		{ size: number; tip: number; d: string; paint: string }
	> = {
		filled: { size: 10, tip: 10, d: "M 0 0 L 10 5 L 0 10 z", paint: fill },
		"half-top": { size: 10, tip: 10, d: "M 0 0 L 10 5 L 0 5 z", paint: fill },
		"half-bottom": {
			size: 10,
			tip: 10,
			d: "M 0 5 L 10 5 L 0 10 z",
			paint: fill,
		},
		open: { size: 12, tip: 11, d: "M 2 1.5 L 11 6 L 2 10.5", paint: stroke },
		cross: {
			size: 12,
			tip: 11,
			d: "M 3 2 L 11 10 M 11 2 L 3 10",
			paint: stroke,
		},
		"stick-top": { size: 12, tip: 11, d: "M 2 1 L 11 6", paint: stroke },
		"stick-bottom": { size: 12, tip: 11, d: "M 2 11 L 11 6", paint: stroke },
	};
	const shape = shapes[head];
	const d = start ? mirror(shape.d, shape.size) : shape.d;
	const refX = start ? shape.size - shape.tip : shape.tip;
	return `<marker id="${id}" markerWidth="${shape.size}" markerHeight="${shape.size}" refX="${refX}" refY="${shape.size / 2}" orient="auto" markerUnits="strokeWidth"><path d="${d}" ${shape.paint}/></marker>`;
}

/** Path data flipped left to right within a box `size` wide. */
function mirror(d: string, size: number): string {
	return d.replace(/([ML]) ([\d.]+) /g, (_, cmd: string, x: string) => {
		return `${cmd} ${size - Number(x)} `;
	});
}

// ─── Layout types ────────────────────────────────────────────────────────────

/** A participant with its place across the page. */
interface Column {
	participant: Participant;
	symbol: ParticipantKind;
	lines: TextLine[];
	/** Width of the symbol with its label. */
	width: number;
	/** Where the lifeline runs. */
	x: number;
}

interface Extent {
	lo: number;
	hi: number;
}

interface ActivationBar {
	actor: string;
	startY: number;
	endY: number | undefined;
	depth: number;
}

interface RenderCtx {
	parts: string[]; // foreground SVG elements
	backgroundParts: string[]; // emitted before lifelines (rect group fills)
	numbering: boolean;
	counter: number;
	step: number;
	/** Bars still open, per participant, innermost last. */
	open: Map<string, ActivationBar[]>;
	bars: ActivationBar[];
	/** The arrow of the message just drawn: where an activation that
	 * follows it starts or ends. Undefined once anything else is drawn. */
	anchorY: number | undefined;
	pendingCreate: string | undefined;
	pendingDestroy: string | undefined;
	/** Where the lifeline of a created participant starts. */
	lifelineStart: Map<string, number>;
	/** Where the lifeline of a destroyed participant ends. */
	lifelineEnd: Map<string, number>;
	/** The symbols of created participants, drawn over the lifelines. */
	created: string[];
}

/** One run of statements in a block, under its label: the whole of a
 * `loop`, or one branch of an `alt`. */
type Section = { label: string; statements: SequenceStatement[] };

// ─── Class entry point ──────────────────────────────────────────────────────

export class SequenceRenderer extends DiagramRenderer<SequenceDiagramAST> {
	private readonly columns: Column[];
	private readonly columnOf = new Map<string, Column>();
	private readonly actorHeight: number;
	private readonly actorTop: number;
	/** How far each box is widened on either side to fit its title. */
	private readonly boxExtra = new Map<ParticipantBox, number>();
	private readonly body: string;
	private readonly markers = new Set<string>();
	private readonly lifelineTop: number;
	private readonly lifelineBottom: number;
	protected readonly width: number;
	protected readonly height: number;

	constructor(ast: SequenceDiagramAST) {
		super(ast);
		this.columns = ast.participants.map((participant) => {
			const lines = labelLines(participant.alias ?? participant.actor);
			const symbol = participant.kind;
			return {
				participant,
				symbol,
				lines,
				width: Math.max(
					ACTOR_WIDTH,
					Math.ceil(linesWidth(lines, FONT_SIZE_BODY) + 12),
				),
				x: 0,
			};
		});
		for (const column of this.columns) {
			this.columnOf.set(column.participant.actor, column);
		}
		this.actorHeight = Math.max(
			ACTOR_HEIGHT,
			...this.columns.map((c) =>
				labelBelow(c.symbol)
					? ICON_HEIGHT + c.lines.length * LABEL_LINE_HEIGHT
					: c.lines.length * LABEL_LINE_HEIGHT + 16,
			),
		);
		this.actorTop = LIFELINE_PADDING_TOP;
		this.lifelineTop = this.actorTop + this.actorHeight;

		// Across: space the lifelines, then make room at either side.
		this.placeColumns(this.columnGaps());
		const last = this.columns[this.columns.length - 1];
		const rightEdge = last ? last.x + last.width / 2 : PADDING - ACTOR_GAP;
		const reach = this.reach();
		const extraLeft = reach ? Math.max(0, PADDING + 10 - reach.lo) : 0;
		const extraRight = reach ? Math.max(0, reach.hi - rightEdge + 10) : 0;
		for (const column of this.columns) column.x += extraLeft;
		this.width = Math.ceil(
			rightEdge + ACTOR_GAP + PADDING + extraLeft + extraRight,
		);

		// Down: draw the statements, which decides the height.
		const ctx: RenderCtx = {
			parts: [],
			backgroundParts: [],
			numbering: false,
			counter: 1,
			step: 1,
			open: new Map(),
			bars: [],
			anchorY: undefined,
			pendingCreate: undefined,
			pendingDestroy: undefined,
			lifelineStart: new Map(),
			lifelineEnd: new Map(),
			created: [],
		};
		const end = this.renderList(ast.statements, ctx, this.lifelineTop + 20);
		this.lifelineBottom = Math.max(end + 20, this.lifelineTop + STMT_HEIGHT);
		const mirrored = ast.mirrorActors;
		this.height =
			this.lifelineBottom + (mirrored ? this.actorHeight : 0) + PADDING;
		this.body = this.assemble(ctx, mirrored);
	}

	protected override renderDefs(): string {
		return [arrowMarker("arr"), ...[...this.markers].sort()].join("");
	}

	protected renderBody(): string {
		return this.body;
	}

	/** Everything drawn, back to front. */
	private assemble(ctx: RenderCtx, mirrored: boolean): string {
		const { ast, width, lifelineTop, lifelineBottom } = this;
		const out: string[] = [];

		out.push(renderTitle(ast.title, width / 2, 20));
		out.push(...this.renderBoxes(mirrored));
		out.push(...ctx.backgroundParts);

		for (const column of this.columns) {
			const id = column.participant.actor;
			const top = ctx.lifelineStart.get(id) ?? lifelineTop;
			const bottom = ctx.lifelineEnd.get(id) ?? lifelineBottom;
			out.push(
				`<line x1="${column.x}" y1="${top}" x2="${column.x}" y2="${bottom}" stroke="${COLOR_EDGE_DASHED}" stroke-width="1" stroke-dasharray="4,4"/>`,
			);
		}

		// Bars left open run to the end of their lifeline.
		for (const [actor, bars] of ctx.open) {
			for (const bar of bars) {
				bar.endY = ctx.lifelineEnd.get(actor) ?? lifelineBottom;
				ctx.bars.push(bar);
			}
		}
		for (const bar of ctx.bars) {
			const column = this.columnOf.get(bar.actor);
			if (!column) continue;
			const offset = bar.depth * (ACTIVATION_WIDTH / 2);
			const barHeight = Math.max(
				(bar.endY ?? bar.startY) - bar.startY,
				STMT_HEIGHT / 2,
			);
			out.push(
				`<rect x="${column.x - ACTIVATION_WIDTH / 2 + offset}" y="${bar.startY}" width="${ACTIVATION_WIDTH}" height="${barHeight}" fill="${COLOR_ACTIVATION_FILL}" stroke="${COLOR_ACTIVATION_STROKE}" stroke-width="1"/>`,
			);
		}

		out.push(...ctx.parts);

		for (const column of this.columns) {
			const id = column.participant.actor;
			if (!ctx.lifelineStart.has(id)) {
				out.push(this.renderSymbol(column, this.actorTop));
			}
			const endY = ctx.lifelineEnd.get(id);
			if (endY !== undefined) {
				const x = column.x;
				out.push(
					`<path d="M ${x - 7} ${endY - 7} L ${x + 7} ${endY + 7} M ${x + 7} ${endY - 7} L ${x - 7} ${endY + 7}" fill="none" stroke="${COLOR_EDGE}" stroke-width="2"/>`,
				);
			} else if (mirrored) {
				out.push(this.renderSymbol(column, lifelineBottom));
			}
		}
		out.push(...ctx.created);

		return out.filter(Boolean).join("\n");
	}

	// ─── Plaintext ───────────────────────────────────────────────────────────

	toPlaintext(): string {
		const ast = this.ast;
		const lines: string[] = [];
		if (!ast.mirrorActors) {
			lines.push('%%{init: {"sequence": {"mirrorActors": false}}}%%');
		}
		lines.push("sequenceDiagram");
		if (ast.wrap) lines.push("  %%{wrap}%%");
		if (ast.title) lines.push(`  title ${encodeLabel(oneLine(ast.title))}`);
		if (ast.accTitle) lines.push(`  accTitle: ${oneLine(ast.accTitle)}`);
		if (ast.accDescr) {
			if (ast.accDescr.includes("\n")) {
				lines.push("  accDescr {");
				for (const line of ast.accDescr.split("\n")) lines.push(`    ${line}`);
				lines.push("  }");
			} else {
				lines.push(`  accDescr: ${ast.accDescr}`);
			}
		}

		// A box can be written around its participants where they are
		// declared when they stand together, in the order of the boxes.
		// Otherwise every box is written after the statements, naming
		// participants that exist by then.
		const boxes = ast.boxes;
		const created = createdIn(ast.statements);
		const index = new Map(ast.participants.map((p, i) => [p.actor, i]));
		const boxOf = new Map<string, ParticipantBox>();
		let inline = true;
		let previous = -1;
		for (const box of boxes) {
			const at = box.participants.map((id) => index.get(id) ?? -1);
			const first = at[0] ?? -1;
			const together = at.every((i, n) => i === first + n);
			const late = box.participants.some((id) => created.has(id));
			if (first < 0 || first <= previous || !together || late) {
				inline = false;
			}
			previous = first;
		}
		if (inline) {
			for (const box of boxes) {
				for (const id of box.participants) boxOf.set(id, box);
			}
		}

		// Participants are declared where the source has to name them to
		// keep their order: those before the first created one at the top,
		// the rest after the `create` they follow.
		const declare = (from: number, indent: string): string[] => {
			const out: string[] = [];
			let open: ParticipantBox | undefined;
			const menus: string[] = [];
			for (let i = from; i < ast.participants.length; i++) {
				const p = ast.participants[i];
				if (!p || created.has(p.actor)) break;
				const box = boxOf.get(p.actor);
				if (box !== open) {
					if (open) out.push(`${indent}end`);
					if (box) out.push(`${indent}${boxHeader(box)}`);
					open = box;
				}
				out.push(`${indent}${box ? "  " : ""}${declaration(p)}`);
				menus.push(...menuLines(p, indent));
			}
			if (open) out.push(`${indent}end`);
			return [...out, ...menus];
		};
		lines.push(...declare(0, "  "));

		const write = (stmt: SequenceStatement, indent: string): string[] => {
			const inner = (statements: SequenceStatement[]) =>
				statements.flatMap((s) => write(s, `${indent}  `));
			const head = (word: string, label: string) =>
				`${indent}${word} ${encodeLabel(label)}`.trimEnd();
			switch (stmt.kind) {
				case "message": {
					const from = stmt.central === "from" || stmt.central === "both";
					const to = stmt.central === "to" || stmt.central === "both";
					const arrow = `${from ? "()" : ""}${stmt.arrow}${to ? "()" : ""}`;
					// Mermaid reads digits followed by a space as a number, so an
					// id that is one stands against its arrow.
					const gap = /^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(stmt.from)
						? ""
						: " ";
					return [
						`${indent}${stmt.from}${gap}${arrow} ${stmt.to}: ${wrapPrefix(stmt.wrap)}${encodeLabel(stmt.label)}`.trimEnd(),
					];
				}
				case "note":
					return [
						`${indent}note ${stmt.position} ${stmt.actors.join(",")}: ${wrapPrefix(stmt.wrap)}${encodeLabel(stmt.text)}`.trimEnd(),
					];
				case "activation":
					return [
						`${indent}${stmt.active ? "activate" : "deactivate"} ${stmt.actor}`,
					];
				case "autonumber":
					return [`${indent}${autonumberText(stmt)}`];
				case "create": {
					const i = index.get(stmt.actor) ?? -1;
					const p = ast.participants[i];
					if (!p) return [`${indent}create participant ${stmt.actor}`];
					return [
						`${indent}create ${declaration(p)}`,
						...menuLines(p, indent),
						...declare(i + 1, indent),
					];
				}
				case "destroy":
					return [`${indent}destroy ${stmt.actor}`];
				default: {
					const [first, next] = blockWords(stmt);
					return [
						...sectionsOf(stmt).flatMap((section, i) => [
							head(i === 0 ? first : next, section.label),
							...inner(section.statements),
						]),
						`${indent}end`,
					];
				}
			}
		};
		for (const stmt of ast.statements) lines.push(...write(stmt, "  "));

		if (!inline) {
			for (const box of boxes) {
				lines.push(`  ${boxHeader(box)}`);
				for (const id of box.participants) {
					const p = ast.participants[index.get(id) ?? -1];
					if (p) lines.push(`    participant ${p.actor}`);
				}
				lines.push("  end");
			}
		}

		return lines.join("\n");
	}

	// ─── Across: columns ─────────────────────────────────────────────────────

	/** The distance between each lifeline and the next: the standard
	 * spacing, grown wherever a label, a note, or a box title needs more. */
	private columnGaps(): number[] {
		const cols = this.columns;
		const gaps: number[] = [];
		for (let i = 0; i + 1 < cols.length; i++) {
			const a = cols[i] as Column;
			const b = cols[i + 1] as Column;
			gaps.push(Math.max(ACTOR_SPACING, (a.width + b.width) / 2 + ACTOR_GAP));
		}
		const indexOf = new Map(cols.map((c, i) => [c.participant.actor, i]));
		const grow = (from: number, to: number, need: number) => {
			// A gap past either end is the margin, which `reach` sees to.
			if (from < 0 || to > gaps.length || to <= from) return;
			let have = 0;
			for (let i = from; i < to; i++) have += gaps[i] ?? 0;
			if (have >= need) return;
			const each = (need - have) / (to - from);
			for (let i = from; i < to; i++) gaps[i] = (gaps[i] ?? 0) + each;
		};

		let numbering = false;
		let creating: string | undefined;
		const visit = (stmts: SequenceStatement[]): void => {
			for (const stmt of stmts) {
				if (stmt.kind === "autonumber") numbering = stmt.visible;
				else if (stmt.kind === "create") creating = stmt.actor;
				else if (stmt.kind === "message") {
					const a = indexOf.get(stmt.from);
					const b = indexOf.get(stmt.to);
					const created = creating === stmt.to;
					creating = undefined;
					if (a === undefined || b === undefined || this.wraps(stmt)) continue;
					const text = linesWidth(labelLines(stmt.label), FONT_SIZE_LABEL);
					if (a === b) {
						grow(a, a + 1, SELF_LOOP + 6 + text + 10);
						continue;
					}
					const box = created ? (cols[b]?.width ?? 0) / 2 : 0;
					const number = numbering ? AUTONUMBER_RADIUS + 3 : 0;
					grow(Math.min(a, b), Math.max(a, b), text + 20 + number + box);
				} else if (stmt.kind === "note" && stmt.position !== "over") {
					const at = indexOf.get(stmt.actors[0] ?? "");
					if (at === undefined) continue;
					const need = NOTE_RIGHT_GAP + this.noteSize(stmt).width + 10;
					if (stmt.position === "right of") grow(at, at + 1, need);
					else grow(at - 1, at, need);
				} else if (isBlock(stmt)) {
					for (const section of sectionsOf(stmt)) visit(section.statements);
				}
			}
		};
		visit(this.ast.statements);

		// A box at least as wide as its title: the gaps beside it take the
		// extra, half on each side.
		this.placeColumns(gaps);
		for (const box of this.ast.boxes) {
			const span = this.boxSpan(box);
			if (!span || !box.label) continue;
			const need = estimateTextWidth(box.label, FONT_SIZE_BODY) * 1.06 + 16;
			const extra = Math.max(0, need - (span.hi - span.lo)) / 2;
			if (extra === 0) continue;
			this.boxExtra.set(box, extra);
			if (span.first > 0) {
				gaps[span.first - 1] = (gaps[span.first - 1] ?? 0) + extra;
			}
			if (span.last < gaps.length) {
				gaps[span.last] = (gaps[span.last] ?? 0) + extra;
			}
		}
		return gaps;
	}

	private placeColumns(gaps: number[]): void {
		let x = PADDING;
		this.columns.forEach((column, i) => {
			x += i === 0 ? column.width / 2 : (gaps[i - 1] ?? ACTOR_SPACING);
			column.x = Math.round(x * 100) / 100;
		});
	}

	/** How far left and right anything drawn beside the lifelines reaches:
	 * notes, frames, boxes, and the text of self-messages. */
	private reach(): Extent | null {
		let reach = this.extentOf(this.ast.statements, false);
		for (const box of this.ast.boxes) {
			const span = this.boxSpan(box);
			if (span) reach = union(reach, span);
		}
		return reach;
	}

	/** The columns of a box, and its sides without the room for a title. */
	private boxSpan(
		box: ParticipantBox,
	): (Extent & { first: number; last: number }) | null {
		let span: (Extent & { first: number; last: number }) | null = null;
		this.columns.forEach((column, i) => {
			if (!box.participants.includes(column.participant.actor)) return;
			const extra = this.boxExtra.get(box) ?? 0;
			const lo = column.x - column.width / 2 - BOX_PAD - extra;
			const hi = column.x + column.width / 2 + BOX_PAD + extra;
			span = span
				? {
						lo: Math.min(span.lo, lo),
						hi: Math.max(span.hi, hi),
						first: span.first,
						last: i,
					}
				: { lo, hi, first: i, last: i };
		});
		return span;
	}

	/** The sides of everything in `stmts`. With `framed`, each lifeline a
	 * statement touches counts with the margin a frame keeps around it. */
	private extentOf(stmts: SequenceStatement[], framed: boolean): Extent | null {
		const pad = framed ? GROUP_SIDE_PAD : 0;
		let extent: Extent | null = null;
		const add = (lo: number, hi: number) => {
			extent = union(extent, { lo, hi });
		};
		const lifeline = (actor: string) => {
			const column = this.columnOf.get(actor);
			if (column) add(column.x - pad, column.x + pad);
		};
		for (const stmt of stmts) {
			switch (stmt.kind) {
				case "message": {
					lifeline(stmt.from);
					lifeline(stmt.to);
					const column = this.columnOf.get(stmt.from);
					if (column && stmt.from === stmt.to) {
						const text = linesWidth(this.messageLines(stmt), FONT_SIZE_LABEL);
						add(column.x, column.x + SELF_LOOP + 6 + text + 8);
					}
					break;
				}
				case "note": {
					for (const actor of stmt.actors) lifeline(actor);
					const rect = this.noteRect(stmt);
					if (rect) {
						const margin = framed ? 8 : 0;
						add(rect.x - margin, rect.x + rect.width + margin);
					}
					break;
				}
				case "activation":
					lifeline(stmt.actor);
					break;
				case "create": {
					const column = this.columnOf.get(stmt.actor);
					if (column) {
						add(
							column.x - column.width / 2 - 8,
							column.x + column.width / 2 + 8,
						);
					}
					break;
				}
				case "destroy":
				case "autonumber":
					break;
				default: {
					const inner = this.frameExtent(stmt);
					if (inner) {
						const nest = framed ? GROUP_NEST_PAD : 0;
						add(inner.lo - nest, inner.hi + nest);
					}
				}
			}
		}
		return extent;
	}

	/** The sides of a block's frame, or null for one with nothing in it. */
	private frameExtent(stmt: BlockStatement): Extent | null {
		const sections = sectionsOf(stmt);
		const extent = this.extentOf(
			sections.flatMap((section) => section.statements),
			true,
		);
		if (!extent || stmt.kind === "rect") return extent;
		// A frame is at least as wide as its header: the tag and the label.
		const tag = tagWidth(stmt.kind);
		const header = Math.max(
			...sections.map(
				(section) => estimateTextWidth(section.label, FONT_SIZE_LABEL) * 1.06,
			),
		);
		return {
			lo: extent.lo,
			hi: Math.max(extent.hi, extent.lo + tag + 8 + header + 8),
		};
	}

	// ─── Text ────────────────────────────────────────────────────────────────

	/** Whether a message or note wraps: its own `wrap:` or `nowrap:`
	 * decides, then the diagram's `%%{wrap}%%`. */
	private wraps(stmt: MessageStatement | NoteStatement): boolean {
		return stmt.wrap ?? this.ast.wrap;
	}

	private messageLines(stmt: MessageStatement): TextLine[] {
		if (!this.wraps(stmt)) return labelLines(stmt.label);
		const from = this.columnOf.get(stmt.from);
		const to = this.columnOf.get(stmt.to);
		const between = from && to ? Math.abs(to.x - from.x) - 20 : 0;
		return labelLines(wrapText(stmt.label, Math.max(between, WRAP_WIDTH)));
	}

	private noteLines(stmt: NoteStatement): TextLine[] {
		if (!this.wraps(stmt)) return labelLines(stmt.text);
		let limit = WRAP_WIDTH;
		if (stmt.position === "over" && stmt.actors.length > 1) {
			const a = this.columnOf.get(stmt.actors[0] ?? "");
			const b = this.columnOf.get(stmt.actors[1] ?? "");
			if (a && b) limit = Math.max(limit, Math.abs(b.x - a.x) + 60);
		}
		return labelLines(wrapText(stmt.text, limit - NOTE_HORIZONTAL_PAD * 2));
	}

	private noteSize(stmt: NoteStatement): {
		lines: TextLine[];
		width: number;
		height: number;
	} {
		const lines = this.noteLines(stmt);
		return {
			lines,
			width: Math.max(
				NOTE_MIN_WIDTH,
				Math.ceil(linesWidth(lines, FONT_SIZE_LABEL) + NOTE_HORIZONTAL_PAD * 2),
			),
			height: STMT_HEIGHT - 8 + (lines.length - 1) * LABEL_LINE_HEIGHT,
		};
	}

	/** Where a note sits across the page. */
	private noteRect(
		stmt: NoteStatement,
	): { x: number; width: number; height: number; lines: TextLine[] } | null {
		const first = this.columnOf.get(stmt.actors[0] ?? "");
		if (!first) return null;
		const second = this.columnOf.get(stmt.actors[1] ?? "") ?? first;
		const { lines, width: w, height } = this.noteSize(stmt);
		if (stmt.position === "over" && stmt.actors.length > 1) {
			const lo = Math.min(first.x, second.x) - 30;
			const hi = Math.max(first.x, second.x) + 30;
			const width = Math.max(hi - lo, w);
			return { x: (first.x + second.x) / 2 - width / 2, width, height, lines };
		}
		if (stmt.position === "over") {
			return { x: first.x - w / 2, width: w, height, lines };
		}
		if (stmt.position === "left of") {
			return { x: first.x - NOTE_RIGHT_GAP - w, width: w, height, lines };
		}
		return { x: first.x + NOTE_RIGHT_GAP, width: w, height, lines };
	}

	// ─── Down: statements ────────────────────────────────────────────────────

	/** Draw `stmts` from `y` down. Returns the `y` below the last. */
	private renderList(
		stmts: SequenceStatement[],
		ctx: RenderCtx,
		y: number,
	): number {
		stmts.forEach((stmt, i) => {
			y = this.renderStmt(stmt, ctx, y, stmts[i + 1]);
		});
		return y;
	}

	private renderStmt(
		stmt: SequenceStatement,
		ctx: RenderCtx,
		y: number,
		next: SequenceStatement | undefined,
	): number {
		switch (stmt.kind) {
			case "message":
				return this.renderMessage(stmt, ctx, y, next);
			case "note":
				ctx.anchorY = undefined;
				return this.renderNote(stmt, ctx, y);
			case "activation":
				this.renderActivation(stmt, ctx, y);
				return y;
			case "autonumber":
				applyAutonumber(stmt, ctx);
				return y;
			case "create":
				ctx.pendingCreate = stmt.actor;
				return y;
			case "destroy":
				ctx.pendingDestroy = stmt.actor;
				return y;
			case "rect":
				return this.renderRectGroup(stmt, ctx, y) + GROUP_GAP;
			default:
				return this.renderFrame(stmt, ctx, y) + GROUP_GAP;
		}
	}

	/** How far from its lifeline a message meets `actor`, on the side
	 * facing `direction`: the edge of its activation bars when it has any. */
	private edge(
		actor: string,
		direction: number,
		ctx: RenderCtx,
		more = 0,
	): number {
		const depth = (ctx.open.get(actor)?.length ?? 0) + more;
		if (depth === 0) return 0;
		const half = ACTIVATION_WIDTH / 2;
		return direction > 0 ? half + (depth - 1) * half : half;
	}

	private renderMessage(
		stmt: MessageStatement,
		ctx: RenderCtx,
		y: number,
		next: SequenceStatement | undefined,
	): number {
		const from = this.columnOf.get(stmt.from);
		const to = this.columnOf.get(stmt.to);
		if (!from || !to) return y;
		const x1 = from.x;
		const x2 = to.x;
		const lines = this.messageLines(stmt);
		const style = arrowStyle(stmt.arrow);
		const creating = ctx.pendingCreate === stmt.to && from !== to;
		ctx.pendingCreate = undefined;

		const showNumber = ctx.numbering;
		const num = ctx.counter;
		ctx.counter = Math.round((ctx.counter + ctx.step) * 100) / 100;

		const attrs = [
			`stroke="${COLOR_EDGE}"`,
			'stroke-width="1"',
			...(style.dashed ? ['stroke-dasharray="6,3"'] : []),
			...(style.start
				? [`marker-start="url(#${this.marker(style.start, true)})"`]
				: []),
			...(style.end
				? [`marker-end="url(#${this.marker(style.end, false)})"`]
				: []),
		].join(" ");
		const more = (lines.length - 1) * LABEL_LINE_HEIGHT;
		let arrowY: number;
		let bottom: number;

		if (from === to) {
			// Self-message — small loop on the actor's lifeline
			arrowY = y + STMT_HEIGHT / 2 + more / 2;
			bottom = arrowY + STMT_HEIGHT / 2 + more / 2;
			const sx = x1 + this.edge(stmt.from, 1, ctx);
			const top = arrowY - 10;
			const low = arrowY + 10;
			ctx.parts.push(
				`<path d="M ${sx} ${top} L ${x1 + SELF_LOOP} ${top} L ${x1 + SELF_LOOP} ${low} L ${sx} ${low}" fill="none" ${attrs}/>`,
			);
			const tx = x1 + SELF_LOOP + 6;
			ctx.parts.push(
				lines.length === 1
					? edgeLabel(tx, arrowY, oneLine(stmt.label))
					: startLines(lines, tx, arrowY),
			);
			if (stmt.central) {
				ctx.parts.push(centralDot(x1, top), centralDot(x1, low));
			}
			if (showNumber) ctx.parts.push(autonumberBadge(x1, arrowY, num));
		} else {
			const half = this.actorHeight / 2 + 4;
			const above = Math.max(STMT_HEIGHT / 2 + more, creating ? half : 0);
			arrowY = y + above;
			bottom = arrowY + Math.max(STMT_HEIGHT / 2, creating ? half : 0);
			const direction = x2 > x1 ? 1 : -1;
			const centralFrom = stmt.central === "from" || stmt.central === "both";
			const centralTo = stmt.central === "to" || stmt.central === "both";
			// A `+` on this message starts a bar on the receiver, and the
			// arrow stops at that bar.
			const activates =
				next?.kind === "activation" && next.active && next.actor === stmt.to
					? 1
					: 0;

			let startX = x1 + direction * this.edge(stmt.from, direction, ctx);
			if (centralFrom) startX = x1 + direction * CENTRAL_RADIUS;
			// The number sits on the sender's lifeline, or just past a
			// central connection there, and the line starts at its rim.
			const badgeX = centralFrom
				? x1 + direction * (CENTRAL_RADIUS + AUTONUMBER_RADIUS + 2)
				: x1;
			if (showNumber) startX = badgeX + direction * (AUTONUMBER_RADIUS + 2);
			let endX =
				x2 - direction * this.edge(stmt.to, -direction, ctx, activates);
			if (creating) endX = x2 - direction * (to.width / 2);
			else if (centralTo) endX = x2 - direction * CENTRAL_RADIUS;
			// Center the label between the two participants regardless of
			// where the autonumber circle starts the visible line.
			const midX = creating ? (x1 + endX) / 2 : (x1 + x2) / 2;

			ctx.parts.push(
				`<line x1="${startX}" y1="${arrowY}" x2="${endX}" y2="${arrowY}" ${attrs}/>`,
				renderLines(
					lines,
					midX,
					arrowY - 9 - more / 2,
					` font-size="${FONT_SIZE_LABEL}" fill="${COLOR_EDGE}"`,
				),
			);
			if (centralFrom) ctx.parts.push(centralDot(x1, arrowY));
			if (centralTo && !creating) ctx.parts.push(centralDot(x2, arrowY));
			if (showNumber) ctx.parts.push(autonumberBadge(badgeX, arrowY, num));
			if (creating) {
				ctx.created.push(this.renderSymbol(to, arrowY - this.actorHeight / 2));
				ctx.lifelineStart.set(stmt.to, arrowY + this.actorHeight / 2);
			}
		}

		const destroyed = ctx.pendingDestroy;
		if (destroyed && (stmt.from === destroyed || stmt.to === destroyed)) {
			ctx.pendingDestroy = undefined;
			ctx.lifelineEnd.set(destroyed, arrowY);
			for (const bar of ctx.open.get(destroyed) ?? []) {
				bar.endY = arrowY;
				ctx.bars.push(bar);
			}
			ctx.open.delete(destroyed);
		}
		ctx.anchorY = arrowY;
		return bottom;
	}

	/** Name a marker for use, so that its definition is written. */
	private marker(head: Head, start: boolean): string {
		const id = markerId(head, start);
		if (id !== "arr") this.markers.add(markerDef(head, start));
		return id;
	}

	private renderNote(stmt: NoteStatement, ctx: RenderCtx, y: number): number {
		const rect = this.noteRect(stmt);
		if (!rect) return y;
		const noteY = y + 4;
		if (rect.lines.length === 1) {
			ctx.parts.push(
				renderStickyNote({
					x: rect.x,
					y: noteY,
					width: rect.width,
					height: rect.height,
					text: oneLine(stmt.text),
				}),
			);
		} else {
			ctx.parts.push(
				stickyNote(rect.x, noteY, rect.width, rect.height, rect.lines),
			);
		}
		return y + rect.height + 8;
	}

	/** Start or end an activation bar. One that follows a message starts or
	 * ends at that message's arrow. */
	private renderActivation(
		stmt: ActivationStatement,
		ctx: RenderCtx,
		y: number,
	): void {
		const at = ctx.anchorY ?? y;
		const open = ctx.open.get(stmt.actor) ?? [];
		ctx.open.set(stmt.actor, open);
		if (stmt.active) {
			open.push({
				actor: stmt.actor,
				startY: at,
				endY: undefined,
				depth: open.length,
			});
			return;
		}
		const bar = open.pop();
		if (!bar) return;
		bar.endY = at;
		ctx.bars.push(bar);
	}

	/** The sides of a block's frame: around what it holds, or the width of
	 * the diagram when it holds nothing. */
	private frameSides(stmt: BlockStatement): { x: number; width: number } {
		const extent = this.frameExtent(stmt);
		if (!extent) return { x: 10, width: this.width - 20 };
		return { x: extent.lo, width: extent.hi - extent.lo };
	}

	/** A framed block: a dashed border, a keyword tag with the label beside
	 * it, and a divider with its own tag before each further section. */
	private renderFrame(
		stmt: Exclude<BlockStatement, RectStatement>,
		ctx: RenderCtx,
		y: number,
	): number {
		const { x, width } = this.frameSides(stmt);
		const divider = blockWords(stmt)[1];
		const border = ctx.parts.length;
		ctx.parts.push("");
		let innerY = y;
		sectionsOf(stmt).forEach((section, i) => {
			ctx.anchorY = undefined;
			const first = i === 0;
			const word = first ? stmt.kind.toUpperCase() : divider;
			const tag = first ? tagWidth(stmt.kind) : TAG_WIDTH;
			if (!first) {
				ctx.parts.push(
					`<line x1="${x}" y1="${innerY}" x2="${x + width}" y2="${innerY}" stroke="${COLOR_CHROME_MID}" stroke-width="1" stroke-dasharray="3,2"/>`,
				);
			}
			ctx.parts.push(
				`<rect x="${x}" y="${innerY}" width="${tag}" height="18" fill="${first ? COLOR_CHROME_MID : COLOR_SUBGRAPH_BORDER}"/>`,
				`<text x="${x + tag / 2}" y="${innerY + 13}" text-anchor="middle" font-size="10" fill="white" font-weight="bold">${svgEsc(word)}</text>`,
				`<text x="${x + tag + 8}" y="${innerY + 13}" font-size="${FONT_SIZE_LABEL}" font-weight="bold" fill="${COLOR_EDGE}">${svgEsc(oneLine(section.label))}</text>`,
			);
			innerY += first ? GROUP_HEADER : BRANCH_HEADER;
			innerY = this.renderList(section.statements, ctx, innerY);
		});
		const bottom = innerY + GROUP_BOTTOM_PAD;
		ctx.anchorY = bottom;
		ctx.parts[border] =
			`<rect x="${x}" y="${y}" width="${width}" height="${bottom - y}" fill="none" stroke="${COLOR_CHROME_MID}" stroke-width="1" stroke-dasharray="4,2"/>`;
		return bottom;
	}

	private renderRectGroup(
		stmt: RectStatement,
		ctx: RenderCtx,
		y: number,
	): number {
		const { x, width } = this.frameSides(stmt);
		// Emitted to backgroundParts so it draws under the lifelines, and
		// before the rects inside it so that they draw over it.
		const slot = ctx.backgroundParts.length;
		ctx.backgroundParts.push("");
		ctx.anchorY = undefined;
		const innerY = this.renderList(stmt.statements, ctx, y + GROUP_HEADER / 2);
		const bottom = innerY + GROUP_BOTTOM_PAD;
		ctx.anchorY = bottom;
		const fill = isColorValue(stmt.color)
			? stmt.color.trim()
			: "rgba(220, 235, 250, 0.5)";
		ctx.backgroundParts[slot] =
			`<rect x="${x}" y="${y}" width="${width}" height="${bottom - y}" fill="${svgEsc(fill)}" stroke="none"/>`;
		return bottom;
	}

	// ─── Participants ────────────────────────────────────────────────────────

	/** The boxes behind the participants they group, each from above the
	 * top row to below the bottom one. */
	private renderBoxes(mirrored: boolean): string[] {
		const out: string[] = [];
		for (const box of this.ast.boxes) {
			const span = this.boxSpan(box);
			if (!span) continue;
			const top = this.actorTop - BOX_PAD - (box.label ? BOX_TITLE : 0);
			const bottom =
				this.lifelineBottom + (mirrored ? this.actorHeight : 0) + BOX_PAD;
			out.push(
				`<rect x="${span.lo}" y="${top}" width="${span.hi - span.lo}" height="${bottom - top}" ${boxFill(box.color)} stroke="${COLOR_SUBGRAPH_BORDER}" stroke-width="1"/>`,
			);
			if (box.label) {
				out.push(
					`<text x="${(span.lo + span.hi) / 2}" y="${top + 16}" text-anchor="middle" font-weight="bold" fill="${COLOR_TEXT}">${svgEsc(oneLine(box.label))}</text>`,
				);
			}
		}
		return out;
	}

	/** A participant's symbol with its label, its top at `top`. */
	private renderSymbol(column: Column, top: number): string {
		const { x, width, lines, symbol } = column;
		const h = this.actorHeight;
		const dark = COLOR_COMPOUND_HEADER_FILL;
		const left = x - width / 2;
		const inside = (cy: number) =>
			renderLines(lines, x, cy, ' fill="white" font-weight="600"');
		const below = () =>
			renderLines(
				lines,
				x,
				top + ICON_HEIGHT + (h - ICON_HEIGHT) / 2,
				` fill="${COLOR_TEXT}" font-weight="600"`,
			);
		const line = `fill="none" stroke="${dark}" stroke-width="1.5"`;
		const shape = `fill="${COLOR_NODE_FILL}" stroke="${dark}" stroke-width="1.5"`;
		switch (symbol) {
			case "actor":
				// A stick figure: head, body, arms, legs.
				return [
					`<circle cx="${x}" cy="${top + 5}" r="4.5" ${shape}/>`,
					`<path d="M ${x} ${top + 9.5} L ${x} ${top + 18} M ${x - 8} ${top + 13} L ${x + 8} ${top + 13} M ${x} ${top + 18} L ${x - 6} ${top + 25} M ${x} ${top + 18} L ${x + 6} ${top + 25}" ${line}/>`,
					below(),
				].join("");
			case "boundary":
				// A circle held by a bar at its left.
				return [
					`<path d="M ${x - 15} ${top + 3} L ${x - 15} ${top + 21} M ${x - 15} ${top + 12} L ${x - 4} ${top + 12}" ${line}/>`,
					`<circle cx="${x + 5}" cy="${top + 12}" r="9" ${shape}/>`,
					below(),
				].join("");
			case "control":
				// A circle with an arrowhead on its rim.
				return [
					`<circle cx="${x}" cy="${top + 14}" r="9" ${shape}/>`,
					`<path d="M ${x + 4} ${top + 1} L ${x - 1} ${top + 5} L ${x + 4} ${top + 9}" ${line}/>`,
					below(),
				].join("");
			case "entity":
				// A circle standing on a line.
				return [
					`<circle cx="${x}" cy="${top + 11}" r="9" ${shape}/>`,
					`<path d="M ${x - 10} ${top + 21} L ${x + 10} ${top + 21}" ${line}/>`,
					below(),
				].join("");
			case "database":
				// A cylinder.
				return [
					`<path d="M ${x - 12} ${top + 5} L ${x - 12} ${top + 19} A 12 4 0 0 0 ${x + 12} ${top + 19} L ${x + 12} ${top + 5}" ${shape}/>`,
					`<ellipse cx="${x}" cy="${top + 5}" rx="12" ry="4" ${shape}/>`,
					below(),
				].join("");
			case "collections":
				// Two boxes, one behind the other.
				return [
					`<rect x="${left + 6}" y="${top}" width="${width - 6}" height="${h - 6}" fill="${dark}" stroke="${dark}" stroke-width="1"/>`,
					`<rect x="${left}" y="${top + 6}" width="${width - 6}" height="${h - 6}" fill="${dark}" stroke="white" stroke-width="1"/>`,
					renderLines(
						lines,
						x - 3,
						top + 6 + (h - 6) / 2,
						' fill="white" font-weight="600"',
					),
				].join("");
			case "queue": {
				// A pipe on its side: the far end shows as an ellipse.
				const r = 6;
				return [
					`<path d="M ${left + r} ${top} L ${left + width - r} ${top} A ${r} ${h / 2} 0 0 1 ${left + width - r} ${top + h} L ${left + r} ${top + h} A ${r} ${h / 2} 0 0 1 ${left + r} ${top} Z" fill="${dark}" stroke="${dark}" stroke-width="1"/>`,
					`<path d="M ${left + width - r} ${top} A ${r} ${h / 2} 0 0 0 ${left + width - r} ${top + h}" fill="none" stroke="${COLOR_SUBGRAPH_BORDER}" stroke-width="1"/>`,
					inside(top + h / 2),
				].join("");
			}
			default:
				return [
					`<rect x="${left}" y="${top}" width="${width}" height="${h}" fill="${dark}" stroke="${dark}" stroke-width="1"/>`,
					inside(top + h / 2),
				].join("\n");
		}
	}
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Symbols drawn as a small figure with the label underneath it. */
function labelBelow(symbol: ParticipantKind): boolean {
	return (
		symbol === "actor" ||
		symbol === "boundary" ||
		symbol === "control" ||
		symbol === "entity" ||
		symbol === "database"
	);
}

/** The fill of a participant box. A colour that carries its own alpha is
 * used as written. An opaque one is laid on as a tint: the box sits behind
 * the lifelines, the messages, and its own title, which must stay legible. */
function boxFill(color: string | undefined): string {
	if (!color || !isColorValue(color)) return 'fill="none"';
	const c = color.trim();
	if (c.toLowerCase() === "transparent") return 'fill="none"';
	const own =
		/^(rgba|hsla)\(/i.test(c) || /^#([0-9a-f]{4}|[0-9a-f]{8})$/i.test(c);
	return `fill="${svgEsc(c)}"${own ? "" : ' fill-opacity="0.2"'}`;
}

function isBlock(stmt: SequenceStatement): stmt is BlockStatement {
	return "statements" in stmt || "branches" in stmt;
}

/** The sections of a block, in order, each under its label. */
function sectionsOf(stmt: BlockStatement): Section[] {
	switch (stmt.kind) {
		case "loop":
		case "opt":
		case "break":
			return [stmt];
		case "rect":
			return [{ label: stmt.color, statements: stmt.statements }];
		case "alt":
			return stmt.branches.map((b) => ({
				label: b.condition,
				statements: b.statements,
			}));
		case "par":
			return stmt.branches;
		case "critical":
			return [stmt, ...stmt.options];
	}
}

/** The word that opens a block, and the word before each further section. */
function blockWords(stmt: BlockStatement): [string, string] {
	switch (stmt.kind) {
		case "alt":
			return ["alt", "else"];
		case "par":
			return [stmt.overlap ? "par_over" : "par", "and"];
		case "critical":
			return ["critical", "option"];
		default:
			return [stmt.kind, ""];
	}
}

/** The participants that `create` statements bring in. */
function createdIn(stmts: SequenceStatement[]): Set<string> {
	const out = new Set<string>();
	const visit = (list: SequenceStatement[]): void => {
		for (const stmt of list) {
			if (stmt.kind === "create") out.add(stmt.actor);
			else if (isBlock(stmt)) {
				for (const section of sectionsOf(stmt)) visit(section.statements);
			}
		}
	};
	visit(stmts);
	return out;
}

function union(a: Extent | null, b: Extent): Extent {
	return a
		? { lo: Math.min(a.lo, b.lo), hi: Math.max(a.hi, b.hi) }
		: { lo: b.lo, hi: b.hi };
}

/** Width of the keyword tag at the top left of a frame. */
function tagWidth(kind: string): number {
	return Math.max(TAG_WIDTH, Math.ceil(kind.length * 7 + 12));
}

function applyAutonumber(stmt: AutonumberStatement, ctx: RenderCtx): void {
	ctx.numbering = stmt.visible;
	if (stmt.start !== undefined) ctx.counter = stmt.start;
	if (stmt.step !== undefined) ctx.step = stmt.step;
}

function autonumberBadge(cx: number, cy: number, num: number): string {
	const text = String(num);
	// Long numbers are set smaller, to stay inside the circle.
	const [size, drop] =
		text.length > 3 ? [6.5, 2.5] : text.length > 2 ? [8, 3] : [11, 4];
	return [
		`<circle cx="${cx}" cy="${cy}" r="${AUTONUMBER_RADIUS}" fill="${COLOR_COMPOUND_HEADER_FILL}" stroke="white" stroke-width="2"/>`,
		`<text x="${cx}" y="${cy + drop}" text-anchor="middle" font-size="${size}" fill="white" font-weight="bold">${text}</text>`,
	].join("\n");
}

/** The dot of a central connection, on a lifeline. */
function centralDot(cx: number, cy: number): string {
	return `<circle cx="${cx}" cy="${cy}" r="${CENTRAL_RADIUS}" fill="${COLOR_NODE_FILL}" stroke="${COLOR_EDGE}" stroke-width="1.2"/>`;
}

/** Lines of small text starting at `x`, centred on `cy`. */
function startLines(lines: TextLine[], x: number, cy: number): string {
	const first = cy - ((lines.length - 1) * LABEL_LINE_HEIGHT) / 2;
	const spans = lines.map(
		(line, i) =>
			`<tspan x="${x}" y="${first + i * LABEL_LINE_HEIGHT}">${svgEsc(line.map((run) => run.text).join(""))}</tspan>`,
	);
	return `<text x="${x}" y="${first}" font-size="${FONT_SIZE_LABEL}" fill="${COLOR_LABEL}">${spans.join("")}</text>`;
}

/** A sticky note holding several lines: the shape `renderStickyNote` draws
 * for one. */
function stickyNote(
	x: number,
	y: number,
	w: number,
	h: number,
	lines: TextLine[],
): string {
	const body = `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h - NOTE_FOLD} L ${x + w - NOTE_FOLD} ${y + h} L ${x} ${y + h} Z`;
	const fold = `M ${x + w - NOTE_FOLD} ${y + h} L ${x + w} ${y + h - NOTE_FOLD} L ${x + w - NOTE_FOLD} ${y + h - NOTE_FOLD} Z`;
	return [
		`<path d="${body}" fill="${COLOR_NOTE_FILL}" stroke="${COLOR_NOTE_BORDER}" stroke-width="1"/>`,
		`<path d="${fold}" fill="${COLOR_NOTE_FOLD}" stroke="${COLOR_NOTE_BORDER}" stroke-width="1"/>`,
		renderLines(lines, x + w / 2, y + h / 2, ` font-size="${FONT_SIZE_LABEL}"`),
	].join("");
}

// ─── Plaintext helpers ───────────────────────────────────────────────────────

/** `participant A@{ "type": "queue" } as Label`. */
function declaration(p: Participant): string {
	const alias = p.alias === undefined ? "" : ` as ${encodeLabel(p.alias)}`;
	if (p.kind === "participant" || p.kind === "actor") {
		return `${p.kind} ${p.actor}${alias}`;
	}
	return `participant ${p.actor}@{ "type": "${p.kind}" }${alias}`;
}

/** The `links`, `properties`, and `details` of a participant. */
function menuLines(p: Participant, indent: string): string[] {
	const out: string[] = [];
	const json = (data: unknown) => encodeLabel(JSON.stringify(data));
	if (p.links && Object.keys(p.links).length > 0) {
		out.push(`${indent}links ${p.actor}: ${json(p.links)}`);
	}
	if (p.properties && Object.keys(p.properties).length > 0) {
		out.push(`${indent}properties ${p.actor}: ${json(p.properties)}`);
	}
	if (p.details)
		out.push(`${indent}details ${p.actor}: ${encodeLabel(p.details)}`);
	return out;
}

/** `box Purple Label`. A label that begins with a colour name needs a
 * colour written before it, or the name would be read as the colour. */
function boxHeader(box: ParticipantBox): string {
	const label = box.label ? encodeLabel(oneLine(box.label)) : "";
	const first = /^\w+/.exec(label)?.[0] ?? "";
	const color = box.color ?? (isColorName(first) ? "transparent" : "");
	return ["box", color, label].filter(Boolean).join(" ");
}

function wrapPrefix(wrap: boolean | undefined): string {
	return wrap === undefined ? "" : wrap ? "wrap: " : "nowrap: ";
}

function autonumberText(stmt: AutonumberStatement): string {
	if (!stmt.visible) return "autonumber off";
	if (stmt.start === undefined) return "autonumber";
	return `autonumber ${stmt.start} ${stmt.step ?? 1}`;
}

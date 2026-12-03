import type { RenderDiagnostics } from "../../diagnostics.ts";
import { DiagramRenderer } from "../../DiagramRenderer.ts";
import {
	inflate,
	labelRect,
	type Pt,
	type Rect,
	rectsOverlap,
	segmentIntersectsRect,
	segmentRect,
} from "../../geometry.ts";
import { legendRows } from "../../legend.ts";
import { clamp, tenths } from "../../numbers.ts";
import {
	COLOR_CHROME_LIGHT,
	COLOR_EDGE_DASHED,
	COLOR_LABEL,
	COLOR_BACKGROUND,
	COLOR_TEXT,
	FONT_SIZE_BODY,
	FONT_SIZE_LABEL,
	FONT_SIZE_TITLE,
	PADDING_OUTER,
	STROKE_THICK,
	seriesColor,
} from "../../style.ts";
import {
	edgeLabel,
	estimateTextWidth,
	renderTitle,
	svgEsc,
	type TextAnchor,
} from "../../svg.ts";
import {
	accessibilitySource,
	encodeText,
	labelLines,
	linesHeight,
	linesWidth,
	renderLines,
	type TextLine,
	wrapLabel,
} from "../../text.ts";
import { roundTicks, tickLabels } from "./xyChartScale.ts";
import type { XyChartAST, XyPoint, XyRange } from "./xyChartTypes.ts";

/**
 * Draws an XY chart: bars and lines over one value scale.
 *
 * The plot is laid out with its top left corner at the origin. Everything
 * around it (tick labels, axis titles, point labels, the legend) is placed
 * from there and widens the bounds, and the canvas is sized to the bounds,
 * so no text is cut off.
 */

/** How long the value axis is. */
const VALUE_AXIS_LENGTH = { vertical: 240, horizontal: 420 };
/** The least and most room the x-axis takes, whatever it holds. */
const X_AXIS_LENGTH = {
	vertical: { min: 300, max: 720 },
	horizontal: { min: 120, max: 640 },
};
/** How many steps the value axis aims for. */
const VALUE_STEPS = 5;

/** A bar is no thicker than this; the rest of its slot is air. */
const BAR_THICKNESS = 24;
/** The white between the bars of one group. */
const BAR_GAP = 2;
/** How round the end of a bar that shows its value is. Its foot is square. */
const BAR_END_RADIUS = 4;
/** The share of a slot its bars may fill. */
const BAR_SHARE = 0.65;

/** A point on a line, and the white ring that keeps it clear of what it
 * lies on. */
const DOT_RADIUS = 3.5;
const DOT_RING = 1.5;
/** Points closer together than this get no dots: the line is enough. */
const DOT_SPACING = 12;

/** Between a point's mark and its label, when the label is right beside
 * it. */
const LABEL_REACH = DOT_RADIUS + DOT_RING + 4;
/** The places a label is tried in are in rings around its point: how many
 * there are, and how much further out each is than the one before. */
const LABEL_RINGS = 6;
const LABEL_RING_STEP = 16;
/** The air a label keeps between itself and everything else drawn. */
const LABEL_CLEARANCE = 2;
/** The air it keeps from the dot of a point that is not its own: more than
 * a label right beside its point has from that point's dot, so that it is
 * not taken for a neighbour's. */
const DOT_CLEARANCE = LABEL_REACH - DOT_RADIUS - DOT_RING + 1;
/** Between the end of a leader and the label it leads to. */
const LEADER_GAP = 2;
/** What text on text costs, against 1 for anything else a label could be
 * on: more than all of those together. */
const TEXT_ON_TEXT = 1_000_000;

/** Between the plot and the labels of an axis. */
const TICK_GAP = 8;
/** Between tick labels and the axis title, and above the plot's legend. */
const TITLE_GAP = 14;
/** What a label on a slanted line needs between it and the next. */
const SLANTED_SPACING = 14;

const LEGEND_ROW = 18;
const LEGEND_SWATCH = 14;
const LEGEND_SWATCH_GAP = 6;
const LEGEND_ENTRY_GAP = 18;

/** A label of an axis, and where along the axis it stands. */
type Tick = { at: number; text: string };

/** A line as drawn: its series, where its points are in the plot, and
 * whether each point has a dot. */
type DrawnLine = { series: number; places: Pt[]; dotted: boolean };

/** Which side of its point a label is on. */
type Side = "over" | "under" | "right" | "left";
/** How a label on each side may be lined up with its point. Over or under
 * it, the label is centred on the point or starts or ends at it. */
const ANCHORS: Record<Side, [TextAnchor, ...TextAnchor[]]> = {
	over: ["middle", "start", "end"],
	under: ["middle", "start", "end"],
	right: ["start"],
	left: ["end"],
};

/** A place for a point's label: where its text is anchored, the box it
 * fills, and the leader from its point when it sits away from it. */
type LabelPlace = {
	text: string;
	x: number;
	y: number;
	anchor: TextAnchor;
	rect: Rect;
	leader?: { a: Pt; b: Pt };
};
/** A point's label in its place, and whether it is clear there of
 * everything else drawn. */
type PointLabel = LabelPlace & { clear: boolean };

const labelWidth = (text: string) => estimateTextWidth(text, FONT_SIZE_LABEL);

/** A number as source: never in exponent form, which Mermaid cannot read. */
function numberSource(value: number): string {
	const text = String(value);
	return text.includes("e")
		? value.toLocaleString("en-US", {
				useGrouping: false,
				maximumFractionDigits: 20,
			})
		: text;
}

export class XyChartRenderer extends DiagramRenderer<XyChartAST> {
	protected readonly width: number;
	protected readonly height: number;
	private readonly body: string;

	private readonly vertical: boolean;
	/** The points of each series that are drawn: with categories, no more
	 * than there are categories. */
	private readonly drawn: XyPoint[][];
	/** How many places the x-axis has: its categories, or the points of
	 * the longest series. */
	private readonly slots: number;
	/** The numeric x-axis, when there are no categories: the range given,
	 * or the first series' points numbered from 1. */
	private readonly xRange: XyRange;
	/** The ticks of the value axis, which cover every value drawn. */
	private readonly valueTicks: number[];
	/** The plot's size along the x-axis and along the value axis, and as a
	 * width and height. */
	private readonly acrossLength: number;
	private readonly alongLength: number;
	private readonly w: number;
	private readonly h: number;
	/** What is drawn, as a box around the plot at (0, 0). */
	private readonly bounds: Rect;
	/** The bars, the lines and the labels of points where they are drawn:
	 * what the next label keeps clear of. */
	private readonly barRects: Rect[] = [];
	private readonly lines: DrawnLine[];
	private readonly pointLabels: PointLabel[] = [];

	constructor(ast: XyChartAST) {
		super(ast);
		this.vertical = ast.orientation === "vertical";
		const categories = ast.xAxis.categories;
		this.drawn = ast.series.map((series) =>
			categories ? series.points.slice(0, categories.length) : series.points,
		);
		const longest = Math.max(1, ...this.drawn.map((points) => points.length));
		this.slots = categories?.length ?? longest;
		this.xRange = ast.xAxis.range ?? {
			min: 1,
			max: Math.max(1, this.drawn[0]?.length ?? 1),
		};
		this.valueTicks = this.valueScale();

		const side = this.vertical ? "vertical" : "horizontal";
		this.alongLength = VALUE_AXIS_LENGTH[side];
		this.acrossLength = clamp(
			this.slots * this.slotSize(),
			X_AXIS_LENGTH[side].min,
			X_AXIS_LENGTH[side].max,
		);
		[this.w, this.h] = this.vertical
			? [this.acrossLength, this.alongLength]
			: [this.alongLength, this.acrossLength];
		this.bounds = { x: 0, y: 0, w: this.w, h: this.h };
		this.lines = this.layoutLines();

		// Back to front. The legend goes on last, above whatever the plot
		// put over its own top edge.
		const parts = [
			...this.renderGrid(),
			...this.renderBars(),
			this.renderBaseline(),
			...this.renderLines(),
			...this.renderAxes(),
			...this.renderLegend(),
		];

		const bounds = this.bounds;
		const titleWidth =
			estimateTextWidth(this.titleText() ?? "", FONT_SIZE_TITLE) * 1.06;
		this.width = Math.ceil(Math.max(bounds.w, titleWidth) + PADDING_OUTER * 2);
		this.height = Math.ceil(bounds.h + this.topOffset() + PADDING_OUTER);
		const dx = (this.width - bounds.w) / 2 - bounds.x;
		this.body = [
			renderTitle(this.titleText(), this.width / 2, PADDING_OUTER - 12),
			`<g transform="translate(${Math.round(dx)}, ${Math.round(this.topOffset() - bounds.y)})">`,
			...parts,
			"</g>",
		].join("\n");
	}

	protected renderBody(): string {
		return this.body;
	}

	/** What the plot holds, as geometry: the bars, the dots, the segments
	 * of the lines and of the leaders, and the labels of points. A line or
	 * a leader may cross any bar. */
	diagnostics(): RenderDiagnostics {
		const bars = this.barRects.map((rect, i) => ({
			id: `bar ${i + 1}`,
			rect,
			solid: true,
		}));
		const ends = bars.map(({ id }) => id);
		return {
			boxes: [
				...bars,
				...this.dotRects().map((rect, i) => ({
					id: `dot ${i + 1}`,
					rect,
					solid: false,
				})),
			],
			segments: [
				...this.lineSegments().map(({ series, a, b }) => ({
					edge: `line ${series + 1}`,
					ends,
					a,
					b,
				})),
				...this.pointLabels.flatMap(({ text, leader }) =>
					leader ? [{ edge: `leader of "${text}"`, ends, ...leader }] : [],
				),
			],
			labels: this.pointLabels.map(({ text, rect }) => ({ text, rect })),
			markers: [],
		};
	}

	toPlaintext(): string {
		const { ast } = this;
		const quote = (text: string) => `"${encodeText(text)}"`;
		const range = (r: XyRange) =>
			`${numberSource(r.min)} --> ${numberSource(r.max)}`;
		const statement = (...parts: Array<string | undefined>) =>
			`  ${parts.filter(Boolean).join(" ")}`;

		const lines = [this.vertical ? "xychart" : "xychart horizontal"];
		if (ast.title) lines.push(statement("title", quote(ast.title)));
		lines.push(...accessibilitySource(ast));
		const { xAxis, yAxis } = ast;
		if (xAxis.title || xAxis.categories || xAxis.range) {
			lines.push(
				statement(
					"x-axis",
					xAxis.title && quote(xAxis.title),
					xAxis.categories && `[${xAxis.categories.map(quote).join(", ")}]`,
					xAxis.range && range(xAxis.range),
				),
			);
		}
		if (yAxis.title || yAxis.range) {
			lines.push(
				statement(
					"y-axis",
					yAxis.title && quote(yAxis.title),
					yAxis.range && range(yAxis.range),
				),
			);
		}
		for (const series of ast.series) {
			const points = series.points.map((point) =>
				point.label
					? `${numberSource(point.value)} ${quote(point.label)}`
					: numberSource(point.value),
			);
			lines.push(
				statement(
					series.kind,
					series.title && quote(series.title),
					`[${points.join(", ")}]`,
				),
			);
		}
		return lines.join("\n");
	}

	// ─── Scales ──────────────────────────────────────────────────────────────

	/** Round ticks that cover every value drawn and the range the y-axis
	 * was given, and zero when there are bars, which grow from it. */
	private valueScale(): number[] {
		const { range } = this.ast.yAxis;
		const values = [
			...this.drawn.flat().map((point) => point.value),
			...(range ? [range.min, range.max] : []),
			...(this.barCount() > 0 ? [0] : []),
		];
		let low = Math.min(...values);
		let high = Math.max(...values);
		if (values.length === 0) [low, high] = [0, 1];
		// One value alone is shown against zero.
		if (low === high) [low, high] = [Math.min(low, 0), Math.max(high, 0)];
		if (low === high) high = 1;
		return roundTicks(low, high, VALUE_STEPS, { cover: true });
	}

	private barCount(): number {
		return this.ast.series.filter((series) => series.kind === "bar").length;
	}

	/** The room one place on the x-axis asks for: its group of bars, its
	 * category's name, and the labels of the points over it. */
	private slotSize(): number {
		const bars = this.barCount();
		const forBars = bars > 0 ? bars * (BAR_THICKNESS + BAR_GAP) + 16 : 28;
		if (!this.vertical) return clamp(forBars, 26, 96);
		const widest = (texts: Array<string | undefined>) =>
			Math.max(0, ...texts.map((text) => labelWidth(text ?? "")));
		const forName = Math.min(
			widest(this.ast.xAxis.categories ?? []) + TICK_GAP,
			96,
		);
		const forPointLabels =
			widest(this.drawn.flat().map((point) => point.label)) + TICK_GAP;
		return clamp(Math.max(forBars, forName, forPointLabels), 28, 110);
	}

	/** Where a share of the way along the x-axis is, in pixels from its
	 * start. The axis is divided into equal slots, and the first and last
	 * places are at the middle of the first and last slot. */
	private across(share: number): number {
		const inset = this.acrossLength / (2 * this.slots);
		return inset + share * (this.acrossLength - 2 * inset);
	}

	/** How far along the x-axis point `index` of `count` is. Categories
	 * take their slots in order; over a numeric range a series is spread
	 * evenly from end to end, as Mermaid spreads it. */
	private share(index: number, count: number): number {
		if (this.ast.xAxis.categories) {
			return this.slots > 1 ? index / (this.slots - 1) : 0.5;
		}
		return count > 1 ? index / (count - 1) : 0;
	}

	/** Where a value is on the value axis, in pixels from its low end. */
	private along(value: number): number {
		const low = this.valueTicks[0] ?? 0;
		const high = this.valueTicks.at(-1) ?? 1;
		return ((value - low) / (high - low || 1)) * this.alongLength;
	}

	/** A place on the x-axis and a place on the value axis, both in pixels,
	 * as a point of the plot. The x-axis runs left to right in a vertical
	 * chart and top to bottom in a horizontal one. */
	private xy(across: number, along: number): [x: number, y: number] {
		return this.vertical ? [across, this.alongLength - along] : [along, across];
	}

	/** Widen the bounds to take in `rect`. */
	private grow(rect: Rect): void {
		const b = this.bounds;
		const right = Math.max(b.x + b.w, rect.x + rect.w);
		const bottom = Math.max(b.y + b.h, rect.y + rect.h);
		b.x = Math.min(b.x, rect.x);
		b.y = Math.min(b.y, rect.y);
		b.w = right - b.x;
		b.h = bottom - b.y;
	}

	/** A label at its baseline, which the bounds widen to hold. */
	private label(
		text: string,
		x: number,
		y: number,
		anchor: TextAnchor = "start",
	): string {
		this.grow(labelRect(text, x, y, anchor));
		return edgeLabel(x, y, text, anchor);
	}

	/** The x value a point of a numeric axis stands at, or its category. */
	private placeName(index: number, count: number): string {
		const category = this.ast.xAxis.categories?.[index];
		if (category !== undefined) return category;
		const { min, max } = this.xRange;
		const x = min + this.share(index, count) * (max - min);
		return String(Number(x.toFixed(3)));
	}

	/** What a series is called: its title, or its kind and number. */
	private seriesName(index: number): string {
		const series = this.ast.series[index];
		if (!series) return "";
		if (series.title) return series.title;
		const number = this.ast.series
			.slice(0, index + 1)
			.filter((other) => other.kind === series.kind).length;
		return `${series.kind === "bar" ? "Bar" : "Line"} ${number}`;
	}

	/** What a mark shows when pointed at: its place and value, and its
	 * series when there is more than one. */
	private tooltip(series: number, index: number): string {
		const points = this.drawn[series] ?? [];
		const place = `${this.placeName(index, points.length)}: ${points[index]?.value}`;
		const text =
			this.ast.series.length > 1
				? `${this.seriesName(series)}, ${place}`
				: place;
		return `<title>${svgEsc(text)}</title>`;
	}

	// ─── Plot ────────────────────────────────────────────────────────────────

	/** A hairline at each tick of the value axis. */
	private renderGrid(): string[] {
		return this.valueTicks.map((tick) =>
			this.rule(this.along(tick), COLOR_CHROME_LIGHT),
		);
	}

	/** The line the bars stand on: zero, or the low end of an axis that
	 * does not reach zero. */
	private renderBaseline(): string {
		return this.rule(this.foot(), COLOR_EDGE_DASHED);
	}

	/** Where on the value axis that line is. */
	private foot(): number {
		const low = this.valueTicks[0] ?? 0;
		const high = this.valueTicks.at(-1) ?? 1;
		return this.along(clamp(0, low, high));
	}

	/** A line across the plot at one place on the value axis. */
	private rule(along: number, color: string): string {
		const [x1, y1] = this.xy(0, along);
		const [x2, y2] = this.vertical ? [this.w, y1] : [x1, this.h];
		return `<line x1="${tenths(x1)}" y1="${tenths(y1)}" x2="${tenths(x2)}" y2="${tenths(y2)}" stroke="${color}" stroke-width="1"/>`;
	}

	/** Bars, side by side where several series share a place. */
	private renderBars(): string[] {
		const count = this.barCount();
		const slot = this.acrossLength / this.slots;
		const thickness = clamp(
			(slot * BAR_SHARE - (count - 1) * BAR_GAP) / count,
			1,
			BAR_THICKNESS,
		);
		const foot = this.along(0);
		const out: string[] = [];
		let nth = 0;
		this.ast.series.forEach((series, s) => {
			if (series.kind !== "bar") return;
			const offset =
				(nth - (count - 1) / 2) * (thickness + BAR_GAP) - thickness / 2;
			nth += 1;
			const points = this.drawn[s] ?? [];
			points.forEach((point, i) => {
				if (point.value === 0) return;
				const start = this.across(this.share(i, points.length)) + offset;
				const end = this.along(point.value);
				const d = this.barPath(start, thickness, foot, end);
				const [x1, y1] = this.xy(start, foot);
				const [x2, y2] = this.xy(start + thickness, end);
				this.barRects.push({
					x: Math.min(x1, x2),
					y: Math.min(y1, y2),
					w: Math.abs(x2 - x1),
					h: Math.abs(y2 - y1),
				});
				out.push(
					`<path d="${d}" fill="${seriesColor(s)}">${this.tooltip(s, i)}</path>`,
				);
			});
		});
		return out;
	}

	/** A bar from its foot to its end, the end's corners rounded. */
	private barPath(
		start: number,
		thickness: number,
		foot: number,
		end: number,
	): string {
		const length = end - foot;
		const r = Math.min(BAR_END_RADIUS, thickness / 2, Math.abs(length));
		const shoulder = end - Math.sign(length) * r;
		const far = start + thickness;
		const p = (across: number, along: number) =>
			this.xy(across, along).map(tenths).join(" ");
		return [
			`M ${p(start, foot)}`,
			`L ${p(start, shoulder)}`,
			`Q ${p(start, end)} ${p(start + r, end)}`,
			`L ${p(far - r, end)}`,
			`Q ${p(far, end)} ${p(far, shoulder)}`,
			`L ${p(far, foot)}`,
			"Z",
		].join(" ");
	}

	/** Where each line's points are in the plot. */
	private layoutLines(): DrawnLine[] {
		return this.ast.series.flatMap((series, s) => {
			if (series.kind !== "line") return [];
			const points = this.drawn[s] ?? [];
			const at = (i: number) => this.across(this.share(i, points.length));
			const places = points.map((point, i) => {
				const [x, y] = this.xy(at(i), this.along(point.value));
				return { x, y };
			});
			const spacing = Math.abs(at(1) - at(0)) || Infinity;
			return [{ series: s, places, dotted: spacing >= DOT_SPACING }];
		});
	}

	/** Every stretch of every line, from one point to the next. */
	private lineSegments(): { series: number; a: Pt; b: Pt }[] {
		return this.lines.flatMap(({ series, places }) =>
			places.flatMap((b, i) => {
				const a = places[i - 1];
				return a ? [{ series, a, b }] : [];
			}),
		);
	}

	/** The box of every dot with its ring, but for any dot at one place. */
	private dotRects(but?: Pt): Rect[] {
		return this.lines.flatMap(({ places, dotted }) =>
			dotted
				? places
						.filter(({ x, y }) => x !== but?.x || y !== but.y)
						.map((place) => segmentRect(place, place, DOT_RADIUS + DOT_RING))
				: [],
		);
	}

	/** Lines, each with a dot on every point, and the labels of the
	 * points. A label that sits away from its point has a leader to it,
	 * and one that could not be put clear of everything has a white edge
	 * to stay readable over what it is on. */
	private renderLines(): string[] {
		const paths = this.lines.map(({ series, places }) => {
			const d = places
				.map(
					({ x, y }, i) => `${i === 0 ? "M" : "L"} ${tenths(x)} ${tenths(y)}`,
				)
				.join(" ");
			return `<path d="${d}" fill="none" stroke="${seriesColor(series)}" stroke-width="${STROKE_THICK}" stroke-linejoin="round" stroke-linecap="round"/>`;
		});
		const dots = this.lines.flatMap(({ series, places, dotted }) =>
			dotted
				? places.map(
						({ x, y }, i) =>
							`<circle cx="${tenths(x)}" cy="${tenths(y)}" r="${DOT_RADIUS}" fill="${seriesColor(series)}" stroke="${COLOR_BACKGROUND}" stroke-width="${DOT_RING}">${this.tooltip(series, i)}</circle>`,
					)
				: [],
		);
		// Every line is in its place before the first label is, so that a
		// label keeps clear of the lines of the series after its own too.
		for (const line of this.lines) {
			const points = this.drawn[line.series] ?? [];
			line.places.forEach((place, i) => {
				const text = points[i]?.label;
				if (text) {
					this.pointLabels.push(this.placeLabel(text, place, i, line));
				}
			});
		}
		// A leader has a white edge, like a dot's ring, to show on a bar.
		const leaders = this.pointLabels.flatMap(({ leader }) => {
			if (!leader) return [];
			const ends = `x1="${tenths(leader.a.x)}" y1="${tenths(leader.a.y)}" x2="${tenths(leader.b.x)}" y2="${tenths(leader.b.y)}"`;
			return [
				`<line ${ends} stroke="${COLOR_BACKGROUND}" stroke-width="3"/><line ${ends} stroke="${COLOR_EDGE_DASHED}" stroke-width="1"/>`,
			];
		});
		const labels = this.pointLabels.map(({ text, x, y, anchor, clear }) => {
			const label = this.label(text, x, y, anchor);
			return clear
				? label
				: `<g stroke="${COLOR_BACKGROUND}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${label}</g>`;
		});
		return [...paths, ...leaders, ...dots, ...labels];
	}

	/** Where the label of a point goes: `point` is point `index` of
	 * `line`. It takes the place nearest the point that is clear of
	 * everything drawn, or else the one that gets in the way of the least.
	 *
	 * The places are in rings around the point, each further out than the
	 * one before, and are tried from the nearest ring outward. Within a
	 * ring the first is on the side of higher values (over the point in a
	 * vertical chart, to its right in a horizontal one), then the side of
	 * lower values, which goes first where the line climbs away from the
	 * point to both its neighbours; then the two sides along the x-axis,
	 * the one before the line's start first for its first point; then the
	 * same sides with the label lined up another way. */
	private placeLabel(
		text: string,
		point: Pt,
		index: number,
		line: DrawnLine,
	): PointLabel {
		const points = this.drawn[line.series] ?? [];
		const value = points[index]?.value ?? 0;
		const neighbours = [points[index - 1], points[index + 1]].filter(
			(other) => other !== undefined,
		);
		const rising =
			neighbours.length > 0 && neighbours.every((other) => other.value > value);
		const [high, low, start, end]: [Side, Side, Side, Side] = this.vertical
			? ["over", "under", "left", "right"]
			: ["right", "left", "over", "under"];
		const sides = [
			...(rising ? [low, high] : [high, low]),
			...(index === 0 ? [start, end] : [end, start]),
		];
		const spots = [
			...sides.map((side) => ({ side, anchor: ANCHORS[side][0] })),
			...sides.flatMap((side) =>
				ANCHORS[side].slice(1).map((anchor) => ({ side, anchor })),
			),
		];
		const mark = line.dotted ? DOT_RADIUS + DOT_RING : STROKE_THICK / 2;
		const dots = this.dotRects(point);
		const segments = this.lineSegments();
		const best = Array.from({ length: LABEL_RINGS }, (_, ring) =>
			spots.map(({ side, anchor }) => {
				const distance = LABEL_REACH + ring * LABEL_RING_STEP;
				const place = this.labelAt(text, point, mark, side, anchor, distance);
				return { place, cost: this.clashes(place, dots, segments) };
			}),
		)
			.flat()
			.reduce((best, each) => (each.cost < best.cost ? each : best));
		return { ...best.place, clear: best.cost === 0 };
	}

	/** A label on one side of `point`, its box `distance` from the point.
	 * Past the nearest ring it has a leader, which runs straight from the
	 * edge of the point's mark, `mark` from its middle, toward the label. */
	private labelAt(
		text: string,
		point: Pt,
		mark: number,
		side: Side,
		anchor: TextAnchor,
		distance: number,
	): LabelPlace {
		const upright = side === "over" || side === "under";
		const sign = side === "over" || side === "left" ? -1 : 1;
		const out = (length: number): Pt =>
			upright
				? { x: point.x, y: point.y + sign * length }
				: { x: point.x + sign * length, y: point.y };
		const lean =
			anchor === "start" ? -DOT_RADIUS : anchor === "end" ? DOT_RADIUS : 0;
		// On whole pixels, where text is sharpest.
		const x = Math.round(upright ? point.x + lean : out(distance).x);
		const y = Math.round(
			side === "over"
				? point.y - distance - 2
				: side === "under"
					? point.y + distance + FONT_SIZE_LABEL
					: point.y + 4,
		);
		return {
			text,
			x,
			y,
			anchor,
			rect: labelRect(text, x, y, anchor),
			...(distance > LABEL_REACH && {
				leader: { a: out(mark), b: out(distance - LEADER_GAP) },
			}),
		};
	}

	/** How much a label in this place gets in the way: 0 when it is clear.
	 * Its box and its leader keep off every stretch of every line, the
	 * `dots` of the other points, and the labels and leaders already
	 * placed. Its box also keeps off the bars and the line they stand on,
	 * which a leader may cross, and off the labels of the axes, on the left
	 * of the plot and underneath it. Text on text, another label's or an
	 * axis's, is the worst of these. */
	private clashes(
		label: LabelPlace,
		dots: Rect[],
		segments: { a: Pt; b: Pt }[],
	): number {
		const box = inflate(label.rect, LABEL_CLEARANCE);
		const leader = label.leader
			? [segmentRect(label.leader.a, label.leader.b, 0)]
			: [];
		const lead = leader.map((rect) => inflate(rect, LABEL_CLEARANCE));
		const both = [box, ...lead];
		const among = (mine: Rect[], theirs: Rect[]) =>
			theirs.filter((other) => mine.some((rect) => rectsOverlap(rect, other)))
				.length;
		const offPlot = label.rect.x < 0 || label.rect.y + label.rect.h > this.h;
		const labels = this.pointLabels.map((other) => other.rect);
		const leaders = this.pointLabels.flatMap((other) =>
			other.leader ? [segmentRect(other.leader.a, other.leader.b, 0)] : [],
		);
		const [x1, y1] = this.xy(0, this.foot());
		const [x2, y2] = this.xy(this.acrossLength, this.foot());
		const baseline = segmentRect({ x: x1, y: y1 }, { x: x2, y: y2 }, 0);
		return (
			TEXT_ON_TEXT * ((offPlot ? 1 : 0) + among([box], labels)) +
			among(lead, labels) +
			among(both, leaders) +
			among([inflate(label.rect, DOT_CLEARANCE), ...leader], dots) +
			among([box], [...this.barRects, baseline]) +
			segments.filter(({ a, b }) =>
				both.some((rect) => segmentIntersectsRect(a, b, rect)),
			).length
		);
	}

	/** The tick labels and titles of both axes. The x-axis is along the
	 * bottom of a vertical chart and down the left of a horizontal one. */
	private renderAxes(): string[] {
		const { w, h } = this;
		const { xAxis, yAxis } = this.ast;
		const valueTicks = tickLabels(this.valueTicks).map((text, i) => ({
			at: this.xy(0, this.along(this.valueTicks[i] ?? 0))[
				this.vertical ? 1 : 0
			],
			text,
		}));
		const xTicks = this.xTicks();
		const [left, bottom] = this.vertical
			? [valueTicks, xTicks]
			: [xTicks, valueTicks];
		const [leftTitle, bottomTitle] = this.vertical
			? [yAxis.title, xAxis.title]
			: [xAxis.title, yAxis.title];
		const out: string[] = [];

		for (const tick of left) {
			out.push(this.label(tick.text, -TICK_GAP, tick.at + 4, "end"));
		}
		if (leftTitle) {
			const x = this.bounds.x - TITLE_GAP;
			const half = estimateTextWidth(leftTitle, FONT_SIZE_BODY) / 2;
			out.push(
				renderLines(
					labelLines(leftTitle),
					x,
					h / 2,
					` fill="${COLOR_TEXT}" transform="rotate(-90 ${tenths(x)} ${h / 2})"`,
				),
			);
			this.grow({ x: x - 8, y: h / 2 - half, w: 8, h: half * 2 });
		}

		this.renderBottomTicks(bottom, out);
		if (bottomTitle) {
			const y = this.bounds.y + this.bounds.h + TITLE_GAP;
			const half = estimateTextWidth(bottomTitle, FONT_SIZE_BODY) / 2;
			out.push(
				renderLines(labelLines(bottomTitle), w / 2, y, ` fill="${COLOR_TEXT}"`),
			);
			this.grow({ x: w / 2 - half, y, w: half * 2, h: 8 });
		}
		return out;
	}

	/** The labels of the x-axis: every category, or round values of a
	 * numeric range, as many as have room. */
	private xTicks(): Tick[] {
		const { categories } = this.ast.xAxis;
		if (categories) {
			return categories.map((text, i) => ({
				at: this.across(this.share(i, categories.length)),
				text,
			}));
		}
		const { min, max } = this.xRange;
		const room = this.acrossLength / (this.vertical ? 56 : 28);
		const ticks = roundTicks(Math.min(min, max), Math.max(min, max), room, {
			// The points of an axis nobody wrote are counted, in whole numbers.
			minStep: this.ast.xAxis.range ? 0 : 1,
		});
		return tickLabels(ticks).map((text, i) => ({
			at: this.across(((ticks[i] ?? min) - min) / (max - min || 1)),
			text,
		}));
	}

	/** Tick labels under the plot, added to `out`: level when they fit side
	 * by side, a long one broken over lines; slanted when they do not fit,
	 * and thinned out when even slanted ones would touch. */
	private renderBottomTicks(ticks: Tick[], out: string[]): void {
		const top = this.h + TICK_GAP;
		const spacing =
			Math.abs((ticks[1]?.at ?? Infinity) - (ticks[0]?.at ?? 0)) || Infinity;
		const room = spacing - TICK_GAP;
		const level = ticks.map((tick) =>
			labelLines(wrapLabel(tick.text, room, FONT_SIZE_LABEL)),
		);
		const width = (lines: TextLine[]) => linesWidth(lines, FONT_SIZE_LABEL);
		if (level.every((lines) => width(lines) <= room)) {
			ticks.forEach((tick, i) => {
				const lines = level[i] ?? [];
				const rect = {
					x: tick.at - width(lines) / 2,
					y: top,
					w: width(lines),
					h: linesHeight(lines),
				};
				out.push(
					renderLines(
						lines,
						tick.at,
						top + rect.h / 2 - 1,
						` font-size="${FONT_SIZE_LABEL}" fill="${COLOR_LABEL}"`,
					),
				);
				this.grow(rect);
			});
			return;
		}
		const every = Math.ceil(SLANTED_SPACING / spacing);
		const y = top + 6;
		ticks.forEach((tick, i) => {
			if (i % every !== 0) return;
			const x = tick.at + 4;
			out.push(
				`<g transform="rotate(-45 ${tenths(x)} ${y})">${edgeLabel(x, y, tick.text, "end")}</g>`,
			);
			const reach = labelWidth(tick.text) * Math.SQRT1_2 + 4;
			this.grow({ x: x - reach, y: top, w: reach + 4, h: reach + 6 });
		});
	}

	// ─── Legend ──────────────────────────────────────────────────────────────

	/** A row of series names above the plot, each beside a mark of its
	 * series: for two or more series, and for one that has a title. Names
	 * that do not fit on a row go on the next. */
	private renderLegend(): string[] {
		const { series } = this.ast;
		if (series.length < 2 && !series[0]?.title) return [];
		const entries = series.map((each, s) => {
			const name = this.seriesName(s);
			const width = LEGEND_SWATCH + LEGEND_SWATCH_GAP + labelWidth(name);
			return { kind: each.kind, color: seriesColor(s), name, width };
		});
		const rows = legendRows(entries, this.w, LEGEND_ENTRY_GAP);

		const bottom = this.bounds.y - TITLE_GAP;
		const out: string[] = [];
		rows.forEach((row, r) => {
			const y = bottom - (rows.length - r - 0.5) * LEGEND_ROW;
			let x = 0;
			for (const { kind, color, name, width } of row) {
				out.push(
					kind === "bar"
						? `<rect x="${tenths(x + 2)}" y="${tenths(y - 5)}" width="10" height="10" rx="2" fill="${color}"/>`
						: `<path d="M ${tenths(x)} ${tenths(y)} h ${LEGEND_SWATCH}" stroke="${color}" stroke-width="${STROKE_THICK}" stroke-linecap="round"/><circle cx="${tenths(x + LEGEND_SWATCH / 2)}" cy="${tenths(y)}" r="3" fill="${color}"/>`,
					this.label(name, x + LEGEND_SWATCH + LEGEND_SWATCH_GAP, y + 4),
				);
				x += width + LEGEND_ENTRY_GAP;
			}
			this.grow({ x: 0, y: y - LEGEND_ROW / 2, w: 0, h: LEGEND_ROW });
		});
		return out;
	}
}

import type { RenderDiagnostics } from "../../diagnostics.ts";
import { DiagramRenderer } from "../../DiagramRenderer.ts";
import { roundedPath } from "../../edgeRouter.ts";
import type { Pt, Rect } from "../../geometry.ts";
import { frameOf } from "../../orientation.ts";
import {
	COLOR_CHROME_MID,
	COLOR_EDGE_DASHED,
	COLOR_LABEL,
	COLOR_NODE_FILL,
	COLOR_TEXT,
	FONT_SIZE_LABEL,
	FONT_SIZE_TITLE,
	RADIUS_NODE,
	STROKE_DEFAULT,
	STROKE_EMPHASIZED,
	STROKE_THICK,
	seriesColor,
	TITLE_HEIGHT,
} from "../../style.ts";
import { readableOn } from "../../styling.ts";
import { estimateTextWidth, renderTitle, svgEsc } from "../../svg.ts";
import {
	decodeText,
	labelLines,
	linesHeight,
	linesWidth,
	plainLabel,
	renderLines,
	type TextLine,
} from "../../text.ts";
import {
	buildGitGraph,
	type CommitSymbol,
	type GitCommit,
} from "./gitGraphBuilder.ts";
import { gitGraphPlaintext } from "./gitGraphPlaintext.ts";
import type { GitGraphAST } from "./gitGraphTypes.ts";

/**
 * Draws a git graph: a lane for each branch, with its name on a label at
 * its start, and the commits as symbols on their lanes in the order they
 * were made.
 *
 * The layout is worked out along two axes whichever way the graph runs.
 * *Along* is the way the commits run: each commit has a slot of its own
 * there, long enough for its text. *Across* is the way the lanes are
 * stacked: each lane is as deep as the text of its commits needs, with a
 * clear strip between it and the next. So text never meets other text. A
 * line changes lanes inside the slot of the commit it leaves or the one it
 * arrives at, past that commit's symbol and text, where nothing else is.
 */

// ─── Layout constants ────────────────────────────────────────────────────────

/** Space around the graph. */
const MARGIN = 20;
/** Radius of a commit's symbol. */
const COMMIT_RADIUS = 8;
/** The least room a commit takes along the graph. */
const SLOT_MIN = 40;
/** Clear space between the text of one commit and of the next. Lines
 * change lanes in it: one leaving a commit and one arriving at the next
 * each keep to their own half. */
const SLOT_GAP = 24;
/** How near a commit a line may change lanes: far enough for its corner
 * to straighten before the symbol. */
const TURN_MIN = 15;
/** Space between a line that changes lanes and the text it passes. */
const TURN_CLEAR = 6;
/** Radius of the corners of a line that changes lanes. */
const CORNER = 8;
/** Clear strip between two lanes. A line that can use neither lane runs
 * along its middle. */
const LANE_GAP = 14;
/** The least room a lane takes on either side of its line. */
const LANE_MIN = COMMIT_RADIUS + 6;
/** Space between a commit's symbol and its text. */
const TEXT_OFFSET = 5;
/** Height of a commit's id. */
const LABEL_HEIGHT = FONT_SIZE_LABEL + 2;
const TAG_HEIGHT = 16;
/** Space between two tags of one commit. */
const TAG_GAP = 3;
/** Width of a tag's pointed end. */
const TAG_POINT = 8;
/** Space after a tag's text. */
const TAG_PAD = 4;
const PILL_PAD_X = 8;
const PILL_PAD_Y = 4;
/** Space between the branch labels and the first commit. */
const HEAD_GAP = 12;

// ─── Layout types ────────────────────────────────────────────────────────────

/** A branch's lane. */
interface Lane {
	name: string;
	color: string;
	/** The branch name, on its label. */
	lines: TextLine[];
	labelWidth: number;
	labelHeight: number;
	/** Room across the lane before its line and after it. */
	before: number;
	after: number;
	/** Where its line is, across. */
	center: number;
	/** The slots of its commits. */
	slots: number[];
}

/** A commit in its slot. */
interface Node {
	commit: GitCommit;
	lane: Lane;
	slot: number;
	/** Its id as drawn, or nothing. */
	label: string;
	labelWidth: number;
	tags: Array<{ text: string; width: number }>;
	/** The room its text takes on the side of its lane that comes first
	 * across the graph, and on the other: how far along, and how far
	 * across. Zero where it has no text. */
	textAlong: [number, number];
	textAcross: [number, number];
	/** Where its slot starts along the graph, and how long it is. */
	start: number;
	length: number;
}

/** A line from a commit to one that follows it. */
interface Link {
	from: Node;
	to: Node;
	/** `history`: to the next commit of a branch. `merge`: from the head a
	 * merge joined. `pick`: from the commit a cherry-pick copied. */
	kind: "history" | "merge" | "pick";
	points: Pt[];
}

function tagStack(count: number): number {
	return count * TAG_HEIGHT + Math.max(0, count - 1) * TAG_GAP;
}

function textOf(written: string): string {
	return plainLabel(decodeText(written));
}

export class GitGraphRenderer extends DiagramRenderer<GitGraphAST> {
	protected readonly width: number;
	protected readonly height: number;
	private readonly body: string;
	private readonly drawn: RenderDiagnostics = {
		boxes: [],
		segments: [],
		labels: [],
		markers: [],
	};
	/** True when the commits run left to right, so text sits above and
	 * below a lane; otherwise it sits to its left and right. */
	private readonly horizontal: boolean;
	private readonly lanes: Lane[];
	private readonly nodes: Node[];
	/** How far the branch labels reach along the graph. */
	private readonly head: number;
	/** A point of the layout, on the screen. */
	private readonly at: (across: number, along: number) => Pt;

	constructor(ast: GitGraphAST) {
		super(ast);
		const graph = buildGitGraph(ast);
		this.horizontal = ast.direction === "LR";

		this.lanes = graph.branches.map((branch, index) => {
			const lines = labelLines(decodeText(branch.name));
			return {
				name: branch.name,
				color: seriesColor(index),
				lines,
				labelWidth: Math.ceil(linesWidth(lines)) + PILL_PAD_X * 2,
				labelHeight: linesHeight(lines) + PILL_PAD_Y * 2,
				before: 0,
				after: 0,
				center: 0,
				slots: [],
			};
		});
		const laneOf = new Map(this.lanes.map((lane) => [lane.name, lane]));
		this.nodes = [];
		for (const commit of graph.commits) {
			const lane = laneOf.get(commit.branch);
			if (!lane) continue;
			const label = commit.label === undefined ? "" : textOf(commit.label);
			const labelWidth = Math.ceil(estimateTextWidth(label, FONT_SIZE_LABEL));
			const tags = commit.tags.map(textOf).map((text) => ({
				text,
				width:
					TAG_POINT +
					Math.ceil(estimateTextWidth(text, FONT_SIZE_LABEL)) +
					TAG_PAD,
			}));
			const labelHeight = label ? LABEL_HEIGHT : 0;
			const tagsWidth = Math.max(0, ...tags.map((tag) => tag.width));
			const tagsHeight = tagStack(tags.length);
			const slot = this.nodes.length;
			lane.slots.push(slot);
			// Left to right, tags go above a lane and ids below it; otherwise
			// ids go to its left and tags to its right.
			this.nodes.push({
				commit,
				lane,
				slot,
				label,
				labelWidth,
				tags,
				textAlong: this.horizontal
					? [tagsWidth, labelWidth]
					: [labelHeight, tagsHeight],
				textAcross: this.horizontal
					? [tagsHeight, labelHeight]
					: [labelWidth, tagsWidth],
				start: 0,
				length: 0,
			});
		}

		this.head = Math.max(
			...this.lanes.map((lane) =>
				this.horizontal ? lane.labelWidth : lane.labelHeight,
			),
		);
		const along = this.placeSlots();
		const across = this.placeLanes();
		const graphWidth = this.horizontal ? along : across;
		const graphHeight = this.horizontal ? across : along;
		const titleWidth = Math.ceil(
			estimateTextWidth(this.titleText() ?? "", FONT_SIZE_TITLE),
		);
		this.width = Math.max(graphWidth, titleWidth) + MARGIN * 2;
		this.height =
			graphHeight + MARGIN * 2 + (this.hasTitle() ? TITLE_HEIGHT : 0);
		const left = (this.width - graphWidth) / 2;
		const top = this.height - MARGIN - graphHeight;
		const frame = frameOf(ast.direction, graphWidth, graphHeight);
		this.at = (acrossAt, alongAt) => {
			const [x, y] = frame.toScreen(acrossAt, alongAt);
			return { x: left + x, y: top + y };
		};
		this.body = this.draw(along);
	}

	protected renderBody(): string {
		return this.body;
	}

	toPlaintext(): string {
		return gitGraphPlaintext(this.ast);
	}

	/** What was drawn, for the overlap check. */
	diagnostics(): RenderDiagnostics {
		return this.drawn;
	}

	// ─── Layout ──────────────────────────────────────────────────────────────

	/** Give every commit its slot along the graph. Returns the length of
	 * the graph that way. */
	private placeSlots(): number {
		let along = this.head + HEAD_GAP;
		for (const node of this.nodes) {
			node.start = along;
			node.length = Math.max(SLOT_MIN, Math.max(...node.textAlong) + SLOT_GAP);
			along += node.length;
		}
		return this.nodes.length > 0 ? along : along + SLOT_MIN;
	}

	/** Give every lane its room and its place across the graph. Returns
	 * the breadth of the graph that way. */
	private placeLanes(): number {
		for (const lane of this.lanes) {
			const half = (this.horizontal ? lane.labelHeight : lane.labelWidth) / 2;
			lane.before = Math.max(LANE_MIN, half);
			lane.after = Math.max(LANE_MIN, half);
		}
		const reach = COMMIT_RADIUS + TEXT_OFFSET;
		for (const { lane, textAcross } of this.nodes) {
			const [before, after] = textAcross;
			if (before > 0) lane.before = Math.max(lane.before, reach + before);
			if (after > 0) lane.after = Math.max(lane.after, reach + after);
		}
		let across = 0;
		for (const lane of this.lanes) {
			lane.center = across + lane.before;
			across = lane.center + lane.after + LANE_GAP;
		}
		return across - LANE_GAP;
	}

	/** The middle of a commit's slot. */
	private middle(node: Node): number {
		return node.start + node.length / 2;
	}

	/** How far along from a commit's middle a line can change lanes on one
	 * side of it: past its symbol, and past its text on that side. */
	private turn(node: Node, side: 0 | 1): number {
		return Math.max(TURN_MIN, node.textAlong[side] / 2 + TURN_CLEAR);
	}

	/** True when `lane` has no commit in a slot between the two. */
	private clear(lane: Lane, from: number, to: number): boolean {
		return !lane.slots.some((slot) => slot > from && slot < to);
	}

	/** The line from a commit to one that follows it, as points of the
	 * layout. A line between lanes turns once, in a slot of one of its two
	 * commits, which holds nothing else: just after its first commit when
	 * `early`, just before its last otherwise, if the lane it then runs
	 * along is clear; failing both, it runs along the strip beside the lane
	 * it is going to. Undefined when the line would not show: one that runs
	 * back, or along a lane through its other commits. */
	private route(
		from: Node,
		to: Node,
		early: boolean,
	): Array<[number, number]> | undefined {
		if (from.slot >= to.slot) return undefined;
		const a = from.lane.center;
		const b = to.lane.center;
		const start = this.middle(from);
		const end = this.middle(to);
		if (from.lane === to.lane) {
			return this.clear(from.lane, from.slot, to.slot)
				? [
						[a, start],
						[a, end],
					]
				: undefined;
		}
		const leave = start + this.turn(from, a < b ? 1 : 0);
		const arrive = end - this.turn(to, a < b ? 0 : 1);
		const canLeave = this.clear(to.lane, from.slot, to.slot);
		const canArrive = this.clear(from.lane, from.slot, to.slot);
		if (canLeave && (early || !canArrive)) {
			return [
				[a, start],
				[a, leave],
				[b, leave],
				[b, end],
			];
		}
		if (canArrive) {
			return [
				[a, start],
				[a, arrive],
				[b, arrive],
				[b, end],
			];
		}
		const strip =
			a < b
				? b - to.lane.before - LANE_GAP / 2
				: b + to.lane.after + LANE_GAP / 2;
		return [
			[a, start],
			[a, leave],
			[strip, leave],
			[strip, arrive],
			[b, arrive],
			[b, end],
		];
	}

	private links(): Link[] {
		const byId = new Map(this.nodes.map((node) => [node.commit.id, node]));
		const links: Link[] = [];
		for (const to of this.nodes) {
			for (const [index, id] of to.commit.parents.entries()) {
				const from = byId.get(id);
				if (!from) continue;
				const kind =
					index === 0
						? "history"
						: to.commit.made === "cherry-pick"
							? "pick"
							: "merge";
				const points = this.route(from, to, kind === "history");
				if (!points) continue;
				links.push({
					from,
					to,
					kind,
					points: points.map(([across, along]) => this.at(across, along)),
				});
			}
		}
		return links;
	}

	// ─── Drawing ─────────────────────────────────────────────────────────────

	/** Everything drawn, back to front. `along` is the length of the graph
	 * the way the commits run. */
	private draw(along: number): string {
		const { width } = this;
		const guides: string[] = [];
		const pills: string[] = [];
		for (const lane of this.lanes) {
			const from = this.at(lane.center, this.head);
			const to = this.at(lane.center, along);
			guides.push(
				`<line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="${lane.color}" stroke-width="${STROKE_DEFAULT}" stroke-dasharray="2,3"/>`,
			);
			pills.push(this.drawBranchLabel(lane));
		}

		// A cherry-pick's line to what it copied goes under the lines of
		// history; where history changes lanes it goes under the lanes'
		// own lines.
		const order = { pick: 0, merge: 1, history: 2 };
		const links = this.links().sort(
			(a, b) =>
				order[a.kind] - order[b.kind] ||
				Number(a.from.lane === a.to.lane) - Number(b.from.lane === b.to.lane),
		);
		const lines = links.map((link) => this.drawLink(link));

		const commits = this.nodes.map((node) => this.drawCommit(node));
		return [
			renderTitle(this.titleText(), width / 2, MARGIN),
			...guides,
			...lines,
			...commits,
			...pills,
		]
			.filter(Boolean)
			.join("\n");
	}

	/** A branch's name on a label in its color, at the start of its lane. */
	private drawBranchLabel(lane: Lane): string {
		const { labelWidth: w, labelHeight: h } = lane;
		const center = this.at(
			lane.center,
			this.head - (this.horizontal ? w : h) / 2,
		);
		const rect = { x: center.x - w / 2, y: center.y - h / 2, w, h };
		this.drawn.boxes.push({
			id: `branch ${lane.name}`,
			rect,
			solid: true,
		});
		return [
			`<rect x="${rect.x}" y="${rect.y}" width="${w}" height="${h}" rx="${RADIUS_NODE}" ry="${RADIUS_NODE}" fill="${lane.color}"/>`,
			renderLines(
				lane.lines,
				center.x,
				center.y,
				` fill="${readableOn(lane.color)}"`,
			),
		].join("");
	}

	private drawLink(link: Link): string {
		const edge = `${link.from.commit.id} to ${link.to.commit.id}`;
		for (let i = 1; i < link.points.length; i++) {
			this.drawn.segments.push({
				edge,
				ends: [commitBox(link.from), commitBox(link.to)],
				a: link.points[i - 1] as Pt,
				b: link.points[i] as Pt,
			});
		}
		const d = roundedPath(link.points, CORNER);
		if (link.kind === "pick") {
			return `<path d="${d}" fill="none" stroke="${COLOR_EDGE_DASHED}" stroke-width="${STROKE_EMPHASIZED}" stroke-dasharray="4,3"/>`;
		}
		// A merge's line is the branch it brings in; any other line is the
		// branch of the commit it leads to.
		const lane = link.kind === "merge" ? link.from.lane : link.to.lane;
		return `<path d="${d}" fill="none" stroke="${lane.color}" stroke-width="${STROKE_THICK}"/>`;
	}

	/** A commit: its symbol on its lane, its id on one side of the lane,
	 * and its tags on the other. */
	private drawCommit(node: Node): string {
		const { commit, lane } = node;
		const { x, y } = this.at(lane.center, this.middle(node));
		const r = COMMIT_RADIUS;
		const reach = r + TEXT_OFFSET;
		this.drawn.boxes.push({
			id: commitBox(node),
			rect: { x: x - r, y: y - r, w: r * 2, h: r * 2 },
			solid: true,
		});
		const parts = [
			commit.message ? `<title>${svgEsc(commit.message)}</title>` : "",
			commitSymbol(commit.symbol, x, y, lane.color),
		];

		if (node.label) {
			const w = node.labelWidth;
			const rect = this.horizontal
				? { x: x - w / 2, y: y + reach, w, h: LABEL_HEIGHT }
				: { x: x - reach - w, y: y - LABEL_HEIGHT / 2, w, h: LABEL_HEIGHT };
			this.drawn.labels.push({ text: node.label, rect });
			parts.push(
				`<text x="${rect.x + w / 2}" y="${rect.y + FONT_SIZE_LABEL - 1}" text-anchor="middle" font-size="${FONT_SIZE_LABEL}" fill="${COLOR_LABEL}">${svgEsc(node.label)}</text>`,
			);
		}

		// Tags read down the page in the order written.
		const stack = tagStack(node.tags.length);
		for (const [index, tag] of node.tags.entries()) {
			const down = index * (TAG_HEIGHT + TAG_GAP);
			const rect = this.horizontal
				? {
						x: x - tag.width / 2,
						y: y - reach - stack + down,
						w: tag.width,
						h: TAG_HEIGHT,
					}
				: {
						x: x + reach,
						y: y - stack / 2 + down,
						w: tag.width,
						h: TAG_HEIGHT,
					};
			this.drawn.labels.push({ text: tag.text, rect });
			parts.push(drawTag(tag.text, rect));
		}
		return `<g>${parts.join("")}</g>`;
	}
}

function commitBox(node: Node): string {
	return `commit ${node.commit.id}`;
}

/** A tag: a label with a pointed end and a hole to hang it by. */
function drawTag(text: string, rect: Rect): string {
	const { x, y, w, h } = rect;
	const middle = y + h / 2;
	const outline = [
		`${x},${middle}`,
		`${x + TAG_POINT - 2},${y}`,
		`${x + w},${y}`,
		`${x + w},${y + h}`,
		`${x + TAG_POINT - 2},${y + h}`,
	].join(" ");
	return [
		`<polygon points="${outline}" fill="${COLOR_NODE_FILL}" stroke="${COLOR_CHROME_MID}" stroke-width="${STROKE_DEFAULT}" stroke-linejoin="round"/>`,
		`<circle cx="${x + TAG_POINT - 2}" cy="${middle}" r="1.5" fill="${COLOR_CHROME_MID}"/>`,
		`<text x="${x + TAG_POINT + 2}" y="${middle + 4}" font-size="${FONT_SIZE_LABEL}" fill="${COLOR_TEXT}">${svgEsc(text)}</text>`,
	].join("");
}

/** A commit's symbol at (`x`, `y`), in its branch's color. Each kind has
 * a shape of its own: a disc for a plain commit, a disc with a cross for
 * a reverse commit, a square for a highlighted one, a disc with a ring
 * for a merge, and a disc with a pair of cherries for a cherry-pick. */
function commitSymbol(
	symbol: CommitSymbol,
	x: number,
	y: number,
	color: string,
): string {
	const r = COMMIT_RADIUS;
	const ink = readableOn(color);
	const paper = `stroke="${COLOR_NODE_FILL}" stroke-width="${STROKE_EMPHASIZED}"`;
	const pen = `fill="none" stroke="${ink}" stroke-width="${STROKE_EMPHASIZED}"`;
	const disc = `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" ${paper}/>`;
	switch (symbol) {
		case "NORMAL":
			return disc;
		case "REVERSE": {
			const d = 3.5;
			return `${disc}<path d="M ${x - d} ${y - d} L ${x + d} ${y + d} M ${x - d} ${y + d} L ${x + d} ${y - d}" ${pen} stroke-linecap="round"/>`;
		}
		case "HIGHLIGHT": {
			const inner = r - 3.5;
			return [
				`<rect x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}" fill="${color}" ${paper}/>`,
				`<rect x="${x - inner}" y="${y - inner}" width="${inner * 2}" height="${inner * 2}" ${pen}/>`,
			].join("");
		}
		case "MERGE":
			return `${disc}<circle cx="${x}" cy="${y}" r="${r - 3.5}" ${pen}/>`;
		case "CHERRY_PICK":
			// Two cherries on stalks that meet at the top.
			return [
				disc,
				`<path d="M ${x - 2.5} ${y + 1.5} L ${x + 0.5} ${y - 4.5} L ${x + 2.5} ${y + 1.5}" fill="none" stroke="${ink}" stroke-width="${STROKE_DEFAULT}" stroke-linejoin="round"/>`,
				`<circle cx="${x - 2.5}" cy="${y + 2.5}" r="2" fill="${ink}"/>`,
				`<circle cx="${x + 2.5}" cy="${y + 2.5}" r="2" fill="${ink}"/>`,
			].join("");
	}
}

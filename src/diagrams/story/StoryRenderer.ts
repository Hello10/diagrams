import type { RenderDiagnostics } from "../../diagnostics.ts";
import { DiagramRenderer } from "../../DiagramRenderer.ts";
import {
	COLOR_CHROME_LIGHT,
	COLOR_COMPOUND_HEADER_FILL,
	COLOR_EDGE,
	COLOR_EDGE_DASHED,
	COLOR_NODE_FILL,
	COLOR_SUBDUED,
	COLOR_SUBGRAPH_BORDER,
	COLOR_SUBGRAPH_FILL,
	COLOR_TEXT,
	COLOR_TEXT_ON_DARK,
	FONT_MONO,
	FONT_SIZE_LABEL,
	PADDING_OUTER,
	RADIUS_COMPOUND,
	RADIUS_NODE,
} from "../../style.ts";
import {
	arrowMarker,
	proseWidth,
	renderCompoundFrame,
	renderTitle,
	svgEsc,
} from "../../svg.ts";
import type { Identity, RenderOptions } from "../../types.ts";
import {
	type StoryAST,
	type StoryExpr,
	type StoryPart,
	type StoryScenario,
	storyRuns,
} from "./storyTypes.ts";

// ─── Layout constants (diagram-specific) ────────────────────────────────────

/** The narrowest each column is; one widens to fit what cannot wrap. */
const COLUMN_WIDTHS = [210, 240, 250] as const;
const COLUMN_GAP = 40;
const COLUMN_NAMES = ["GIVEN", "WHEN", "THEN"] as const;
const STORY_NAMES = ["PERSONA", "ACTION", "BENEFIT"] as const;

/** The one space a box is set with: between its edge and what it holds,
 * and between a line of text and a rule, above it or below. */
const BOX_PAD = 14;
/** The bar across the top of a box, with the step's name in it. */
const BOX_HEADER = 22;
/** A line of text. It is taller than the text needs, so a chip on one
 * line clears the line above it and the line below. */
const LINE = 20;
/** From the top of a line down to the baseline of its text. */
const BASELINE = 14;
/** Between two words, and either side of a chip or a badge. */
const SPACE = 4;

const CHIP_HEIGHT = 16;
const CHIP_PAD = 6;
const CHIP_FONT = 10.5;
const BADGE_HEIGHT = 14;
/** Either side of a badge's word. */
const BADGE_PAD = 6;

/** The strip the AND or OR between two conditions is in: its rule, and
 * the space either side of it. */
const DIVIDER = 2 * BOX_PAD;
/** Between a group's frame and what it holds. */
const GROUP_PAD = BOX_PAD;
/** Above and below a group's frame: the room a line of text has above
 * and below its letters, so a frame sits as far from a rule as text does. */
const GROUP_GAP = 4;

/** From the top of a row down to the arrows between its boxes. */
const ARROW_Y = BOX_HEADER / 2;
/** Between two acts of one scenario; the line from a `then` to the next
 * `when` turns in it. */
const ACT_GAP = 32;
const SCENARIO_GAP = 30;
const SCENARIO_TITLE = 26;
/** The strip the band's three names are in. */
const STORY_HEADER = 24;
const STORY_BOTTOM = 8;
const SMALL_CAPS = 9.5;

/** Something set in a line: words, a NOT, or a reference. */
type Item = { width: number; tight: boolean } & (
	| { kind: "text"; text: string }
	| { kind: "not" }
	| { kind: "chip"; label: string; identity: Identity }
);

/** Something laid out to a width: how tall it came out, and how to draw
 * it with its top left corner at a point. */
type Laid = { height: number; draw: (x: number, y: number) => string };

type Box = { x: number; y: number; width: number; height: number; id: string };
type Arrow = { id: string; points: [number, number][]; ends: string[] };

export class StoryRenderer extends DiagramRenderer<StoryAST> {
	protected readonly width: number;
	protected readonly height: number;

	private readonly options: RenderOptions;
	private readonly columns: { x: number; width: number }[];
	private readonly body: string[] = [];
	private readonly boxes: Box[] = [];
	private readonly arrows: Arrow[] = [];

	constructor(ast: StoryAST, options: RenderOptions = {}) {
		super(ast);
		this.options = options;

		const steps = [0, 1, 2].map((column) =>
			ast.scenarios.flatMap((scenario) =>
				column === 0
					? [scenario.given]
					: scenario.acts.map((act) => (column === 1 ? act.when : act.then)),
			),
		);
		const prose = [ast.persona, ast.action, ast.benefit];
		let x = PADDING_OUTER;
		this.columns = COLUMN_WIDTHS.map((narrowest, column) => {
			const needed = Math.max(
				0,
				...(steps[column] as StoryExpr[]).map((step) => this.minWidth(step)),
				this.minWidth({ kind: "condition", parts: prose[column] ?? [] }),
			);
			const width = Math.max(narrowest, Math.ceil(needed) + 2 * BOX_PAD);
			const at = { x, width };
			x += width + COLUMN_GAP;
			return at;
		});
		this.width = x - COLUMN_GAP + PADDING_OUTER;

		let y = this.topOffset();
		y = this.layoutStory(y);
		for (const scenario of ast.scenarios) {
			y = this.layoutScenario(scenario, y + SCENARIO_GAP);
		}
		this.height = y + PADDING_OUTER;
	}

	// ─── Layout ──────────────────────────────────────────────────────────────

	/** The band that says who wants this, what they do, and what they get,
	 * each over the column it leads to. */
	private layoutStory(top: number): number {
		const cells = [this.ast.persona, this.ast.action, this.ast.benefit].map(
			(parts, column) =>
				this.layoutLines(
					this.items(parts),
					(this.columns[column]?.width ?? 0) - 2 * BOX_PAD,
				),
		);
		const height =
			STORY_HEADER +
			Math.max(...cells.map((cell) => cell.height)) +
			STORY_BOTTOM;
		const left = PADDING_OUTER;
		this.body.push(
			`<rect x="${left}" y="${top}" width="${this.width - 2 * PADDING_OUTER}" height="${height}" rx="${RADIUS_COMPOUND}" fill="${COLOR_SUBGRAPH_FILL}"/>`,
		);
		cells.forEach((cell, column) => {
			const x = (this.columns[column]?.x ?? 0) + BOX_PAD;
			this.body.push(
				smallCaps(STORY_NAMES[column] as string, x, top + 15),
				cell.draw(x, top + STORY_HEADER),
			);
		});
		return top + height;
	}

	private layoutScenario(scenario: StoryScenario, top: number): number {
		const [given, when, then] = this.columns as [Column, Column, Column];
		const runs = storyRuns(scenario);
		const meta = `${scenario.verification}${runs > 1 ? ` · ${runs} runs` : ""}`;
		const parts: string[] = [
			`<text x="${given.x}" y="${top + 14}" font-weight="bold" style="font-size:13px" fill="${COLOR_TEXT}">${this.linked({ kind: "scenario", name: scenario.name }, svgEsc(scenario.name))}</text>`,
			`<text x="${then.x + then.width}" y="${top + 14}" text-anchor="end" style="font-size:${FONT_SIZE_LABEL}px" fill="${COLOR_SUBDUED}">${svgEsc(meta)}</text>`,
		];
		const key = `${this.boxes.length}`;
		let y = top + SCENARIO_TITLE;
		let before: Box | undefined;
		scenario.acts.forEach((act, index) => {
			const drawn = [
				index === 0
					? this.box(scenario.given, given, y, 0, `${key}.given`)
					: undefined,
				this.box(act.when, when, y, 1, `${key}.when${index}`),
				this.box(act.then, then, y, 2, `${key}.then${index}`, act.emits),
			];
			const [givenBox, whenBox, thenBox] = drawn.map((box) => box?.box);
			parts.push(...drawn.map((box) => box?.svg ?? ""));
			if (givenBox && whenBox) {
				parts.push(
					this.arrow(givenBox, whenBox, [
						[givenBox.x + givenBox.width, y + ARROW_Y],
						[whenBox.x, y + ARROW_Y],
					]),
				);
			}
			if (whenBox && thenBox) {
				parts.push(
					this.arrow(whenBox, thenBox, [
						[whenBox.x + whenBox.width, y + ARROW_Y],
						[thenBox.x, y + ARROW_Y],
					]),
				);
			}
			if (before && whenBox) {
				// From the `then` before, down, across, and into this `when`.
				const turn = y - ACT_GAP / 2;
				const from = before.x + before.width / 2;
				const to = whenBox.x + whenBox.width / 2;
				parts.push(
					this.arrow(before, whenBox, [
						[from, before.y + before.height],
						[from, turn],
						[to, turn],
						[to, y],
					]),
				);
			}
			before = thenBox;
			y += Math.max(...drawn.map((box) => box?.box.height ?? 0)) + ACT_GAP;
		});
		this.body.push(
			`<g data-scenario="${svgEsc(scenario.name)}">${parts.filter(Boolean).join("\n")}</g>`,
		);
		return y - ACT_GAP;
	}

	/** A step in its box, and the events it emits under a rule. */
	private box(
		step: StoryExpr,
		column: Column,
		y: number,
		name: number,
		id: string,
		emits: StoryScenario["acts"][number]["emits"] = [],
	): { box: Box; svg: string } {
		const inner = column.width - 2 * BOX_PAD;
		const laid = this.layoutExpr(step, inner, BOX_PAD);
		// Events are under a rule of their own, spaced as a divider is.
		const events = emits.length > 0 ? DIVIDER + emits.length * LINE : 0;
		const top = BOX_HEADER + BOX_PAD;
		const height = top + laid.height + events + BOX_PAD;
		const box: Box = { x: column.x, y, width: column.width, height, id };
		this.boxes.push(box);
		const x = column.x + BOX_PAD;
		const svg = [
			renderCompoundFrame({
				x: box.x,
				y,
				width: box.width,
				height,
				headerHeight: BOX_HEADER,
				label: COLUMN_NAMES[name] as string,
				radius: RADIUS_NODE,
				strokeWidth: 1,
				labelAttrs: ` style="font-size:${FONT_SIZE_LABEL}px" letter-spacing="0.8"`,
			}),
			laid.draw(x, y + top),
		];
		if (events > 0) {
			const ruleY = y + top + laid.height + BOX_PAD;
			svg.push(
				`<line x1="${box.x}" y1="${ruleY}" x2="${box.x + box.width}" y2="${ruleY}" stroke="${COLOR_CHROME_LIGHT}"/>`,
			);
			emits.forEach((event, index) => {
				const baseline = ruleY + BOX_PAD + BASELINE + index * LINE;
				const written = `${event.name}(${event.fields.join(", ")})`;
				svg.push(
					`<g data-event="${svgEsc(event.name)}">${this.linked(
						{ kind: "event", name: event.name },
						`<text x="${x}" y="${baseline}" style="font-size:${FONT_SIZE_LABEL}px" fill="${COLOR_SUBDUED}">emits <tspan font-family="${FONT_MONO}" fill="${COLOR_TEXT}">${svgEsc(written)}</tspan></text>`,
					)}</g>`,
				);
			});
		}
		return { box, svg: svg.join("\n") };
	}

	private arrow(from: Box, to: Box, points: [number, number][]): string {
		const id = `${from.id}>${to.id}`;
		this.arrows.push({ id, points, ends: [from.id, to.id] });
		const d = points
			.map(([x, y], index) => `${index === 0 ? "M" : "L"} ${x} ${y}`)
			.join(" ");
		return `<path d="${d}" fill="none" stroke="${COLOR_EDGE}" marker-end="url(#story-arr)"/>`;
	}

	// ─── Expressions ─────────────────────────────────────────────────────────

	/** Conditions joined by AND or OR are stacked, with the word between
	 * them on a rule. */
	private layoutExpr(expr: StoryExpr, width: number, bleed: number): Laid {
		if (expr.kind === "condition")
			return this.layoutCondition(expr.parts, width);
		const or = expr.kind === "or";
		// AND binds tighter than OR: an alternative that is several
		// conditions is framed, as it would be in parens.
		const items = expr.items.map((item) =>
			or && item.kind === "and"
				? this.frame(item, width)
				: this.layoutExpr(item, width, bleed),
		);
		const height =
			items.reduce((sum, item) => sum + item.height, 0) +
			(items.length - 1) * DIVIDER;
		return {
			height,
			draw: (x, y) => {
				const out: string[] = [];
				let top = y;
				items.forEach((item, index) => {
					if (index > 0) {
						out.push(
							divider(or ? "OR" : "AND", x - bleed, top, width + 2 * bleed, or),
						);
						top += DIVIDER;
					}
					out.push(item.draw(x, top));
					top += item.height;
				});
				return out.join("\n");
			},
		};
	}

	/** A condition is lines of words, with each group it holds in a frame
	 * of its own between them. */
	private layoutCondition(parts: StoryPart[], width: number): Laid {
		const blocks: Laid[] = [];
		let run: StoryPart[] = [];
		const flush = () => {
			if (run.length > 0) blocks.push(this.layoutLines(this.items(run), width));
			run = [];
		};
		for (const part of parts) {
			if (part.kind === "group") {
				flush();
				blocks.push(this.frame(part.expr, width));
			} else {
				run.push(part);
			}
		}
		flush();
		return {
			height: blocks.reduce((sum, block) => sum + block.height, 0),
			draw: (x, y) => {
				let top = y;
				return blocks
					.map((block) => {
						const svg = block.draw(x, top);
						top += block.height;
						return svg;
					})
					.join("\n");
			},
		};
	}

	/** An expression in a frame of its own: a group. */
	private frame(expr: StoryExpr, width: number): Laid {
		const inner = this.layoutExpr(expr, width - 2 * GROUP_PAD, GROUP_PAD);
		const height = inner.height + 2 * GROUP_PAD;
		return {
			height: height + 2 * GROUP_GAP,
			draw: (x, y) =>
				[
					`<rect x="${x}" y="${y + GROUP_GAP}" width="${width}" height="${height}" rx="${RADIUS_NODE}" fill="${COLOR_SUBGRAPH_FILL}" stroke="${COLOR_CHROME_LIGHT}"/>`,
					inner.draw(x + GROUP_PAD, y + GROUP_GAP + GROUP_PAD),
				].join("\n"),
		};
	}

	/** The narrowest a step can be drawn: its widest word, chip, or group. */
	private minWidth(expr: StoryExpr): number {
		if (expr.kind !== "condition") {
			return Math.max(
				0,
				...expr.items.map(
					(item) =>
						this.minWidth(item) +
						(expr.kind === "or" && item.kind === "and" ? 2 * GROUP_PAD : 0),
				),
			);
		}
		const groups = expr.parts.flatMap((part) =>
			part.kind === "group" ? [this.minWidth(part.expr) + 2 * GROUP_PAD] : [],
		);
		const items = this.items(
			expr.parts.filter((part) => part.kind !== "group"),
		);
		return Math.max(0, ...groups, ...items.map((item) => item.width));
	}

	// ─── Lines ───────────────────────────────────────────────────────────────

	/** Parts as the things a line is set from: each word on its own, so a
	 * line can break between any two. */
	private items(parts: StoryPart[]): Item[] {
		const items: Item[] = [];
		parts.forEach((part, index) => {
			const tight = joinsTight(parts[index - 1], part);
			if (part.kind === "text") {
				part.text.split(" ").forEach((word, at) => {
					items.push({
						kind: "text",
						text: word,
						width: proseWidth(word),
						tight: at === 0 && tight,
					});
				});
			} else if (part.kind === "not") {
				items.push({ kind: "not", width: badgeWidth("NOT"), tight });
			} else if (part.kind !== "group") {
				const label = chipLabel(part);
				items.push({
					kind: "chip",
					label,
					identity: identityOf(part),
					width: label.length * CHIP_FONT * 0.62 + 2 * CHIP_PAD,
					tight,
				});
			}
		});
		return items;
	}

	private layoutLines(items: Item[], width: number): Laid {
		const lines: Item[][] = [[]];
		let used = 0;
		for (const item of items) {
			const line = lines.at(-1) as Item[];
			const gap = line.length === 0 || item.tight ? 0 : SPACE;
			if (line.length > 0 && !item.tight && used + gap + item.width > width) {
				lines.push([item]);
				used = item.width;
			} else {
				line.push(item);
				used += gap + item.width;
			}
		}
		return {
			height: lines.length * LINE,
			draw: (x, y) =>
				lines
					.map((line, index) => this.drawLine(line, x, y + index * LINE))
					.join("\n"),
		};
	}

	/** One line. Words that follow each other are one `<text>`, so the
	 * spaces between them are the font's own. */
	private drawLine(line: Item[], left: number, top: number): string {
		const out: string[] = [];
		let x = left;
		let words: string[] = [];
		let wordsAt = left;
		// Words with something set after them are held to the width they
		// were measured at, so what follows sits where it was placed.
		const flush = (held = false) => {
			if (words.length > 0) {
				const length = held
					? ` textLength="${round(x - wordsAt)}" lengthAdjust="spacingAndGlyphs"`
					: "";
				out.push(
					`<text x="${round(wordsAt)}" y="${top + BASELINE}"${length} fill="${COLOR_TEXT}">${svgEsc(words.join(""))}</text>`,
				);
			}
			words = [];
		};
		line.forEach((item, index) => {
			const gap = index === 0 || item.tight ? 0 : SPACE;
			if (item.kind === "text") {
				if (words.length === 0) wordsAt = x + gap;
				words.push(
					words.length > 0 && !item.tight ? ` ${item.text}` : item.text,
				);
				x += gap + item.width;
				return;
			}
			flush(true);
			x += gap;
			if (item.kind === "not") {
				out.push(badge("NOT", round(x), top + (LINE - BADGE_HEIGHT) / 2));
			} else {
				const y = top + (LINE - CHIP_HEIGHT) / 2;
				const chip = [
					`<rect x="${round(x)}" y="${y}" width="${round(item.width)}" height="${CHIP_HEIGHT}" rx="${CHIP_HEIGHT / 2}" fill="${COLOR_NODE_FILL}" stroke="${COLOR_SUBGRAPH_BORDER}"/>`,
					`<text x="${round(x + CHIP_PAD)}" y="${top + BASELINE - 0.5}" style="font-family:${FONT_MONO};font-size:${CHIP_FONT}px" textLength="${round(item.width - 2 * CHIP_PAD)}" lengthAdjust="spacingAndGlyphs" fill="${COLOR_TEXT}">${svgEsc(item.label)}</text>`,
				].join("");
				out.push(
					`<g data-${item.identity.kind}="${svgEsc(item.label)}">${this.linked(item.identity, chip)}</g>`,
				);
			}
			x += item.width;
		});
		flush();
		return out.join("\n");
	}

	/** `svg` inside the link its identity has, when it has one. */
	private linked(identity: Identity, svg: string): string {
		const found = this.options.link?.(identity);
		const link = typeof found === "string" ? { href: found } : found;
		if (!link) return svg;
		const title = link.title ? `<title>${svgEsc(link.title)}</title>` : "";
		return `<a href="${svgEsc(link.href)}">${title}${svg}</a>`;
	}

	// ─── Output ──────────────────────────────────────────────────────────────

	protected override renderDefs(): string {
		return arrowMarker("story-arr");
	}

	protected renderBody(): string {
		return [
			renderTitle(this.titleText(), this.width / 2, PADDING_OUTER),
			...this.body,
		]
			.filter(Boolean)
			.join("\n");
	}

	toPlaintext(): string {
		const { persona, action, benefit, scenarios } = this.ast;
		const lines = [
			`persona: ${writeParts(persona)}`,
			`action: ${writeParts(action)}`,
			`benefit: ${writeParts(benefit)}`,
		];
		for (const scenario of scenarios) {
			const tag = scenario.verification === "manual" ? "@manual " : "";
			lines.push("", `scenario: ${tag}${scenario.name}`);
			lines.push(`  given: ${writeExpr(scenario.given)}`);
			for (const act of scenario.acts) {
				lines.push(`  when: ${writeExpr(act.when)}`);
				lines.push(`  then: ${writeExpr(act.then)}`);
				for (const event of act.emits) {
					lines.push(`  emits: ${event.name}(${event.fields.join(", ")})`);
				}
			}
		}
		return lines.join("\n");
	}

	diagnostics(): RenderDiagnostics {
		return {
			boxes: this.boxes.map(({ id, x, y, width, height }) => ({
				id,
				rect: { x, y, w: width, h: height },
				solid: true,
			})),
			segments: this.arrows.flatMap(({ id, points, ends }) =>
				points.slice(1).map((point, index) => {
					const from = points[index] as [number, number];
					return {
						edge: id,
						ends,
						a: { x: from[0], y: from[1] },
						b: { x: point[0], y: point[1] },
					};
				}),
			),
			labels: [],
			markers: this.arrows.map(({ id, points }) => {
				const [x, y] = points.at(-1) as [number, number];
				return { edge: id, x, y };
			}),
		};
	}
}

type Column = { x: number; width: number };

/** True when `part` is written against the part before it: punctuation
 * that closes, or anything after an opening paren. */
function joinsTight(before: StoryPart | undefined, part: StoryPart): boolean {
	if (!before) return false;
	if (part.kind === "text" && /^[.,;:!?)]/.test(part.text)) return true;
	return before.kind === "text" && before.text.endsWith("(");
}

function chipLabel(part: StoryPart): string {
	const qualifier =
		"qualifier" in part && part.qualifier ? ` @${part.qualifier}` : "";
	if (part.kind === "element") {
		return `${part.interface} · ${part.element}${qualifier}`;
	}
	if (part.kind === "reference") return `${part.type} · ${part.id}${qualifier}`;
	return "";
}

function identityOf(part: StoryPart): Identity {
	if (part.kind === "element") {
		return {
			kind: "element",
			interface: part.interface,
			element: part.element,
			qualifier: part.qualifier,
		};
	}
	if (part.kind === "reference") {
		return {
			kind: "reference",
			type: part.type,
			id: part.id,
			qualifier: part.qualifier,
		};
	}
	return { kind: part.kind };
}

function writeExpr(expr: StoryExpr): string {
	if (expr.kind === "condition") return writeParts(expr.parts);
	return expr.items.map(writeExpr).join(expr.kind === "or" ? " OR " : " AND ");
}

function writeParts(parts: StoryPart[]): string {
	let out = "";
	parts.forEach((part, index) => {
		if (index > 0 && !joinsTight(parts[index - 1], part)) out += " ";
		const qualifier =
			"qualifier" in part && part.qualifier ? `@${part.qualifier}` : "";
		if (part.kind === "text") out += part.text;
		else if (part.kind === "not") out += "NOT";
		else if (part.kind === "group") out += `(${writeExpr(part.expr)})`;
		else if (part.kind === "element") {
			out += `&&${part.interface}(${part.element})${qualifier}`;
		} else out += `&${part.type}(${part.id})${qualifier}`;
	});
	return out;
}

/** A column's or a box's name, small and spaced. Sizes are set in `style`:
 * the stylesheet's size for `text` beats a `font-size` attribute. */
function smallCaps(text: string, x: number, baseline: number): string {
	return `<text x="${x}" y="${baseline}" style="font-size:${SMALL_CAPS}px" font-weight="bold" letter-spacing="0.8" fill="${COLOR_SUBDUED}">${text}</text>`;
}

/** AND or OR between two conditions: a badge in the middle of a rule
 * across the box. An OR is a branch, so its rule is dashed. */
function divider(
	word: string,
	x: number,
	top: number,
	width: number,
	branch: boolean,
): string {
	const y = top + DIVIDER / 2;
	const dashes = branch ? ' stroke-dasharray="3 3"' : "";
	return [
		`<line x1="${x}" y1="${y}" x2="${x + width}" y2="${y}" stroke="${branch ? COLOR_EDGE_DASHED : COLOR_CHROME_LIGHT}"${dashes}/>`,
		badge(
			word,
			round(x + (width - badgeWidth(word)) / 2),
			y - BADGE_HEIGHT / 2,
		),
	].join("");
}

function badgeWidth(word: string): number {
	return Math.round(word.length * 6.4 + 2 * BADGE_PAD);
}

/** A word of logic, AND, OR, or NOT, light on the dark of a box's bar,
 * with its top left corner at a point. */
function badge(word: string, x: number, y: number): string {
	const width = badgeWidth(word);
	return [
		`<rect x="${x}" y="${y}" width="${width}" height="${BADGE_HEIGHT}" rx="3" fill="${COLOR_COMPOUND_HEADER_FILL}"/>`,
		`<text x="${x + width / 2}" y="${y + 10.5}" text-anchor="middle" style="font-size:${SMALL_CAPS}px" font-weight="bold" letter-spacing="0.5" fill="${COLOR_TEXT_ON_DARK}">${word}</text>`,
	].join("");
}

function round(value: number): number {
	return Math.round(value * 10) / 10;
}

import { SourceParser } from "../../SourceParser.ts";
import { plainLabel } from "../../text.ts";
import type {
	XyChartAST,
	XyOrientation,
	XyPoint,
	XyRange,
	XySeries,
	XyXAxis,
	XyYAxis,
} from "./xyChartTypes.ts";

/**
 * The one reader of Mermaid XY chart source (the 12.4.0 grammar).
 *
 * It scans the source statement by statement, the way Mermaid's lexer does:
 * keywords in any case, text in quotes or as a bare word, numbers with a
 * sign and a fraction. What it reads goes into the AST and is marked for
 * highlighting; anything it does not recognise is an error.
 */

/** The header, in the case Mermaid's detector reads it in. */
const HEADER = /(?:xychart-beta|xychart)\b/y;

/** What Mermaid's lexer reads as a keyword wherever a token starts, so a
 * bare word cannot be one. */
const KEYWORD =
	/(?:title|xychart-beta|xychart|x-axis|y-axis|line|bar)\b|vertical|horizontal|accTitle\s*:|accDescr\s*[:{]/iy;

const NUMBER = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)/y;

/** What ends bare text on an axis line, where the lexer reads a number as
 * a number and `-->` as the arrow of a range. */
const RANGE_PART = new RegExp(`-->|${NUMBER.source}`, "y");

/** One token of bare text: Mermaid's `alphaNumToken`. */
const WORD = /[A-Za-z]+|[0-9]+|[&+=*.#_-]/y;

export class XyChartParser extends SourceParser<XyChartAST> {
	private title: string | undefined;
	private orientation: XyOrientation = "vertical";
	private xAxis: XyXAxis = {};
	private yAxis: XyYAxis = {};
	private series: XySeries[] = [];
	/** Where each series starts, for what is said about it at the end. */
	private seriesAt: number[] = [];
	/** True from `x-axis` or `y-axis` to the end of its line or the next
	 * `line` or `bar`: Mermaid's lexer reads digits there as a number, so
	 * bare text ends at one. */
	private onAxisLine = false;

	protected read(): XyChartAST {
		this.skipEnds();
		const headerAt = this.at;
		if (this.keyword(HEADER)) {
			this.space();
			const orientation = this.keyword(/vertical|horizontal/iy);
			if (orientation) {
				this.orientation = orientation[0].toLowerCase() as XyOrientation;
			} else if (!this.atStatementEnd() && !this.peek(KEYWORD)) {
				this.fail(
					`Expected vertical or horizontal after xychart, found ${this.describeHere()}.`,
					this.at,
				);
				this.skipLine();
			}
		} else {
			this.fail("An XY chart starts with xychart.", this.at);
			this.skipLine();
		}

		while (true) {
			this.skipEnds();
			if (this.at >= this.src.length) break;
			// A statement that could not be read takes the rest of its line
			// with it.
			if (!this.statement()) this.skipLine();
		}

		const categories = this.xAxis.categories;
		this.series.forEach((series, i) => {
			const extra = series.points.length - (categories?.length ?? Infinity);
			if (extra > 0) {
				this.warn(
					`This ${series.kind} has ${series.points.length} values for ${categories?.length} categories: the last ${extra === 1 ? "one is" : `${extra} are`} not drawn.`,
					this.seriesAt[i] ?? headerAt,
				);
			}
		});
		if (
			this.series.length === 0 &&
			this.errors.every((e) => e.severity !== "error")
		) {
			this.fail("An XY chart needs a line or a bar to draw.", headerAt);
		}

		return {
			type: "xychart",
			title: this.title,
			accTitle: this.accTitle,
			accDescr: this.accDescr,
			orientation: this.orientation,
			xAxis: this.xAxis,
			yAxis: this.yAxis,
			series: this.series,
		};
	}

	// ─── Statements ──────────────────────────────────────────────────────────

	/** The statement at the position. False, with the error recorded, when
	 * it cannot be read. */
	private statement(): boolean {
		const start = this.at;
		if (this.readAccessibility(true)) return true;
		if (this.keyword(/title\b/iy)) {
			const title = this.text();
			if (title === undefined) return this.noText("the title");
			this.title = title;
			return true;
		}
		const axis = this.keyword(/[xy]-axis\b/iy);
		if (axis) return this.axis(axis[0][0]?.toLowerCase() === "x");
		const plot = this.keyword(/(?:line|bar)\b/iy);
		if (plot) return this.plot(plot[0].toLowerCase() as "line" | "bar", start);

		if (this.peek(KEYWORD)?.toLowerCase().startsWith("xychart")) {
			this.fail("xychart is the header: it appears once.", start);
		} else if (this.src.slice(this.lineStart(), start).trim() === "") {
			this.fail(
				`${this.describeHere()} is not a statement: an XY chart has title, x-axis, y-axis, line, and bar.`,
				start,
			);
		} else {
			this.fail(
				`Unexpected ${this.describeHere()}. Text that is more than one word of letters and digits goes in quotes.`,
				start,
			);
		}
		return false;
	}

	/** The rest of `x-axis` or `y-axis`: a title, then for the x-axis
	 * `[categories]` or `min --> max`, and for the y-axis `min --> max`.
	 * A statement that gives only a title keeps what the axis had. */
	private axis(x: boolean): boolean {
		this.onAxisLine = true;
		const title = this.text();
		this.space();
		const dataAt = this.at;
		if (this.match(/\[/y)) {
			if (!x) {
				this.fail(
					"The y-axis is numeric: it takes a range, min --> max, not categories.",
					dataAt,
				);
				return false;
			}
			const categories = this.categories();
			if (!categories) return false;
			this.xAxis = { title, categories };
		} else if (this.peek(NUMBER)) {
			// `x-axis Q1`: the lexer takes the 1 for the start of a range.
			const inTitle =
				title !== undefined && !/\s/.test(this.src[dataAt - 1] ?? "");
			const range = this.range(inTitle);
			if (!range) return false;
			if (x) this.xAxis = { title, range };
			else this.yAxis = { title, range };
		} else if (title === undefined) {
			return this.noText(
				x
					? "the x-axis title, [categories], or a range (min --> max)"
					: "the y-axis title or a range (min --> max)",
			);
		} else if (x) {
			this.xAxis = { ...this.xAxis, title };
		} else {
			this.yAxis = { ...this.yAxis, title };
		}
		return true;
	}

	/** `a, "b c", d]`, after the `[`. Digits here are text. */
	private categories(): string[] | undefined {
		const categories: string[] = [];
		this.onAxisLine = false;
		do {
			const category = this.text();
			if (category === undefined) {
				this.noText("a category");
				return undefined;
			}
			categories.push(category);
			this.space();
		} while (this.match(/,/y));
		this.onAxisLine = true;
		if (this.match(/\]/y)) return categories;
		this.fail(
			`Expected , or ] after a category, found ${this.describeHere()}.`,
			this.at,
		);
		return undefined;
	}

	/** `min --> max`. `inTitle` says the first number stands against a bare
	 * title, where it may have been meant as part of it. */
	private range(inTitle: boolean): XyRange | undefined {
		const min = this.number();
		if (min === undefined) return undefined;
		this.space();
		const arrowAt = this.at;
		if (!this.match(/-->/y)) {
			this.fail(
				`Expected --> after ${min}, found ${this.describeHere()}.${inTitle ? " A title with digits in it goes in quotes." : ""}`,
				this.at,
			);
			return undefined;
		}
		this.mark(arrowAt, this.at, "operator");
		this.space();
		const max = this.number();
		if (max === undefined) {
			this.fail(
				`Expected a number after -->, found ${this.describeHere()}.`,
				this.at,
			);
			return undefined;
		}
		return { min, max };
	}

	/** The rest of `line` or `bar`: a title, then `[1, 2 "label", 3]`. */
	private plot(kind: XySeries["kind"], start: number): boolean {
		this.onAxisLine = false;
		const title = this.text();
		this.space();
		if (!this.match(/\[/y)) {
			this.fail(
				`${kind} needs its values in brackets, as in ${kind} [1, 2, 3]: found ${this.describeHere()}.`,
				this.at,
			);
			return false;
		}
		const points: XyPoint[] = [];
		do {
			this.space();
			const value = this.number();
			if (value === undefined) {
				this.fail(`Expected a number, found ${this.describeHere()}.`, this.at);
				return false;
			}
			this.space();
			const labelAt = this.at;
			const label = this.quoted();
			if (label?.type === "markdown") {
				this.fail("A point's label is a plain string.", labelAt);
				return false;
			}
			this.mark(labelAt, this.at, "string");
			const text = label && plainLabel(label.text);
			points.push(text ? { value, label: text } : { value });
			this.space();
		} while (this.match(/,/y));
		if (!this.match(/\]/y)) {
			this.fail(
				`Expected , or ] after a value, found ${this.describeHere()}.`,
				this.at,
			);
			return false;
		}
		if (kind === "bar" && points.some((point) => point.label !== undefined)) {
			this.warn("The labels on a bar's values are not drawn.", start);
		}
		this.series.push({ kind, title, points });
		this.seriesAt.push(start);
		return true;
	}

	// ─── Text and numbers ────────────────────────────────────────────────────

	/** Text at the position: a quoted or markdown string, or bare words.
	 * Mermaid reads bare words as one, without the spaces between them, so
	 * more than one gets a warning. Undefined when no text starts here. */
	private text(): string | undefined {
		this.space();
		const from = this.at;
		const quoted = this.quoted();
		if (quoted) {
			this.mark(from, this.at, "string");
			return plainLabel(quoted.text, quoted.type) || undefined;
		}
		let text = "";
		let end = from;
		let joined = false;
		while (!this.peek(KEYWORD) && !(this.onAxisLine && this.peek(RANGE_PART))) {
			const gap = text !== "" && this.at > end;
			const word = this.match(WORD);
			if (!word) break;
			joined ||= gap;
			text += word[0];
			end = this.at;
			this.space();
		}
		this.mark(from, end, "label");
		if (joined) {
			this.warn(
				`Mermaid reads this as one word, "${text}": text with spaces goes in quotes.`,
				from,
			);
		}
		return text || undefined;
	}

	/** The error for text that is not where it has to be. */
	private noText(what: string): false {
		const keyword = this.peek(KEYWORD);
		if (this.src[this.at] === '"') {
			this.fail('This " has no closing ".', this.at);
		} else if (keyword) {
			this.fail(
				`Expected ${what}, found the keyword ${keyword.trim()}: as text it goes in quotes.`,
				this.at,
			);
		} else {
			this.fail(`Expected ${what}, found ${this.describeHere()}.`, this.at);
		}
		return false;
	}

	private number(): number | undefined {
		const from = this.at;
		const number = this.match(NUMBER);
		if (!number) return undefined;
		this.mark(from, this.at, "data");
		return Number(number[0]);
	}

	// ─── Scanning ────────────────────────────────────────────────────────────

	/** What a sticky regex matches at the position, without moving. */
	private peek(re: RegExp): string | undefined {
		re.lastIndex = this.at;
		return re.exec(this.src)?.[0];
	}

	private lineStart(): number {
		return this.src.lastIndexOf("\n", this.at - 1) + 1;
	}

	/** Skip spaces, and a `%%` comment that ends the line. */
	private space(): void {
		this.skipSpaces();
		if (this.src.startsWith("%%", this.at)) {
			const from = this.at;
			this.skipLine();
			this.markTrimmed(from, "comment");
		}
	}

	/** Skip what ends a statement: line ends, `;`, and the space and
	 * comments around them. */
	private skipEnds(): void {
		while (true) {
			this.space();
			const c = this.src[this.at];
			if (c === "\n" || c === "\r") this.onAxisLine = false;
			else if (c !== ";") return;
			this.at += 1;
		}
	}
}

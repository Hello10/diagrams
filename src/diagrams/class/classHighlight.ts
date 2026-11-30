import type { HighlightKind, HighlightRange } from "../../highlight.ts";
import type { Token } from "../../types.ts";
import { AFTER_NAME, ARROW, OPERAND } from "./classText.ts";

/**
 * Classifies class diagram source for highlighting. Like the parser it
 * reads the text itself, a line at a time, since the shared tokens do not
 * carry backtick names, generics, or arrows with a marker on each end; and
 * it never needs a parse, so half-typed source is fine.
 */

type Mode = "statements" | "class-body" | "description";

/** Statement keywords that are followed by one class name. */
const NAMES_A_CLASS = ["style", "link", "callback", "click"];

export function classHighlight(
	_tokens: Token[],
	lines: string[],
): HighlightRange[] {
	const out: HighlightRange[] = [];
	let mode: Mode = "statements";
	let seenHeader = false;
	const start = afterFrontMatter(lines);
	for (let index = start; index < lines.length; index++) {
		const text = lines[index] ?? "";
		if (text.trim() === "" || /^\s*%%/.test(text)) continue;
		const scan = new LineScan(out, index + 1, text);
		if (mode === "description") {
			const close = text.indexOf("}");
			scan.mark(0, close === -1 ? text.length : close, "label");
			if (close !== -1) mode = "statements";
			continue;
		}
		if (mode === "class-body") {
			const close = text.indexOf("}");
			member(scan, 0, close === -1 ? text.length : close);
			if (close !== -1) mode = "statements";
			continue;
		}
		if (!seenHeader) {
			seenHeader = true;
			scan.skipSpaces();
			const head = scan.take(/classDiagram(?:-v2)?(?![\w-])/y);
			if (head) {
				scan.mark(head.start, head.end, "keyword");
				continue;
			}
		}
		mode = statement(scan);
	}
	return out;
}

/** One statement, from the scan's position. Returns what the lines after
 * it are: more statements, a class body, or an `accDescr` block. */
function statement(scan: LineScan): Mode {
	scan.skipSpaces();
	while (scan.peek() === "}") {
		scan.at += 1;
		scan.skipSpaces();
	}
	if (scan.done()) return "statements";

	if (scan.keyword("namespace")) {
		const name = scan.take(/`[^`\n]*`?|[^\s[{]+/y);
		if (name) scan.mark(name.start, name.end, "type");
		const open = scan.text.indexOf("{", scan.at);
		if (open === -1) return "statements";
		// `namespace N { class C }` on one line.
		scan.at = open + 1;
		return statement(scan);
	}
	if (scan.keyword("class")) {
		scan.operand();
		while (!scan.done()) {
			scan.skipSpaces();
			const style = scan.take(/:::/y);
			if (style) {
				const name = scan.take(/[^\s{<]+/y);
				if (name) scan.mark(name.start, name.end, "property");
				continue;
			}
			const annotation = scan.take(/<<[^>\n]*(?:>>)?/y);
			if (annotation) {
				scan.mark(annotation.start, annotation.end, "keyword");
				continue;
			}
			if (scan.peek() === "{") {
				const close = scan.text.indexOf("}", scan.at);
				if (close === -1) {
					member(scan, scan.at + 1, scan.text.length);
					return "class-body";
				}
				member(scan, scan.at + 1, close);
				return "statements";
			}
			// A label (`["…"]`) is a string already; anything else is not
			// part of a class statement.
			if (!scan.take(/\[[^\]\n]*\]?/y)) break;
		}
		return "statements";
	}
	if (scan.keyword("note")) {
		const forClass = scan.take(/for(?=[ \t]|$)/y);
		if (forClass) {
			scan.mark(forClass.start, forClass.end, "keyword");
			scan.skipSpaces();
			scan.operand();
		}
		return "statements";
	}
	if (scan.keyword("direction")) {
		const word = scan.take(/\S+/y);
		if (word) scan.mark(word.start, word.end, "keyword");
		return "statements";
	}
	const meta = scan.take(/acc(?:Title|Descr)(?=[ \t]*[:{])/y);
	if (meta) {
		scan.mark(meta.start, meta.end, "keyword");
		scan.skipSpaces();
		if (scan.peek() === "{") {
			const close = scan.text.indexOf("}", scan.at);
			scan.mark(scan.at + 1, close === -1 ? scan.text.length : close, "label");
			return close === -1 ? "description" : "statements";
		}
		scan.mark(scan.at + 1, scan.text.length, "label");
		return "statements";
	}
	const annotation = scan.take(/<<[^>\n]*(?:>>)?/y);
	if (annotation) {
		scan.mark(annotation.start, annotation.end, "keyword");
		scan.skipSpaces();
		scan.operand();
		return "statements";
	}
	if (scan.keyword("classDef")) {
		const names = scan.take(/\S+/y);
		if (names) scan.mark(names.start, names.end, "type");
		scan.mark(scan.at, scan.text.length, "property");
		return "statements";
	}
	if (scan.keyword("cssClass")) {
		// The class names are a string; the style class comes after it.
		scan.take(/"[^"\n]*"?/y);
		scan.skipSpaces();
		const name = scan.take(/[^\s;]+/y);
		if (name) scan.mark(name.start, name.end, "type");
		return "statements";
	}
	for (const word of NAMES_A_CLASS) {
		if (!scan.keyword(word)) continue;
		scan.operand();
		scan.skipSpaces();
		if (word === "style") {
			scan.mark(scan.at, scan.text.length, "property");
		} else if (word === "click") {
			const how = scan.take(/(?:href|call)(?=[ \t]|$)/y);
			if (how) scan.mark(how.start, how.end, "keyword");
			scan.skipSpaces();
			const call = how && scan.take(/[^\s("]+(?:\([^)\n]*\)?)?/y);
			if (call) scan.mark(call.start, call.end, "data");
		}
		const target = /_(?:self|blank|parent|top)\b/.exec(
			scan.text.slice(scan.at),
		);
		if (target) {
			const from = scan.at + target.index;
			scan.mark(from, from + target[0].length, "keyword");
		}
		return "statements";
	}

	// A relationship, or `Name : member`. What follows the colon is a
	// label on a relationship and a member on a name.
	if (!scan.operand()) return "statements";
	scan.skipSpaces();
	if (scan.peek() === ":") {
		member(scan, scan.at + 1, scan.text.length);
		return "statements";
	}
	scan.take(/"[^"\n]*"?/y);
	scan.skipSpaces();
	const arrow = scan.take(new RegExp(ARROW, "yu"));
	if (!arrow) return "statements";
	scan.mark(arrow.start, arrow.end, "operator");
	scan.skipSpaces();
	scan.take(/"[^"\n]*"?/y);
	scan.skipSpaces();
	scan.operand();
	scan.skipSpaces();
	if (scan.peek() === ":") scan.mark(scan.at + 1, scan.text.length, "label");
	return "statements";
}

/** A member between two columns: an `<<annotation>>` for its class, or an
 * attribute or method. */
function member(scan: LineScan, from: number, to: number): void {
	const text = scan.text.slice(from, to).trim();
	scan.mark(from, to, text.startsWith("<<") ? "keyword" : "property");
}

/** The index of the first line after a `---` front matter block. */
function afterFrontMatter(lines: string[]): number {
	const first = lines.findIndex((line) => line.trim() !== "");
	if (first === -1 || lines[first]?.trim() !== "---") return 0;
	const close = lines.findIndex(
		(line, index) => index > first && line.trim() === "---",
	);
	return close === -1 ? lines.length : close + 1;
}

/** A position in one line, and the ranges found so far. Columns here are
 * zero-based offsets into the line. */
class LineScan {
	at = 0;

	constructor(
		private readonly out: HighlightRange[],
		private readonly line: number,
		readonly text: string,
	) {}

	peek(): string | undefined {
		return this.text[this.at];
	}

	done(): boolean {
		return this.at >= this.text.length;
	}

	skipSpaces(): void {
		while (this.peek() === " " || this.peek() === "\t") this.at += 1;
	}

	/** Match a sticky regex at the position, and move past it. */
	take(re: RegExp): { start: number; end: number } | undefined {
		re.lastIndex = this.at;
		const m = re.exec(this.text);
		if (!m || m.index !== this.at || m[0].length === 0) return undefined;
		this.at += m[0].length;
		return { start: m.index, end: this.at };
	}

	/** Mark the text between two offsets, without the space at its ends. */
	mark(from: number, to: number, kind: HighlightKind): void {
		let start = Math.max(0, from);
		let end = Math.min(this.text.length, to);
		while (start < end && /\s/.test(this.text[start] as string)) start += 1;
		while (end > start && /\s/.test(this.text[end - 1] as string)) end -= 1;
		if (start < end) {
			this.out.push({ line: this.line, col: start + 1, endCol: end + 1, kind });
		}
	}

	/** A statement keyword at the position: the whole word, and not a class
	 * of that name starting a relationship or a member line. Marks it and
	 * moves past it and the space after. */
	keyword(word: string): boolean {
		const start = this.at;
		if (!this.text.startsWith(word, start)) return false;
		const end = start + word.length;
		const next = this.text[end];
		if (next !== undefined && next !== " " && next !== "\t") return false;
		this.at = end;
		this.skipSpaces();
		const after = new RegExp(AFTER_NAME, "yu");
		after.lastIndex = this.at;
		if (after.exec(this.text)?.index === this.at) {
			this.at = start;
			return false;
		}
		this.mark(start, end, "keyword");
		return true;
	}

	/** A class name at the position, with its generic: marked as a type. */
	operand(): boolean {
		const name = this.take(new RegExp(OPERAND, "yu"));
		if (name) this.mark(name.start, name.end, "type");
		return name !== undefined;
	}
}

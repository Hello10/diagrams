import { SourceParser } from "../../SourceParser.ts";
import type { SankeyAST, SankeyLink } from "./sankeyTypes.ts";

/**
 * The one reader of Mermaid Sankey source (the 12.x grammar): the `sankey`
 * header, then CSV rows of `source,target,value`.
 *
 * It reads the rows field by field, the way Mermaid's lexer does. A field
 * is bare text or the whole of a quoted string; a quoted string holds
 * commas and line breaks as they are, and a quote as `""`. What it reads
 * goes into the AST and is marked for highlighting; anything else is an
 * error rather than a guess.
 */

/** What a bare field holds: printable ASCII but for `"` and `,`, which is
 * the `TEXTDATA` of the CSV grammar Mermaid follows. */
const BARE = /[\x20\x21\x23-\x2B\x2D-\x7E]*/y;

/** What a quoted field holds between its quotes: the same, with commas,
 * line breaks, and `""` for one quote. */
const QUOTED = /(?:[\x20\x21\x23-\x2B\x2D-\x7E,\n]|"")*/y;

/** As much of a value as JavaScript's `parseFloat` reads, which is how
 * Mermaid reads it. */
const NUMBER = /^[+-]?(?:Infinity|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i;

/** A field as read: its text, and where it starts in the source. */
type Field = { text: string; at: number };

export class SankeyParser extends SourceParser<SankeyAST> {
	private readonly links: SankeyLink[] = [];
	/** The nodes each node flows to directly, for finding a loop. */
	private readonly targets = new Map<string, Set<string>>();

	protected read(): SankeyAST {
		this.skipBlankLines();
		this.skipSpaces();
		if (!this.keyword(/sankey(?:-beta)?/y)) {
			this.fail("A Sankey diagram starts with sankey.", this.at);
			this.skipLine();
		} else if (!this.atRowEnd()) {
			this.fail("The rows start on the line after sankey.", this.at);
			this.skipLine();
		}
		const headerEnd = this.at;
		let rows = 0;
		for (;;) {
			this.skipBlankLines();
			if (this.at >= this.src.length) break;
			rows += 1;
			this.readRow();
		}
		if (rows === 0 && this.errors.length === 0) {
			this.fail(
				"A Sankey diagram has at least one source,target,value row.",
				headerEnd,
			);
		}
		return { type: "sankey", links: this.links };
	}

	/** Lines that hold nothing, or nothing but space: Mermaid allows them
	 * anywhere among the rows. A comment reads as one. */
	private skipBlankLines(): void {
		this.match(/(?:[ \t]*\n)*(?:[ \t]*$)?/y);
	}

	/** True when nothing but space is left on the line. */
	private atRowEnd(): boolean {
		return /^[ \t]*$/.test(this.peekLine());
	}

	// ─── Rows ────────────────────────────────────────────────────────────────

	/** `source,target,value`, from the start of its line. A row that cannot
	 * be read is given up at the error and the scan goes on with the next
	 * line. */
	private readRow(): void {
		const fields = this.readFields();
		this.skipLine();
		if (!fields) return;
		const [source, target, value] = fields;
		const amount = this.readValue(value);
		if (amount !== undefined) this.addLink(source, target, amount);
	}

	/** The three fields of a row and the two commas between them, with
	 * nothing after. Undefined, with the error recorded, for anything
	 * else. */
	private readFields(): [Field, Field, Field] | undefined {
		const source = this.readField("type");
		if (!source || !this.readComma("the source")) return undefined;
		const target = this.readField("type");
		if (!target || !this.readComma("the target")) return undefined;
		const value = this.readField("data");
		if (!value) return undefined;
		if (this.atRowEnd()) return [source, target, value];
		if (this.src[this.at] === ",") {
			this.fail(
				"A row is source,target,value and no more. A field that holds a comma goes in double quotes.",
				this.at,
			);
		} else {
			this.failAtCharacter();
		}
		return undefined;
	}

	/** The comma after a field. False, with the error recorded, when the
	 * row stops at `field` or goes on with something no field holds. */
	private readComma(field: string): boolean {
		if (this.match(/,/y)) return true;
		if (this.atRowEnd()) {
			this.fail(
				`A row is source,target,value: this one stops after ${field}.`,
				this.at,
			);
		} else {
			this.failAtCharacter();
		}
		return false;
	}

	/** One field at the position: a quoted string, or bare text up to the
	 * next comma or the end of the line. The text is trimmed, as Mermaid
	 * trims it. Undefined, with the error recorded, when it is neither. */
	private readField(kind: "type" | "data"): Field | undefined {
		const from = this.at;
		if (this.src[from] === '"') return this.readQuotedField();
		const raw = this.match(BARE)?.[0] ?? "";
		if (this.src[this.at] === '"') {
			this.fail(
				raw.trim() === ""
					? 'A quoted field starts at its " with no space before it.'
					: 'A field that holds a " is quoted whole, with the quote written "".',
				this.at,
			);
			return undefined;
		}
		this.markTrimmed(from, kind);
		return { text: raw.trim(), at: from + raw.length - raw.trimStart().length };
	}

	/** `"…"` at the position, which may run over several lines. */
	private readQuotedField(): Field | undefined {
		const from = this.at;
		this.at += 1;
		const raw = this.match(QUOTED)?.[0] ?? "";
		if (this.src[this.at] !== '"') {
			this.mark(from, this.at, "string");
			if (this.at >= this.src.length) {
				this.fail('This " is never closed.', from);
			} else {
				this.failAtCharacter();
			}
			return undefined;
		}
		this.at += 1;
		this.mark(from, this.at, "string");
		if (raw === "") {
			this.fail(
				'Mermaid does not read "" as a field: an empty field is left empty.',
				from,
			);
			return undefined;
		}
		if (this.src[this.at] !== "," && !this.atRowEnd()) {
			this.fail(
				'A quoted field ends at its closing ": a comma or the end of the line comes next.',
				this.at,
			);
			return undefined;
		}
		// Mermaid takes blank lines out of the whole source, a quoted field
		// included, before it reads a row.
		const text = raw.replace(/\n+/g, "\n").trim().replaceAll('""', '"');
		return { text, at: from };
	}

	/** The error for a character no field can hold. */
	private failAtCharacter(): void {
		const character = String.fromCodePoint(this.src.codePointAt(this.at) ?? 0);
		this.fail(
			`Mermaid reads printable ASCII only in a Sankey row: ${JSON.stringify(character)} is not.`,
			this.at,
		);
	}

	// ─── What a row says ─────────────────────────────────────────────────────

	/** The number a value field holds, read the way Mermaid reads it, with
	 * `parseFloat`. Undefined, with the error recorded, for what Mermaid
	 * would go on to draw as nonsense: no number, a negative one, or an
	 * infinite one. */
	private readValue(field: Field): number | undefined {
		const amount = Number.parseFloat(field.text);
		if (Number.isNaN(amount)) {
			this.fail(
				field.text === ""
					? "A flow needs a value: source,target,value."
					: `"${field.text}" is not a number.`,
				field.at,
			);
			return undefined;
		}
		if (amount < 0 || !Number.isFinite(amount)) {
			this.fail(
				`A flow's value is zero or more, and finite: ${field.text} is not.`,
				field.at,
			);
			return undefined;
		}
		const read = NUMBER.exec(field.text)?.[0] ?? "";
		if (read.length < field.text.length) {
			this.warn(
				`Mermaid reads "${field.text}" as ${amount} and ignores the rest.`,
				field.at,
			);
		}
		// `-0` reads as zero.
		return Math.abs(amount);
	}

	/** Add the link a row gives, unless it closes a loop: a Sankey flows one
	 * way, and Mermaid stops with "circular link" on one that does not. */
	private addLink(source: Field, target: Field, value: number): void {
		if (source.text === target.text) {
			this.fail("A flow goes from one node to another.", source.at);
			return;
		}
		if (this.flowsTo(target.text, source.text)) {
			this.fail(
				`This flow closes a loop: "${target.text}" already flows to "${source.text}".`,
				source.at,
			);
			return;
		}
		this.links.push({ source: source.text, target: target.text, value });
		const targets = this.targets.get(source.text) ?? new Set();
		this.targets.set(source.text, targets.add(target.text));
	}

	/** True when the links read so far lead from `from` to `to`. */
	private flowsTo(from: string, to: string): boolean {
		const seen = new Set([from]);
		const queue = [from];
		for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
			for (const next of this.targets.get(node) ?? []) {
				if (next === to) return true;
				if (!seen.has(next)) {
					seen.add(next);
					queue.push(next);
				}
			}
		}
		return false;
	}
}

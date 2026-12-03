import type { HighlightKind, HighlightRange } from "./highlight.ts";
import { type ClassDefs, splitStyles } from "./styling.ts";
import { readQuoted, type Text } from "./text.ts";
import type { DiagramAST, ParseError, ParseResult } from "./types.ts";

/**
 * Base class for parsers that read diagram source as text.
 *
 * A parser built on it is the one reader of its diagram's syntax. It scans
 * the source statement by statement; what it recognises goes into the AST
 * and is marked for highlighting in the same pass, and what it does not
 * recognise is an error with a line and column. So the AST, the errors, and
 * the highlighting can never disagree about what a line means.
 */
export abstract class SourceParser<AST extends DiagramAST> {
	/** The source with comments and directives blanked out, every newline
	 * kept, so an offset is the same in both. */
	protected readonly src: string;
	/** Where the scan is. */
	protected at = 0;
	protected readonly errors: ParseError[] = [];
	/** `accTitle` and `accDescr`, which every Mermaid diagram reads the
	 * same way (see `readAccessibility`). */
	protected accTitle: string | undefined;
	protected accDescr: string | undefined;
	private readonly marks: Array<{
		from: number;
		to: number;
		kind: HighlightKind;
	}> = [];
	private parsed: ParseResult<AST> | undefined;

	constructor(source: string) {
		const blank = (text: string) => text.replace(/[^\n]/g, " ");
		this.src = source
			// A Windows line ending reads as an ordinary one.
			.replace(/\r\n/g, " \n")
			.replace(/%%\{[\s\S]*?\}%%/g, (directive, offset: number) => {
				this.mark(offset, offset + directive.length, "directive");
				return blank(directive);
			})
			.replace(
				/^([ \t]*)(%%.*)$/gm,
				(_, indent: string, comment: string, offset: number) => {
					const from = offset + indent.length;
					this.mark(from, from + comment.trimEnd().length, "comment");
					return indent + blank(comment);
				},
			);
	}

	/** Read the source. Called once; `parse()` and `highlight()` share it. */
	protected abstract read(): AST;

	/** The AST, or the errors. Never throws. */
	parse(): ParseResult<AST> {
		if (!this.parsed) {
			const ast = this.read();
			const errors = this.errors.filter((e) => e.severity === "error");
			this.parsed =
				errors.length > 0
					? { ok: false, errors: this.errors, partialAst: ast }
					: this.errors.length > 0
						? { ok: true, ast, warnings: this.errors }
						: { ok: true, ast };
		}
		return this.parsed;
	}

	/** What each stretch of the source is, as the parse found it. Lines the
	 * parse could not read keep whatever it marked before it gave up. */
	highlight(): HighlightRange[] {
		this.parse();
		const starts = [0];
		for (let i = 0; i < this.src.length; i++) {
			if (this.src[i] === "\n") starts.push(i + 1);
		}
		const lineOf = (offset: number) => {
			let lo = 0;
			let hi = starts.length - 1;
			while (lo < hi) {
				const mid = (lo + hi + 1) >> 1;
				if ((starts[mid] as number) <= offset) lo = mid;
				else hi = mid - 1;
			}
			return lo;
		};
		const ranges: HighlightRange[] = [];
		for (const { from, to, kind } of this.marks) {
			// A mark that spans lines becomes one range per line.
			for (
				let line = lineOf(from);
				line <= lineOf(Math.max(from, to - 1));
				line++
			) {
				const start = starts[line] as number;
				const end = (starts[line + 1] ?? this.src.length + 1) - 1;
				const a = Math.max(from, start);
				const b = Math.min(to, end);
				if (b > a) {
					ranges.push({
						line: line + 1,
						col: a - start + 1,
						endCol: b - start + 1,
						kind,
					});
				}
			}
		}
		return ranges;
	}

	// ─── Marks and errors ────────────────────────────────────────────────────

	/** Say what the source from `from` to `to` is. Later marks win. */
	protected mark(from: number, to: number, kind: HighlightKind): void {
		if (to > from) this.marks.push({ from, to, kind });
	}

	/** Mark `from` up to the scan position, less the space at either end. */
	protected markTrimmed(from: number, kind: HighlightKind, to = this.at): void {
		let a = from;
		let b = to;
		while (a < b && /\s/.test(this.src[a] as string)) a += 1;
		while (b > a && /\s/.test(this.src[b - 1] as string)) b -= 1;
		this.mark(a, b, kind);
	}

	/** Record an error at an offset. */
	protected fail(message: string, offset: number): void {
		this.report(message, offset, "error");
	}

	/** Record a warning at an offset: something to tell the author that
	 * does not stop the diagram from being read. */
	protected warn(message: string, offset: number): void {
		this.report(message, offset, "warning");
	}

	private report(
		message: string,
		offset: number,
		severity: ParseError["severity"],
	): void {
		const before = this.src.slice(0, Math.max(0, offset));
		this.errors.push({
			message,
			line: before.split("\n").length,
			col: offset - before.lastIndexOf("\n"),
			severity,
		});
	}

	// ─── What every Mermaid diagram reads the same way ───────────────────────

	/** `accTitle: …`, `accDescr: …`, or `accDescr { … }` at the position:
	 * the diagram's accessible name and description. Says which form it
	 * read, the one-line or the block, or false when neither starts here. */
	protected readAccessibility(ignoreCase = false): "line" | "block" | false {
		const flags = ignoreCase ? "iy" : "y";
		if (this.keyword(new RegExp("(accTitle)[ \\t]*:[ \\t]*", flags))) {
			this.accTitle = this.labelToEndOfLine() || undefined;
			return "line";
		}
		if (this.keyword(new RegExp("(accDescr)[ \\t]*:[ \\t]*", flags))) {
			this.accDescr = this.labelToEndOfLine() || undefined;
			return "line";
		}
		const start = this.at;
		if (!this.keyword(new RegExp("(accDescr)[ \\t]*\\{", flags))) return false;
		const close = this.src.indexOf("}", this.at);
		if (close === -1) {
			this.fail("accDescr { has no closing }.", start);
			this.at = this.src.length;
			return "block";
		}
		const lines: string[] = [];
		while (this.at < close) {
			const from = this.at;
			this.at = Math.min(this.lineEnd(), close);
			this.markTrimmed(from, "label");
			const line = this.src.slice(from, this.at).trim();
			if (line) lines.push(line);
			if (this.at < close) this.at += 1;
		}
		this.accDescr = lines.join("\n") || undefined;
		this.at = close + 1;
		return "block";
	}

	/** The rest of the line as label text. */
	protected labelToEndOfLine(): string {
		const from = this.at;
		const text = this.restOfLine().trim();
		this.markTrimmed(from, "label");
		return text;
	}

	/** `"string"` or `` "`markdown`" `` at the position, which may span
	 * lines. Undefined, with the position unmoved, when neither starts
	 * here. */
	protected quoted(): Text | undefined {
		const found = readQuoted(this.src, this.at);
		if (!found) return undefined;
		this.at = found.end;
		return found.text;
	}

	/** The style declarations that end a statement:
	 * `fill:#f9f,stroke:#333`. A `;` closing the line goes with them.
	 * Undefined, with the error recorded, when what is there is not
	 * `property:value`. */
	protected readDeclarations(): string[] | undefined {
		const from = this.at;
		const styles = splitStyles(this.restOfStatement());
		this.markTrimmed(from, "data");
		if (/^;[ \t]*$/.test(this.peekLine())) this.at += 1;
		const bad = styles.find((style) => !/^[\w-]+\s*:\s*\S/.test(style));
		if (bad !== undefined) {
			this.fail(`"${bad}" is not a property:value.`, from);
			return undefined;
		}
		return styles;
	}

	/** The rest of `classDef name[,name] property:value,…`, after the
	 * keyword at `start`, added to `classDefs`. A second definition of a
	 * name adds to the first, as in Mermaid. */
	protected readClassDef(classDefs: ClassDefs, start: number): void {
		const from = this.at;
		const names = (this.match(/[^\s;]+/y)?.[0] ?? "")
			.split(",")
			.filter(Boolean);
		this.mark(from, this.at, "type");
		this.skipSpaces();
		const styles = this.readDeclarations();
		if (!styles) return;
		if (names.length === 0 || styles.length === 0) {
			this.fail(
				"classDef needs a name and at least one property:value.",
				start,
			);
			return;
		}
		for (const name of names) {
			classDefs[name] = [...(classDefs[name] ?? []), ...styles];
		}
	}

	// ─── Scanning ────────────────────────────────────────────────────────────

	/** Match a sticky (`y`) regex at the position and move past it. */
	protected match(re: RegExp): RegExpExecArray | null {
		re.lastIndex = this.at;
		const m = re.exec(this.src);
		if (!m || m.index !== this.at) return null;
		this.at += m[0].length;
		return m;
	}

	/** `match`, marking what matched as a keyword. Capture group 1, when
	 * the regex has one, is the keyword; anything else it matched is not. */
	protected keyword(re: RegExp): RegExpExecArray | null {
		const start = this.at;
		const m = this.match(re);
		if (m) {
			const word = m[1] ?? m[0];
			const from = start + m[0].indexOf(word);
			this.mark(from, from + word.length, "keyword");
		}
		return m;
	}

	protected skipSpaces(): void {
		while (this.src[this.at] === " " || this.src[this.at] === "\t") {
			this.at += 1;
		}
	}

	/** Skip whitespace, newlines, and statement-ending semicolons. */
	protected skipBlank(): void {
		while (
			this.at < this.src.length &&
			/[\s;]/.test(this.src[this.at] as string)
		) {
			this.at += 1;
		}
	}

	protected lineEnd(): number {
		const nl = this.src.indexOf("\n", this.at);
		return nl === -1 ? this.src.length : nl;
	}

	protected peekLine(): string {
		return this.src.slice(this.at, this.lineEnd());
	}

	protected restOfLine(): string {
		const end = this.lineEnd();
		const text = this.src.slice(this.at, end);
		this.at = end;
		return text;
	}

	/** Up to the end of the line or the next `;`. */
	protected restOfStatement(): string {
		const end = this.lineEnd();
		const semi = this.src.indexOf(";", this.at);
		const stop = semi !== -1 && semi < end ? semi : end;
		const text = this.src.slice(this.at, stop);
		this.at = stop;
		return text;
	}

	protected skipLine(): void {
		this.at = this.lineEnd();
	}

	protected atStatementEnd(): boolean {
		this.skipSpaces();
		const c = this.src[this.at];
		return c === undefined || c === "\n" || c === "\r" || c === ";";
	}

	/** The next word, quoted, for an error message. */
	protected describeHere(): string {
		const word = /^\S{1,20}/.exec(this.peekLine());
		return word ? `"${word[0]}"` : "end of line";
	}
}

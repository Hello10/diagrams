import { SourceParser } from "../../SourceParser.ts";
import { buildGitGraph } from "./gitGraphBuilder.ts";
import {
	COMMIT_TYPES,
	type CommitType,
	GIT_GRAPH_DIRECTIONS,
	type GitGraphAST,
	type GitGraphDirection,
	type GitStatement,
} from "./gitGraphTypes.ts";

/**
 * The one reader of Mermaid git graph source (the 12.4.0 grammar).
 *
 * It scans the source statement by statement, taking tokens where Mermaid's
 * lexer takes them. What it reads goes into the AST and is marked for
 * highlighting; anything it does not recognise is an error. Once the source
 * reads cleanly, the statements are run through `buildGitGraph`, and what
 * that refuses is an error at its statement.
 */

/** Mermaid's `REFERENCE` token, a branch name written bare: letters,
 * digits, and `_`, with `-`, `.`, and `/` inside it. */
const REFERENCE = /\w(?:[-./\w]*[-\w])?/y;

/** Mermaid's `INT` token, which its lexer tries before `REFERENCE`. */
const INT = /0|[1-9][0-9]*(?!\.)/y;

/** Mermaid's `STRING` token: single or double quotes, with backslash
 * escapes. It may span lines. */
const STRING = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/y;

/** The words that are tokens of their own, so a branch of that name is
 * written in quotes. */
const KEYWORDS = new Set<string>([
	"gitgraph",
	"gitGraph",
	"commit",
	"branch",
	"merge",
	"checkout",
	"switch",
	"cherry-pick",
	...COMMIT_TYPES,
	...GIT_GRAPH_DIRECTIONS,
]);

/** What a backslash and a letter stand for inside a string. Any other
 * escaped character stands for itself. */
export const STRING_ESCAPES: Record<string, string> = {
	b: "\b",
	f: "\f",
	n: "\n",
	r: "\r",
	t: "\t",
	v: "\v",
	"0": "\0",
};

type Option = "id" | "msg" | "tag" | "type" | "order" | "parent";

/** The options one statement was written with. */
type Options = {
	id?: string;
	msg?: string;
	tags?: string[];
	type?: CommitType;
	order?: number;
	parent?: string;
};

/** Whether `name` can be written without quotes: Mermaid's lexer would
 * read the whole of it as one `REFERENCE`. */
export function isBareBranchName(name: string): boolean {
	REFERENCE.lastIndex = 0;
	INT.lastIndex = 0;
	return (
		REFERENCE.exec(name)?.[0] === name &&
		!KEYWORDS.has(name) &&
		!INT.test(name) &&
		!name.startsWith("title")
	);
}

export class GitGraphParser extends SourceParser<GitGraphAST> {
	private title: string | undefined;
	/** Where each statement of the AST starts. */
	private readonly starts: number[] = [];

	protected read(): GitGraphAST {
		this.skipLines();
		const direction = this.readHeader();
		const statements: GitStatement[] = [];
		while (true) {
			this.skipLines();
			if (this.at >= this.src.length) break;
			const start = this.at;
			const before = this.errors.length;
			const statement = this.readStatement();
			if (this.errors.length > before || this.at === start) {
				// A statement that could not be read takes the rest of its
				// line with it, and the scan always moves forward.
				this.skipLine();
			} else if (statement) {
				statements.push(statement);
				this.starts.push(start);
			}
		}
		const ast: GitGraphAST = {
			type: "gitgraph",
			title: this.title,
			accTitle: this.accTitle,
			accDescr: this.accDescr,
			direction,
			statements,
		};
		// The statements are a program: what it does is judged once it reads.
		if (this.errors.length === 0) {
			for (const problem of buildGitGraph(ast).problems) {
				const at = this.starts[problem.statement] ?? 0;
				if (problem.severity === "error") this.fail(problem.message, at);
				else this.warn(problem.message, at);
			}
		}
		return ast;
	}

	// ─── Header ──────────────────────────────────────────────────────────────

	/** `gitgraph`, `gitgraph:`, or `gitgraph LR:` with any of the three
	 * directions; `gitGraph`, as Mermaid has it, is read the same.
	 * Statements may follow on the same line. */
	private readHeader(): GitGraphDirection {
		const start = this.at;
		if (this.keyword(/(git[gG]raph):/y)) return "LR";
		if (!this.keyword(/git[gG]raph(?=\s|%%|$)/y)) {
			this.fail("A git graph starts with gitgraph.", start);
			this.skipLine();
			return "LR";
		}
		this.skipInline();
		if (this.match(/:/y)) return "LR";
		const word = this.peekWord();
		const direction = GIT_GRAPH_DIRECTIONS.find((d) => d === word);
		if (!direction) return "LR";
		this.mark(this.at, this.at + direction.length, "keyword");
		this.at += direction.length;
		this.skipInline();
		if (!this.match(/:/y)) {
			this.fail(`Expected ":" after ${direction}.`, this.at);
			this.skipLine();
		}
		return direction;
	}

	// ─── Statements ──────────────────────────────────────────────────────────

	private readStatement(): GitStatement | undefined {
		const start = this.at;
		const word = this.peekWord();
		switch (word) {
			case "commit": {
				this.takeKeyword(word);
				const options = this.readOptions(word, ["id", "msg", "tag", "type"]);
				return (
					options && {
						kind: "commit",
						id: options.id,
						message: options.msg,
						tags: options.tags,
						type: options.type,
					}
				);
			}
			case "branch": {
				this.takeKeyword(word);
				const name = this.readBranchName(word);
				if (name === undefined) return undefined;
				const options = this.readOptions(word, ["order"]);
				return options && { kind: "branch", name, order: options.order };
			}
			case "checkout":
			case "switch": {
				this.takeKeyword(word);
				const branch = this.readBranchName(word);
				if (branch === undefined || !this.readOptions(word, [])) {
					return undefined;
				}
				return { kind: "checkout", branch };
			}
			case "merge": {
				this.takeKeyword(word);
				const branch = this.readBranchName(word);
				if (branch === undefined) return undefined;
				const options = this.readOptions(word, ["id", "tag", "type"]);
				return (
					options && {
						kind: "merge",
						branch,
						id: options.id,
						tags: options.tags,
						type: options.type,
					}
				);
			}
			case "cherry-pick": {
				this.takeKeyword(word);
				const options = this.readOptions(word, ["id", "tag", "parent"]);
				return (
					options && {
						kind: "cherry-pick",
						id: options.id,
						tags: options.tags,
						parent: options.parent,
					}
				);
			}
			default:
		}
		// `title`, alone or before a space. A longer word that starts with
		// it is not a statement.
		if (this.keyword(/title(?=[ \t]|\n|$)/y)) {
			const from = this.at;
			const text = this.match(/(?:(?!%%)[^\n])*/y)?.[0] ?? "";
			this.markTrimmed(from, "label");
			this.title = text.trim() || undefined;
			this.skipInline();
			return undefined;
		}
		const accessibility = this.readAccessibility();
		if (accessibility) {
			if (accessibility === "block" && !this.atEndOfLine()) {
				this.fail(`Unexpected ${this.describeHere()} after }.`, this.at);
			}
			return undefined;
		}
		this.fail(
			`Unexpected ${this.describeHere()}: a statement is commit, branch, checkout, switch, merge, or cherry-pick.`,
			start,
		);
		return undefined;
	}

	/** The options that end a statement, each of which may be one of
	 * `allowed`, to the end of the line. A commit's message may stand
	 * without its `msg:`. Undefined, with the error recorded, when
	 * something else is there. */
	private readOptions(
		statement: string,
		allowed: Option[],
	): Options | undefined {
		const options: Options = {};
		let open = allowed;
		while (true) {
			if (this.atEndOfLine()) return options;
			const start = this.at;
			const key = this.match(/(id|msg|tag|type|order|parent):/y)?.[1] as
				| Option
				| undefined;
			if (key === undefined) {
				// A string with no key is a commit's message.
				const message = open.includes("msg") ? this.readString() : undefined;
				if (message === undefined) {
					// An unclosed string has said so already.
					if (this.at === start) {
						this.fail(this.unexpected(statement, open), start);
					}
					return undefined;
				}
				options.msg = message;
				continue;
			}
			if (!open.includes(key)) {
				this.at = start;
				this.fail(this.unexpected(statement, open), start);
				return undefined;
			}
			this.mark(start, this.at, "property");
			this.skipInline();
			if (key === "type") {
				const word = this.peekWord();
				const type = COMMIT_TYPES.find((t) => t === word);
				if (!type) {
					this.fail("type: is one of NORMAL, REVERSE, HIGHLIGHT.", this.at);
					return undefined;
				}
				this.mark(this.at, this.at + type.length, "data");
				this.at += type.length;
				options.type = type;
			} else if (key === "order") {
				// One `order:`, and nothing after it.
				const number = this.match(/(?:0|[1-9][0-9]*)(?![-./\w])/y);
				if (!number) {
					this.fail("order: takes a whole number.", this.at);
					return undefined;
				}
				this.mark(this.at - number[0].length, this.at, "data");
				options.order = Number(number[0]);
				open = [];
			} else {
				const at = this.at;
				const text = this.readString();
				if (text === undefined) {
					if (this.at === at) {
						this.fail(`Expected a quoted string after ${key}:.`, at);
					}
					return undefined;
				}
				if (key === "tag") options.tags = [...(options.tags ?? []), text];
				else options[key] = text;
			}
		}
	}

	private unexpected(statement: string, allowed: Option[]): string {
		const takes =
			allowed.length === 0
				? "nothing more"
				: allowed
						.map((option) => (option === "msg" ? "a message" : `${option}:`))
						.join(", ");
		return `Unexpected ${this.describeHere()}: ${statement} takes ${takes}.`;
	}

	// ─── Tokens ──────────────────────────────────────────────────────────────

	/** The name after `branch`, `checkout`, `switch`, or `merge`: bare, or
	 * in quotes. Undefined, with the error recorded, when no name is
	 * there. */
	private readBranchName(statement: string): string | undefined {
		this.skipInline();
		const start = this.at;
		const quoted = this.readString("type");
		if (quoted !== undefined) return quoted;
		if (this.at !== start) return undefined;
		// A name is read after the tokens Mermaid's lexer tries first.
		const number = this.peek(INT);
		const word = this.peek(REFERENCE);
		if (number !== undefined || word?.startsWith("title")) {
			const whole = word ?? number ?? "";
			this.fail(
				number !== undefined
					? `"${whole}" starts as a number: write the name in quotes.`
					: `"${whole}" starts as a title: write the name in quotes.`,
				start,
			);
			return undefined;
		}
		if (word === undefined) {
			this.fail(
				`Expected a branch name after ${statement}, not ${this.describeHere()}.`,
				start,
			);
			return undefined;
		}
		if (KEYWORDS.has(word)) {
			this.fail(
				`"${word}" is a keyword: as a branch name it is written in quotes.`,
				start,
			);
			return undefined;
		}
		this.at += word.length;
		this.mark(start, this.at, "type");
		return word;
	}

	/** A string at the position, as the text it stands for. Undefined when
	 * none starts here; undefined with the error recorded, and the position
	 * moved, when one starts and never closes. */
	private readString(kind: "string" | "type" = "string"): string | undefined {
		const start = this.at;
		const raw = this.match(STRING)?.[0];
		if (raw === undefined) {
			const quote = this.src[start];
			if (quote === '"' || quote === "'") {
				this.fail(`This string has no closing ${quote}.`, start);
				this.at = start + 1;
			}
			return undefined;
		}
		this.mark(start, this.at, kind);
		return raw
			.slice(1, -1)
			.replace(/\\([\s\S])/g, (_, c: string) => STRING_ESCAPES[c] ?? c);
	}

	/** The bare word at the position, as far as a branch name would run,
	 * without moving past it. */
	private peekWord(): string | undefined {
		return this.peek(REFERENCE);
	}

	private peek(re: RegExp): string | undefined {
		const at = this.at;
		const found = this.match(re)?.[0];
		this.at = at;
		return found;
	}

	/** Move past a keyword already seen at the position. */
	private takeKeyword(word: string): void {
		this.mark(this.at, this.at + word.length, "keyword");
		this.at += word.length;
	}

	/** Skip spaces, and a `%%` comment that ends the line. */
	private skipInline(): void {
		this.skipSpaces();
		if (this.src.startsWith("%%", this.at)) {
			const from = this.at;
			this.skipLine();
			this.markTrimmed(from, "comment");
		}
	}

	/** Skip blank lines, and comments. */
	private skipLines(): void {
		while (true) {
			this.skipInline();
			if (this.src[this.at] !== "\n") return;
			this.at += 1;
		}
	}

	private atEndOfLine(): boolean {
		this.skipInline();
		return this.at >= this.src.length || this.src[this.at] === "\n";
	}
}

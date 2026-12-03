import type { HighlightKind } from "../../highlight.ts";
import { SourceParser } from "../../SourceParser.ts";
import { decodeMarkup, plainLabel } from "../../text.ts";
import type {
	JourneyDiagramAST,
	JourneySection,
	JourneyTask,
} from "./journeyTypes.ts";

/**
 * The one reader of Mermaid user journey source (the 12.x grammar).
 *
 * A journey is a list of statements, one to a line: a title, a section, or
 * a task, `name: score: actors`. Text runs until a `:` or `,` that divides
 * the statement, a `#` that starts a comment, or the end of the line. What
 * is read goes into the AST and is marked for highlighting; anything else
 * is an error rather than a guess.
 */

/** An entity code (`#9829;`, `#quot;`), whose `#` and `;` are text. */
const ENTITY = "#\\w+;";

/** Free text up to a comment, a `;`, or the end of the line; and the same
 * stopping at a `:` as well, or at a `:` or a `,`. */
const TEXT = new RegExp(`(?:${ENTITY}|[^#\\n;])*`, "y");
const TEXT_TO_COLON = new RegExp(`(?:${ENTITY}|[^#:\\n;])*`, "y");
const TEXT_TO_COMMA = new RegExp(`(?:${ENTITY}|[^#:,\\n;])*`, "y");

/** `title` and `section`, each followed by its text. Mermaid's lexer reads
 * keywords in any case. A `section` name stops at a `:`, so it cannot
 * start with one. */
const TITLE = new RegExp(`(title)[ \\t]+(?=${ENTITY}|[^#\\n;\\s])`, "iy");
const SECTION = new RegExp(`(section)[ \\t]+(?=${ENTITY}|[^#:\\n;\\s])`, "iy");

/** The header, in the case Mermaid's detector wants it in; and the same
 * word in any case, which its lexer reads as the header wherever a
 * statement starts with it. */
const HEADER = /journey(?!\w)/y;
const HEADER_AGAIN = /journey(?!\w)/iy;

const SCORE = /^\d+(?:\.\d+)?$/;

export class JourneyParser extends SourceParser<JourneyDiagramAST> {
	private title: string | undefined;
	private readonly sections: JourneySection[] = [];

	protected read(): JourneyDiagramAST {
		this.skipBlankAndComments();
		if (!this.keyword(HEADER)) {
			this.fail("A user journey starts with journey.", this.at);
			this.skipLine();
		}
		while (true) {
			this.skipBlankAndComments();
			if (this.at >= this.src.length) break;
			const start = this.at;
			const before = this.errors.length;
			this.readStatement();
			// A statement that could not be read takes the rest of its line
			// with it, and the scan always moves forward.
			if (this.errors.length > before || this.at === start) this.skipLine();
		}
		return {
			type: "journey",
			title: this.title,
			accTitle: this.accTitle,
			accDescr: this.accDescr,
			sections: this.sections,
		};
	}

	private readStatement(): void {
		const start = this.at;
		if (this.match(HEADER_AGAIN)) {
			this.fail(
				`"${this.src.slice(start, this.at)}" starts the diagram, and cannot start a statement or a task name.`,
				start,
			);
			return;
		}
		if (this.keyword(TITLE)) {
			this.title = plainLabel(this.text(TEXT, "label")) || undefined;
			this.endStatement();
			return;
		}
		if (this.readAccessibility(true)) return;
		if (this.keyword(SECTION)) {
			const name = this.text(TEXT_TO_COLON, "label");
			if (!name) {
				this.fail("Expected a section name.", this.at);
				return;
			}
			this.sections.push({ name, tasks: [] });
			if (this.src[this.at] === ":") {
				this.fail('A section name cannot hold ":": write it #58;.', this.at);
				return;
			}
			this.endStatement();
			return;
		}
		this.readTask();
	}

	/** `name: score`, `name: score: actor, actor`. Mermaid's own tests
	 * also write `name: score:`, which names nobody. */
	private readTask(): void {
		const start = this.at;
		const name = this.text(TEXT_TO_COLON, "label");
		if (this.src[this.at] !== ":") {
			if (!name) this.fail(`Unexpected ${this.describeHere()}.`, start);
			else if (/^(title|section)$/i.test(name)) {
				this.fail(`Expected text after ${name}.`, this.at);
			} else {
				this.fail(
					`Expected ":" and a score after "${brief(name)}": a task is written name: score: actors.`,
					this.at,
				);
			}
			return;
		}
		if (!name) {
			this.fail('Expected a task name before ":".', start);
			return;
		}
		this.divider();
		const scoreAt = this.at;
		const written = this.raw(TEXT_TO_COLON, "data");
		if (!SCORE.test(written)) {
			this.fail(
				written
					? `"${brief(written)}" is not a score: a score is a number from 1 to 5.`
					: "Expected a score, a number from 1 to 5.",
				scoreAt,
			);
			return;
		}
		const score = Number(written);
		if (score < 1 || score > 5) {
			this.fail(`Score ${written} is outside 1 to 5.`, scoreAt);
			return;
		}

		const actors: string[] = [];
		if (this.src[this.at] === ":") {
			this.divider();
			while (true) {
				const actorAt = this.at;
				const actor = plainLabel(this.text(TEXT_TO_COMMA, "type"));
				const more = this.src[this.at] === ",";
				if (!actor) {
					if (actors.length === 0 && !more) break;
					this.fail("Expected an actor name.", actorAt);
					return;
				}
				actors.push(actor);
				if (!more) break;
				this.divider();
			}
			if (this.src[this.at] === ":") {
				this.fail(
					'Unexpected ":": a task is a name, a score, and actors. In a name it is written #58;.',
					this.at,
				);
				return;
			}
		}
		if (!this.endStatement()) return;

		const task: JourneyTask = { name, score, actors };
		const section = this.sections.at(-1);
		if (section) section.tasks.push(task);
		else this.sections.push({ tasks: [task] });
	}

	/** The `:` or `,` at the position, and the space after it. */
	private divider(): void {
		this.mark(this.at, this.at + 1, "operator");
		this.at += 1;
		this.skipSpaces();
	}

	/** What `stop` matches at the position, as written, marked as `kind`. */
	private raw(stop: RegExp, kind: HighlightKind): string {
		const from = this.at;
		const raw = this.match(stop)?.[0] ?? "";
		this.markTrimmed(from, kind);
		return raw.trim();
	}

	/** `raw`, as the text displays: entity codes decoded, and a line break
	 * for each `<br>`. */
	private text(stop: RegExp, kind: HighlightKind): string {
		return decodeMarkup(this.raw(stop, kind))
			.split("\n")
			.map((line) => line.trim())
			.join("\n")
			.trim();
	}

	/** After a statement: a comment or the end of the line. Anything else
	 * is an error, a `;` included, which ends nothing in a journey. */
	private endStatement(): boolean {
		this.skipSpaces();
		this.skipComment();
		if (this.at >= this.src.length || this.src[this.at] === "\n") return true;
		this.fail(`Unexpected ${this.describeHere()}.`, this.at);
		return false;
	}

	/** A `#` that does not start an entity code starts a comment that runs
	 * to the end of the line, as does a `%%` where a statement would start. */
	private skipComment(): void {
		const entity = new RegExp(ENTITY, "y");
		entity.lastIndex = this.at;
		const hash = this.src[this.at] === "#" && !entity.test(this.src);
		if (!hash && !this.src.startsWith("%%", this.at)) return;
		const from = this.at;
		this.skipLine();
		this.markTrimmed(from, "comment");
	}

	private skipBlankAndComments(): void {
		while (true) {
			const before = this.at;
			this.match(/\s*/y);
			this.skipComment();
			if (this.at === before) return;
		}
	}
}

/** Text short enough to quote in an error message, on one line. */
function brief(text: string): string {
	const line = text.replace(/\n/g, " ");
	return line.length > 40 ? `${line.slice(0, 40)}…` : line;
}

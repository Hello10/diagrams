import { SourceParser } from "../../SourceParser.ts";
import type {
	StoryAct,
	StoryAST,
	StoryEvent,
	StoryExpr,
	StoryPart,
	StoryScenario,
} from "./storyTypes.ts";

/**
 * The one reader of story source.
 *
 * A story is `story`, alone on its line, then a list of fields, one to a
 * line, each a keyword, a colon, and its text: `persona:`, `action:`, and `benefit:`, then scenarios. A
 * scenario is a name, one `given:`, and one or more `when:` and `then:`
 * pairs, with an `emits:` after the `then:` an event happens at. A line
 * that starts with no keyword carries on the text of the field before it.
 *
 * A step's text holds AND, OR, NOT, and parens with their ordinary
 * meaning: NOT binds first, then AND, then OR. Text in quotes or a code
 * span is text whatever it holds.
 */

const KEYWORDS = [
	"persona",
	"action",
	"benefit",
	"scenario",
	"given",
	"when",
	"then",
	"emits",
] as const;
type Keyword = (typeof KEYWORDS)[number];

const HEADER = /story(?![\w-])/y;
const FIELD = new RegExp(`(${KEYWORDS.join("|")})[ \\t]*:`, "y");
const QUALIFIER = /@(?:now|next|\d+(?:\.\d+\.\d+)?)(?!\w|\.\w)/y;
const EVENT = /^([\w.-]+)(?:\(([^()]*)\))?$/;

/** A field as written: its keyword and the stretches of text it has, one
 * for each line. */
type Field = {
	keyword: Keyword;
	at: number;
	spans: { from: number; to: number }[];
};

type Token = { from: number; to: number } & (
	| { kind: "word"; text: string }
	| { kind: "and" | "or" | "not" | "open" | "close" }
	| { kind: "part"; part: StoryPart }
);

export class StoryParser extends SourceParser<StoryAST> {
	private tokens: Token[] = [];
	private next = 0;

	protected read(): StoryAST {
		this.readHeader();
		const fields = this.readFields();
		const ast: StoryAST = {
			type: "story",
			persona: [],
			action: [],
			benefit: [],
			scenarios: [],
		};
		const seen = new Set<Keyword>();
		const names = new Set<string>();
		let scenario: Draft | undefined;
		const close = () => {
			if (scenario) this.finish(scenario, ast.scenarios);
			scenario = undefined;
		};

		for (const field of fields) {
			const { keyword } = field;
			if (
				keyword === "persona" ||
				keyword === "action" ||
				keyword === "benefit"
			) {
				if (seen.has(keyword)) {
					this.fail(`${keyword}: is written once.`, field.at);
				} else if (scenario || ast.scenarios.length > 0) {
					this.fail(`${keyword}: comes before the scenarios.`, field.at);
				} else {
					seen.add(keyword);
					ast[keyword] = this.readProse(field);
				}
				continue;
			}
			if (keyword === "scenario") {
				close();
				scenario = this.readScenario(field, names);
				continue;
			}
			if (!scenario) {
				this.fail(`${keyword}: belongs to a scenario.`, field.at);
				continue;
			}
			if (keyword === "emits") {
				const event = this.readEvent(field);
				if (scenario.broken) continue;
				const act = scenario.acts.at(-1);
				if (scenario.expects !== "when" || !act) {
					this.fail("emits: follows the then: it happens at.", field.at);
				} else if (event) {
					act.emits.push(event);
				}
				continue;
			}
			const expr = this.readExpr(field);
			if (keyword !== scenario.expects) {
				if (!scenario.broken) {
					this.fail(
						`Scenario ${scenario.name}: steps must be given, then when and then in pairs.`,
						field.at,
					);
				}
				scenario.broken = true;
				continue;
			}
			if (!expr) scenario.broken = true;
			if (keyword === "given") {
				scenario.given = expr;
				scenario.expects = "when";
			} else if (keyword === "when") {
				scenario.when = expr;
				scenario.expects = "then";
			} else {
				if (scenario.when && expr) {
					// An act's `then` is a step, never a function.
					// oxlint-disable-next-line unicorn/no-thenable
					scenario.acts.push({ when: scenario.when, then: expr, emits: [] });
				}
				scenario.expects = "when";
			}
		}
		close();

		const missing = (["persona", "action", "benefit"] as const).filter(
			(keyword) => !seen.has(keyword),
		);
		if (missing.length > 0) {
			this.fail(
				`A story needs persona:, action:, and benefit:. Missing: ${missing.join(", ")}.`,
				fields[0]?.at ?? 0,
			);
		}
		return ast;
	}

	// ─── Header ──────────────────────────────────────────────────────────────

	/** `story`, alone on its line. A source without it is read on, so that
	 * what else is wrong with it is reported too. */
	private readHeader(): void {
		this.skipBlank();
		if (!this.keyword(HEADER)) {
			this.fail("A story starts with story.", this.at);
			return;
		}
		this.skipSpaces();
		if (this.at < this.src.length && this.src[this.at] !== "\n") {
			this.fail(
				`Unexpected ${this.describeHere()} after story: the fields start on the next line.`,
				this.at,
			);
		}
		this.skipLine();
	}

	// ─── Fields ──────────────────────────────────────────────────────────────

	/** Split the source into fields. A line that starts with no keyword
	 * belongs to the field before it. */
	private readFields(): Field[] {
		const fields: Field[] = [];
		while (this.at < this.src.length) {
			this.skipSpaces();
			const lineStart = this.at;
			const m = this.keyword(FIELD);
			const end = this.lineEnd();
			if (m) {
				fields.push({
					keyword: m[1] as Keyword,
					at: lineStart,
					spans: [{ from: this.at, to: end }],
				});
			} else if (this.src.slice(this.at, end).trim()) {
				const last = fields.at(-1);
				if (!last || last.keyword === "scenario" || last.keyword === "emits") {
					this.fail(
						`Unexpected ${this.describeHere()}: a line starts with ${KEYWORDS.map((k) => `${k}:`).join(", ")}.`,
						this.at,
					);
				} else {
					last.spans.push({ from: this.at, to: end });
				}
			}
			this.at = Math.min(end + 1, this.src.length);
			if (end >= this.src.length) break;
		}
		return fields;
	}

	private text(field: Field): string {
		return field.spans
			.map(({ from, to }) => this.src.slice(from, to).trim())
			.filter(Boolean)
			.join(" ");
	}

	/** `scenario: [@automated|@manual] Name`. */
	private readScenario(field: Field, names: Set<string>): Draft {
		const span = field.spans[0] as { from: number; to: number };
		let from = span.from;
		while (from < span.to && /\s/.test(this.src[from] as string)) from += 1;
		let verification: StoryScenario["verification"] = "automated";
		const tag = /^@(\S*)/.exec(this.src.slice(from, span.to));
		if (tag) {
			if (tag[1] === "automated" || tag[1] === "manual") {
				verification = tag[1];
				this.mark(from, from + tag[0].length, "mode");
			} else {
				this.fail(
					`"${tag[0]}" is not a verification: write @automated or @manual.`,
					from,
				);
			}
			from += tag[0].length;
		}
		const name = this.src.slice(from, span.to).trim();
		this.at = span.to;
		this.markTrimmed(from, "type");
		if (!name) this.fail("Expected a scenario name.", field.at);
		else if (names.has(name)) {
			this.fail(`Two scenarios are named ${name}.`, field.at);
		}
		names.add(name);
		return {
			at: field.at,
			name,
			verification,
			acts: [],
			expects: "given",
			broken: !name,
		};
	}

	/** Keep a scenario that was read whole. A broken one has had its error
	 * reported; one that only stops short is reported here. */
	private finish(draft: Draft, scenarios: StoryScenario[]): void {
		if (draft.broken) return;
		if (!draft.given || draft.acts.length === 0 || draft.expects !== "when") {
			this.fail(
				`Scenario ${draft.name}: steps must be given, then when and then in pairs.`,
				draft.at,
			);
			return;
		}
		scenarios.push({
			name: draft.name,
			verification: draft.verification,
			given: draft.given,
			acts: draft.acts,
		});
	}

	/** `emits: name(field, field)`. */
	private readEvent(field: Field): StoryEvent | undefined {
		const span = field.spans[0] as { from: number; to: number };
		const written = this.src.slice(span.from, span.to).trim();
		const from = written ? this.src.indexOf(written, span.from) : field.at;
		const m = EVENT.exec(written);
		const fields = (m?.[2] ?? "")
			.split(",")
			.map((name) => name.trim())
			.filter(Boolean);
		if (!m || fields.some((name) => !/^[\w.-]+$/.test(name))) {
			this.fail("Expected an event as name(field, field).", from);
			return undefined;
		}
		const name = m[1] as string;
		this.mark(from, from + name.length, "event");
		this.mark(from + name.length, from + written.length, "property");
		return { name, fields };
	}

	// ─── Text ────────────────────────────────────────────────────────────────

	/** A field's text as words, operators, parens, and references. */
	private tokenize(field: Field, operators: boolean): Token[] {
		const tokens: Token[] = [];
		for (const span of field.spans) {
			this.at = span.from;
			while (true) {
				while (this.at < span.to && /\s/.test(this.src[this.at] as string)) {
					this.at += 1;
				}
				if (this.at >= span.to) break;
				const from = this.at;
				const reference = this.readReference(span.to);
				if (reference) {
					this.mark(
						from,
						this.at,
						reference.kind === "element" ? "handle" : "type",
					);
					tokens.push({ kind: "part", part: reference, from, to: this.at });
					continue;
				}
				const c = this.src[from] as string;
				const closing =
					c === '"' || c === "`" ? this.src.indexOf(c, from + 1) : -1;
				if (closing !== -1 && closing < span.to) {
					this.at = closing + 1;
					this.mark(from, this.at, "string");
					// Punctuation written against the closing quote stays with it.
					this.match(/[^\s()&]*/y);
					tokens.push({
						kind: "word",
						text: this.src.slice(from, this.at),
						from,
						to: this.at,
					});
					continue;
				}
				if (operators && (c === "(" || c === ")")) {
					this.at += 1;
					tokens.push({
						kind: c === "(" ? "open" : "close",
						from,
						to: this.at,
					});
					continue;
				}
				this.match(operators ? /[^\s()]+/y : /\S+/y);
				const to = this.at;
				const text = this.src.slice(from, to);
				if (operators && (text === "AND" || text === "OR" || text === "NOT")) {
					this.mark(from, to, "operator");
					tokens.push({
						kind: text.toLowerCase() as "and" | "or" | "not",
						from,
						to,
					});
				} else {
					if (operators && /^(AND|OR|NOT)[.,;:!?]+$/.test(text)) {
						this.warn(
							`"${text}" is read as text: an operator stands on its own.`,
							from,
						);
					}
					this.mark(from, to, "label");
					tokens.push({ kind: "word", text, from, to });
				}
			}
		}
		return tokens;
	}

	/** `&&interface(element)` or `&type(id)` at the position, with the
	 * qualifier after it. The parens balance, so an element may hold them. */
	private readReference(limit: number): StoryPart | undefined {
		const start = this.at;
		const head = this.match(/(&&?)([A-Za-z][\w-]*)\(/y);
		if (!head) return undefined;
		let depth = 1;
		let end = this.at;
		while (end < limit && depth > 0) {
			if (this.src[end] === "(") depth += 1;
			if (this.src[end] === ")") depth -= 1;
			end += 1;
		}
		if (depth > 0) {
			this.at = start;
			return undefined;
		}
		const inside = this.src.slice(this.at, end - 1).trim();
		this.at = end;
		const qualifier = this.match(QUALIFIER)?.[0].slice(1);
		const name = head[2] as string;
		return head[1] === "&&"
			? {
					kind: "element",
					interface: name,
					element: inside,
					...(qualifier ? { qualifier } : {}),
				}
			: {
					kind: "reference",
					type: name,
					id: inside,
					...(qualifier ? { qualifier } : {}),
				};
	}

	/** Text that holds references and no logic: a persona, an action, a
	 * benefit. */
	private readProse(field: Field): StoryPart[] {
		const tokens = this.tokenize(field, false);
		if (tokens.length === 0) {
			this.fail(`Expected text after ${field.keyword}:.`, field.at);
		}
		const parts: StoryPart[] = [];
		for (const token of tokens) {
			if (token.kind === "part") parts.push(token.part);
			else if (token.kind === "word") addText(parts, token.text);
		}
		return parts;
	}

	/** A step's text as an expression. Undefined, with the error recorded,
	 * when it cannot be read. */
	private readExpr(field: Field): StoryExpr | undefined {
		this.tokens = this.tokenize(field, true);
		this.next = 0;
		if (this.tokens.length === 0) {
			this.fail(`Expected text after ${field.keyword}:.`, field.at);
			return undefined;
		}
		const before = this.errors.length;
		const expr = this.or();
		const extra = this.tokens[this.next];
		if (extra && this.errors.length === before) {
			this.fail('Unexpected ")".', extra.from);
		}
		return this.errors.length === before ? expr : undefined;
	}

	private or(): StoryExpr {
		const items = [this.and()];
		while (this.tokens[this.next]?.kind === "or") {
			this.next += 1;
			items.push(this.and());
		}
		return items.length === 1 ? (items[0] as StoryExpr) : { kind: "or", items };
	}

	private and(): StoryExpr {
		const items = [this.condition()];
		while (this.tokens[this.next]?.kind === "and") {
			this.next += 1;
			items.push(this.condition());
		}
		return items.length === 1
			? (items[0] as StoryExpr)
			: { kind: "and", items };
	}

	private condition(): StoryExpr {
		const parts: StoryPart[] = [];
		const start = this.tokens[this.next] ?? this.tokens[this.next - 1];
		while (true) {
			const token = this.tokens[this.next];
			if (
				!token ||
				token.kind === "and" ||
				token.kind === "or" ||
				token.kind === "close"
			) {
				break;
			}
			this.next += 1;
			if (token.kind === "word") addText(parts, token.text);
			else if (token.kind === "not") parts.push({ kind: "not" });
			else if (token.kind === "part") parts.push(token.part);
			else this.group(parts, token);
		}
		if (parts.every((part) => part.kind === "not")) {
			const token = this.tokens[this.next];
			const what =
				token?.kind === "and" ? "AND" : token?.kind === "or" ? "OR" : undefined;
			this.fail(
				what
					? `Expected a condition before ${what}.`
					: parts.length > 0
						? "Expected a condition after NOT."
						: "Expected a condition.",
				token?.from ?? start?.to ?? 0,
			);
		}
		return { kind: "condition", parts };
	}

	/** `( … )` after its opening paren. Parens around plain text are text. */
	private group(parts: StoryPart[], open: Token): void {
		const expr = this.or();
		const close = this.tokens[this.next];
		if (close?.kind !== "close") {
			this.fail('"(" is never closed.', open.from);
			return;
		}
		this.next += 1;
		if (expr.kind !== "condition") {
			this.mark(open.from, open.to, "operator");
			this.mark(close.from, close.to, "operator");
			parts.push({ kind: "group", expr });
			return;
		}
		addText(parts, "(", true);
		for (const part of expr.parts) {
			if (part.kind === "text") addText(parts, part.text, true);
			else parts.push(part);
		}
		addText(parts, ")", true);
	}
}

/** A scenario while it is being read. */
type Draft = {
	at: number;
	name: string;
	verification: StoryScenario["verification"];
	given?: StoryExpr;
	/** A `when` waiting for its `then`. */
	when?: StoryExpr;
	acts: StoryAct[];
	/** The step that has to come next. */
	expects: "given" | "when" | "then";
	/** An error in it has been reported, and it is left out. */
	broken?: boolean;
};

/** Add a word to the text a condition ends with, or start one. A paren
 * sits against the text it encloses. */
function addText(parts: StoryPart[], word: string, paren = false): void {
	const last = parts.at(-1);
	if (last?.kind !== "text") {
		parts.push({ kind: "text", text: word });
		return;
	}
	const tight = last.text.endsWith("(") || (paren && word === ")");
	last.text += tight ? word : ` ${word}`;
}

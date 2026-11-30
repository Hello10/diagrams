import type { HighlightKind } from "../../highlight.ts";
import { SourceParser } from "../../SourceParser.ts";
import { isCssColor } from "../../styling.ts";
import { decodeText, plainLabel } from "../../text.ts";
import {
	ARROW_TYPES,
	type ArrowType,
	type AutonumberStatement,
	type MessageStatement,
	PARTICIPANT_KINDS,
	type Participant,
	type ParticipantBox,
	type ParticipantKind,
	type SequenceDiagramAST,
	type SequenceStatement,
} from "./sequenceTypes.ts";

/**
 * The one reader of Mermaid sequence diagram source (the 12.x grammar).
 *
 * It scans the source statement by statement, the way Mermaid's lexer does:
 * participant ids hold spaces and dashes, message text runs to the end of
 * its statement whatever it holds, and the arrows are their own alphabet.
 * What it reads goes into the AST and is marked for highlighting; anything
 * it does not recognise is an error rather than a guess.
 */

/** Words Mermaid's lexer reads as keywords wherever a token starts, so none
 * of them can begin a participant id in a message or a note. */
const KEYWORD = new RegExp(
	"(par_over|participant|actor|create|destroy|loop|rect|opt|alt|else|par|and|" +
		"critical|option|break|end|box|over|note|activate|deactivate|" +
		"sequenceDiagram|autonumber|off)(?![A-Za-z0-9_])",
	"iy",
);

/** A participant id where a message or note names it: Mermaid's `ACTOR`
 * token. It may hold spaces, and dashes that do not start an arrow. */
const ACTOR =
	/[^/\\+()<\->:\n,;]+(?:(?!-x|--x|-\)|--\)|-\|\\|-\\|-\/|-\/\/|-\|\/|\/\|-|\\\|-|\/\/-|\\\\-|--\|\\|--|\(\))-*[^+<\->:\n,;]+)*/iy;

/** Mermaid's `NUM` token, which comes before `ACTOR`. */
const NUMBER_THEN_SPACE = /(?:\d+(?:\.\d{1,2})?|\.\d{1,2})(?=[ \n])/y;

/** Free text, to the end of its statement: a `;`, a `#` comment, or the end
 * of the line. The `#` and `;` of an entity code (`#9829;`) are text. */
const TEXT = /(?:#\w+;|[^#\n;])*/y;

const ARROWS_LONGEST_FIRST = [...ARROW_TYPES].sort(
	(a, b) => b.length - a.length,
);

const BRANCH_WORDS = new Set(["else", "and", "option"]);

type Block = "loop" | "opt" | "break" | "rect" | "alt" | "par" | "critical";

/** The word that starts a further branch of each branched block. */
const BRANCH_OF: Partial<Record<Block, string>> = {
	alt: "else",
	par: "and",
	critical: "option",
};

type Section = { label: string; statements: SequenceStatement[] };

export class SequenceParser extends SourceParser<SequenceDiagramAST> {
	private participants: Participant[] = [];
	private byId = new Map<string, Participant>();
	private boxOf = new Map<string, ParticipantBox>();
	private boxes: ParticipantBox[] = [];
	private title: string | undefined;
	private accTitle: string | undefined;
	private accDescr: string | undefined;
	private wrap = false;
	private mirrorActors = true;
	/** Open activations per participant, for `deactivate` to close. */
	private active = new Map<string, number>();
	/** A `create` waiting for the message that creates its participant. */
	private pendingCreate: { actor: string; at: number } | undefined;
	/** A `destroy` waiting for the message that ends its participant. */
	private pendingDestroy: { actor: string; at: number } | undefined;

	constructor(source: string) {
		super(source);
		// The base blanks directives out of `src`; what they say is read here.
		for (const m of source.matchAll(/%%\{([\s\S]*?)\}%%/g)) {
			this.readDirective(m[1] ?? "");
		}
	}

	protected read(): SequenceDiagramAST {
		this.skipBlankAndComments();
		if (!this.keyword(/sequenceDiagram(?![A-Za-z0-9_])/y)) {
			this.fail("A sequence diagram starts with sequenceDiagram.", this.at);
		}
		const statements: SequenceStatement[] = [];
		this.parseDocument(statements, null);
		if (this.pendingCreate) {
			this.fail(
				`create ${this.pendingCreate.actor} is not followed by a message to ${this.pendingCreate.actor}.`,
				this.pendingCreate.at,
			);
		}
		if (this.pendingDestroy) {
			this.fail(
				`destroy ${this.pendingDestroy.actor} is not followed by a message to or from ${this.pendingDestroy.actor}.`,
				this.pendingDestroy.at,
			);
		}
		return {
			type: "sequenceDiagram",
			title: this.title,
			accTitle: this.accTitle,
			accDescr: this.accDescr,
			participants: this.participants,
			boxes: this.boxes,
			statements,
			wrap: this.wrap,
			mirrorActors: this.mirrorActors,
		};
	}

	/** `%%{wrap}%%` and the two `init` settings the renderer honours. The
	 * rest of an init directive configures Mermaid's own renderer. */
	private readDirective(body: string): void {
		const text = body.trim();
		if (/^wrap$/i.test(text)) {
			this.wrap = true;
			return;
		}
		const init = /^(?:init|initialize)\s*:([\s\S]*)$/i.exec(text);
		if (!init?.[1]) return;
		let config: unknown;
		try {
			config = JSON.parse(init[1].replace(/'/g, '"'));
		} catch {
			return;
		}
		if (!isRecord(config)) return;
		const sequence = isRecord(config.sequence) ? config.sequence : {};
		if (typeof sequence.mirrorActors === "boolean") {
			this.mirrorActors = sequence.mirrorActors;
		}
		if (config.wrap === true || sequence.wrap === true) this.wrap = true;
	}

	// ─── Document ────────────────────────────────────────────────────────────

	/** Statements up to the end of the source, or up to the word that ends
	 * or divides the block `within`. Returns that word, left unread. */
	private parseDocument(
		out: SequenceStatement[],
		within: Block | null,
	): string | null {
		while (true) {
			this.skipBlankAndComments();
			if (this.at >= this.src.length) return null;
			const start = this.at;
			const before = this.errors.length;
			const word = this.peekKeyword();
			// `end-user->>API: hi`: Mermaid reads the keyword first, so the
			// id cannot be written this way. Say so, not "end without …".
			const after = word ? this.src[start + word.length] : undefined;
			if (word && after !== undefined && !/[\s;#%]/.test(after)) {
				this.fail(
					`"${this.src.slice(start, start + word.length)}" is a keyword and cannot start a participant id: "${this.statementText(start)}".`,
					start,
				);
			} else if (word === "end" || (word && BRANCH_WORDS.has(word))) {
				if (word === "end" && within) return word;
				if (within && BRANCH_OF[within] === word) return word;
				this.keyword(KEYWORD);
				this.fail(
					word === "end"
						? "end without an open block."
						: `${word} outside ${blockOf(word)}.`,
					start,
				);
			} else {
				this.parseStatement(out, word);
			}
			// A statement that could not be read takes the rest of its line
			// with it, and the scan always moves forward.
			if (this.errors.length > before || this.at === start) this.skipLine();
		}
	}

	private parseStatement(out: SequenceStatement[], word: string | null): void {
		const start = this.at;
		switch (word) {
			case "participant":
			case "actor":
				this.keyword(KEYWORD);
				if (this.parseParticipant(word, false, start) !== undefined) {
					this.endStatement();
				}
				return;
			case "create": {
				this.keyword(KEYWORD);
				this.skipSpaces();
				const kind = this.peekKeyword();
				if (kind !== "participant" && kind !== "actor") {
					this.fail("Expected participant or actor after create.", this.at);
					return;
				}
				this.keyword(KEYWORD);
				const actor = this.parseParticipant(kind, true, start);
				if (actor === undefined) return;
				this.endStatement();
				out.push({ kind: "create", actor });
				this.pendingCreate = { actor, at: start };
				return;
			}
			case "destroy": {
				this.keyword(KEYWORD);
				const actor = this.scanName("destroy");
				if (actor === undefined) return;
				this.endStatement();
				out.push({ kind: "destroy", actor });
				this.pendingDestroy = { actor, at: start };
				return;
			}
			case "box":
				this.keyword(KEYWORD);
				this.parseBox(start);
				return;
			case "loop":
			case "opt":
			case "break":
			case "rect":
			case "alt":
			case "par":
			case "par_over":
			case "critical":
				this.keyword(KEYWORD);
				this.parseBlock(word, start, out);
				return;
			case "note":
				this.keyword(KEYWORD);
				this.parseNote(out);
				return;
			case "activate":
			case "deactivate":
				this.keyword(KEYWORD);
				this.parseActivation(word === "activate", start, out);
				return;
			case "autonumber":
				this.keyword(KEYWORD);
				this.parseAutonumber(start, out);
				return;
			case "sequencediagram":
				this.fail("sequenceDiagram is the header: it appears once.", start);
				return;
			case "over":
			case "off":
				this.fail(`Unexpected ${word}.`, start);
				return;
			default:
		}

		if (this.keyword(/(title):?[ \t]+(?=[^#\n;])/iy)) {
			this.title = plainLabel(this.text("label", false).text) || undefined;
			return;
		}
		if (this.keyword(/(accTitle)[ \t]*:[ \t]*/iy)) {
			this.accTitle = this.labelToEndOfLine() || undefined;
			return;
		}
		if (this.keyword(/(accDescr)[ \t]*:[ \t]*/iy)) {
			this.accDescr = this.labelToEndOfLine() || undefined;
			return;
		}
		if (this.keyword(/(accDescr)[ \t]*\{/iy)) {
			const close = this.src.indexOf("}", this.at);
			if (close === -1) {
				this.fail("accDescr { has no closing }.", start);
				return;
			}
			// Each line is text; the indentation around it is not.
			for (let from = this.at; from < close;) {
				const nl = this.src.indexOf("\n", from);
				const to = nl === -1 || nl > close ? close : nl;
				this.markTrimmed(from, "label", to);
				from = to + 1;
			}
			this.accDescr =
				this.src
					.slice(this.at, close)
					.split("\n")
					.map((line) => line.trim())
					.filter(Boolean)
					.join("\n") || undefined;
			this.at = close + 1;
			return;
		}
		const menu = this.keyword(
			/(links|link|properties|details)(?=[ \t]+[^/\\+()<>:\n,;\s-])/iy,
		);
		if (menu?.[1]) {
			this.parseMenu(menu[1].toLowerCase(), start);
			return;
		}
		this.parseMessage(out);
	}

	// ─── Participants ────────────────────────────────────────────────────────

	/** After `participant` or `actor`: an id, an optional `@{ … }`, and an
	 * optional `as` label. Returns the id. */
	private parseParticipant(
		keyword: "participant" | "actor",
		created: boolean,
		start: number,
		box?: ParticipantBox,
	): string | undefined {
		this.skipSpaces();
		const nameAt = this.at;
		let id: string;
		let config: { type?: ParticipantKind; alias?: string } | undefined;
		let label: string | undefined;

		const withConfig = this.match(/([^<>:\n,;@\s]+)[ \t]*@\{/y);
		const withAlias = withConfig
			? null
			: this.match(/([^<>:\n,;@\s]+)(?=[ \t]+as(?:[ \t]|\n|$))/iy);
		if (withConfig?.[1]) {
			id = withConfig[1];
			this.mark(nameAt, nameAt + id.length, "type");
			config = this.parseConfig(this.at - 2);
			if (!config) return undefined;
		} else if (withAlias?.[1]) {
			id = withAlias[1];
			this.mark(nameAt, this.at, "type");
		} else {
			const name = this.scanName(keyword);
			if (name === undefined) return undefined;
			id = name;
		}

		if (this.keyword(/[ \t]+(as)(?=[ \t]|\n|$)/iy)) {
			const alias = this.text().text;
			if (!alias) {
				this.fail("Expected a label after as.", this.at);
				return undefined;
			}
			label = alias;
		}

		this.declare(
			id,
			{
				kind: config?.type ?? keyword,
				label: label ?? config?.alias,
				created,
			},
			start,
			box,
		);
		return id;
	}

	/** The rest of a statement as one id: after `participant`, `actor`,
	 * `destroy`, `activate`, and `deactivate` an id may hold spaces. */
	private scanName(after: string): string | undefined {
		this.skipSpaces();
		const start = this.at;
		const name = (this.match(TEXT)?.[0] ?? "").trim();
		if (!name) {
			this.fail(`Expected a participant after ${after}.`, start);
			return undefined;
		}
		const bad = /[<>:,@]/.exec(name);
		if (bad) {
			this.fail(
				`A participant id cannot contain "${bad[0]}": "${name}". Give it a label with as.`,
				start,
			);
			return undefined;
		}
		this.markTrimmed(start, "type");
		return name;
	}

	/** The body of `@{ … }`, from just past the `{`: `"type"` and `"alias"`,
	 * quoted or bare, as JSON or as one `key: value` per line. */
	private parseConfig(
		start: number,
	): { type?: ParticipantKind; alias?: string } | undefined {
		const close = this.src.indexOf("}", this.at);
		if (close === -1) {
			this.fail("@{ has no closing }.", start);
			return undefined;
		}
		const bodyAt = this.at;
		const body = this.src.slice(bodyAt, close);
		this.at = close + 1;

		const config: { type?: ParticipantKind; alias?: string } = {};
		const entries = splitEntries(body);
		if (!entries) {
			this.fail(`@{ … } has an unclosed quote: "${body.trim()}".`, start);
			return undefined;
		}
		const QUOTED = `"[^"]*"|'[^']*'`;
		const entry = new RegExp(
			`^(\\s*)(${QUOTED}|[\\w-]+)(\\s*:\\s*)(${QUOTED}|[^"'\\s][^"']*?)\\s*$`,
		);
		for (const { text, offset } of entries) {
			const m = entry.exec(text);
			if (!m) {
				this.fail(
					`@{ … } entry "${text.trim()}" is not a "key": "value" pair.`,
					start,
				);
				return undefined;
			}
			const [, lead = "", rawKey = "", colon = "", rawValue = ""] = m;
			const keyAt = bodyAt + offset + lead.length;
			const valueAt = keyAt + rawKey.length + colon.length;
			const quoted = (raw: string) => /^["']/.test(raw);
			this.mark(
				keyAt,
				keyAt + rawKey.length,
				quoted(rawKey) ? "string" : "property",
			);
			this.mark(
				valueAt,
				valueAt + rawValue.length,
				quoted(rawValue) ? "string" : "data",
			);
			const key = quoted(rawKey) ? rawKey.slice(1, -1) : rawKey;
			const value = quoted(rawValue) ? rawValue.slice(1, -1) : rawValue;
			if (key === "type") {
				if (!PARTICIPANT_KINDS.includes(value as ParticipantKind)) {
					this.fail(
						`Unknown participant type "${value}". Use one of: ${PARTICIPANT_KINDS.join(", ")}.`,
						start,
					);
					return undefined;
				}
				config.type = value as ParticipantKind;
			} else if (key === "alias") {
				config.alias = decode(value);
			}
		}
		return config;
	}

	/** Add a participant, or apply a later declaration to one already
	 * there. As in Mermaid, a later declaration that gives no label leaves
	 * the participant as it was. */
	private declare(
		id: string,
		given: { kind: ParticipantKind; label?: string; created: boolean },
		at: number,
		box?: ParticipantBox,
	): void {
		const existing = this.byId.get(id);
		if (existing) {
			if (given.created) {
				this.fail(
					`${id} already exists: a created participant needs an id of its own.`,
					at,
				);
				return;
			}
			if (box) {
				const current = this.boxOf.get(id);
				if (current && current !== box) {
					this.fail(
						`${id} is already in another box: a participant belongs to one box.`,
						at,
					);
					return;
				}
				if (!current) {
					this.boxOf.set(id, box);
					box.actors.push(id);
				}
			}
			if (given.label === undefined) return;
			existing.kind = given.kind;
			existing.label = given.label;
			return;
		}
		const participant: Participant = { id, kind: given.kind };
		if (given.label !== undefined) participant.label = given.label;
		this.participants.push(participant);
		this.byId.set(id, participant);
		if (box) {
			this.boxOf.set(id, box);
			box.actors.push(id);
		}
	}

	/** A participant named by a message or a note, declared if new. */
	private ensure(id: string): Participant {
		const existing = this.byId.get(id);
		if (existing) return existing;
		const participant: Participant = { id, kind: "participant" };
		this.participants.push(participant);
		this.byId.set(id, participant);
		return participant;
	}

	// ─── Boxes ───────────────────────────────────────────────────────────────

	/** `box [colour] [label]`, participant declarations, `end`. */
	private parseBox(start: number): void {
		this.skipSpaces();
		const headerAt = this.at;
		const header = (this.match(TEXT)?.[0] ?? "").trim();
		this.skipComment();
		const box: ParticipantBox = { actors: [] };
		const m =
			/^((?:rgba?|hsla?)\s*\([^)]*\)|\w+)?(\s*)(.*)$/.exec(header) ?? [];
		const first = m[1] ?? "";
		if (first && isCssColor(first)) {
			box.color = first;
			this.mark(headerAt, headerAt + first.length, "data");
			const labelAt = headerAt + first.length + (m[2] ?? "").length;
			this.mark(labelAt, headerAt + header.length, "label");
			if (m[3]) box.label = plainLabel(decode(m[3]));
		} else if (header) {
			this.mark(headerAt, headerAt + header.length, "label");
			box.label = plainLabel(decode(header));
		}
		this.boxes.push(box);

		while (true) {
			this.skipBlankAndComments();
			if (this.at >= this.src.length) {
				this.fail("box has no end.", start);
				return;
			}
			const lineStart = this.at;
			const before = this.errors.length;
			const word = this.peekKeyword();
			if (word === "end") {
				this.keyword(KEYWORD);
				return;
			}
			if (word === "participant" || word === "actor") {
				this.keyword(KEYWORD);
				if (this.parseParticipant(word, false, lineStart, box) !== undefined) {
					this.endStatement();
				}
			} else {
				this.fail(
					`A box holds participant and actor declarations only, found ${this.describeHere()}.`,
					lineStart,
				);
			}
			if (this.errors.length > before || this.at === lineStart) {
				this.skipLine();
			}
		}
	}

	// ─── Blocks ──────────────────────────────────────────────────────────────

	/** A block statement, from just past its keyword to its `end`. */
	private parseBlock(
		word: string,
		start: number,
		out: SequenceStatement[],
	): void {
		const kind: Block = word === "par_over" ? "par" : (word as Block);
		const sections: Section[] = [];
		const label = () =>
			plainLabel(this.text(kind === "rect" ? "data" : "label").text);
		let next = label();
		while (true) {
			const statements: SequenceStatement[] = [];
			sections.push({ label: next, statements });
			const stop = this.parseDocument(statements, kind);
			if (stop === null) {
				this.fail(`${word} has no end.`, start);
				break;
			}
			this.keyword(KEYWORD);
			if (stop === "end") break;
			next = label();
		}

		const [first = { label: "", statements: [] }, ...rest] = sections;
		switch (kind) {
			case "loop":
			case "opt":
			case "break":
				out.push({ kind, ...first });
				return;
			case "rect":
				out.push({ kind, color: first.label, statements: first.statements });
				return;
			case "alt":
				out.push({ kind, branches: sections });
				return;
			case "par":
				out.push({ kind, overlap: word === "par_over", branches: sections });
				return;
			case "critical":
				out.push({ kind, ...first, options: rest });
				return;
		}
	}

	// ─── Notes ───────────────────────────────────────────────────────────────

	private parseNote(out: SequenceStatement[]): void {
		this.skipSpaces();
		const where = this.keyword(/(left of|right of|over)(?![A-Za-z0-9_])/iy);
		if (!where?.[1]) {
			this.fail(
				`Expected left of, right of, or over after note, found ${this.describeHere()}.`,
				this.at,
			);
			return;
		}
		const word = where[1].toLowerCase();
		const position = word.startsWith("left")
			? "left of"
			: word.startsWith("right")
				? "right of"
				: "over";

		const actors: string[] = [];
		const first = this.scanActor();
		if (first === undefined) return;
		actors.push(first);
		this.skipSpaces();
		const comma = this.at;
		if (this.match(/,/y)) {
			if (position !== "over") {
				this.fail(`note ${position} takes one participant.`, comma);
				return;
			}
			const second = this.scanActor();
			if (second === undefined) return;
			actors.push(second);
			this.skipSpaces();
			if (this.src[this.at] === ",") {
				this.fail("note over takes one or two participants.", this.at);
				return;
			}
		}
		if (!this.match(/:/y)) {
			this.fail(
				`A note needs ": text" after its participant, found ${this.describeHere()}.`,
				this.at,
			);
			return;
		}
		const { text, wrap } = this.text();
		for (const actor of actors) this.ensure(actor);
		out.push({
			kind: "note",
			position,
			actors,
			text,
			...(wrap === undefined ? {} : { wrap }),
		});
	}

	// ─── Activations ─────────────────────────────────────────────────────────

	private parseActivation(
		active: boolean,
		start: number,
		out: SequenceStatement[],
	): void {
		const actor = this.scanName(active ? "activate" : "deactivate");
		if (actor === undefined) return;
		this.endStatement();
		this.ensure(actor);
		this.activate(actor, active, start, out);
	}

	/** Record an activation or the end of one. Ending one that never began
	 * is an error, as it is in Mermaid. */
	private activate(
		actor: string,
		active: boolean,
		at: number,
		out: SequenceStatement[],
	): void {
		const open = this.active.get(actor) ?? 0;
		if (!active && open < 1) {
			this.fail(`${actor} is not active: nothing to deactivate.`, at);
			return;
		}
		this.active.set(actor, open + (active ? 1 : -1));
		out.push({ kind: "activation", actor, active });
	}

	// ─── Autonumber ──────────────────────────────────────────────────────────

	private parseAutonumber(start: number, out: SequenceStatement[]): void {
		const statement: AutonumberStatement = {
			kind: "autonumber",
			visible: true,
		};
		this.skipSpaces();
		const number = /(\d+(?:\.\d{1,2})?|\.\d{1,2})(?=[ \t]|\n|;|$)/y;
		if (this.keyword(/off(?![A-Za-z0-9_])/iy)) {
			statement.visible = false;
		} else {
			const firstAt = this.at;
			const first = this.match(number);
			if (first?.[1]) {
				this.mark(firstAt, this.at, "data");
				statement.start = Number(first[1]);
				statement.step = 1;
				this.skipSpaces();
				const secondAt = this.at;
				const second = this.match(number);
				if (second?.[1]) {
					this.mark(secondAt, this.at, "data");
					statement.step = Number(second[1]);
				}
			}
		}
		this.skipSpaces();
		this.skipComment();
		if (!this.atStatementEnd()) {
			this.fail(
				`autonumber takes off, or a start and a step with at most two decimals, found ${this.describeHere()}.`,
				start,
			);
			return;
		}
		out.push(statement);
	}

	// ─── Actor menus ─────────────────────────────────────────────────────────

	/** `link`, `links`, `properties`, and `details`: kept on the participant. */
	private parseMenu(word: string, start: number): void {
		const actor = this.scanActor();
		if (actor === undefined) return;
		this.skipSpaces();
		if (!this.match(/:/y)) {
			this.fail(
				`${word} needs ": …" after its participant, found ${this.describeHere()}.`,
				this.at,
			);
			return;
		}
		const raw = this.text("label", false).raw;
		const participant = this.ensure(actor);
		if (word === "details") {
			if (raw) participant.details = decode(raw);
			return;
		}
		if (word === "link") {
			const sep = raw.indexOf("@");
			const label = sep === -1 ? "" : decode(raw.slice(0, sep).trim());
			const url = sep === -1 ? "" : decode(raw.slice(sep + 1).trim());
			if (!label || !url) {
				this.fail("link needs a label and a URL: link A: Label @ URL.", start);
				return;
			}
			participant.links = { ...participant.links, [label]: url };
			return;
		}
		let data: unknown;
		try {
			data = JSON.parse(raw);
		} catch {
			data = undefined;
		}
		if (!isRecord(data)) {
			this.fail(
				`${word} needs a JSON object after the colon: ${word} A: {"key": "value"}.`,
				start,
			);
			return;
		}
		if (word === "properties") {
			participant.properties = { ...participant.properties, ...decoded(data) };
			return;
		}
		const links: Record<string, string> = {};
		for (const [label, url] of Object.entries(decoded(data))) {
			if (typeof url !== "string") {
				this.fail(`links: the URL of "${label}" is not a string.`, start);
				return;
			}
			links[label] = url;
		}
		participant.links = { ...participant.links, ...links };
	}

	// ─── Messages ────────────────────────────────────────────────────────────

	/** `A->>B: text`, with `+`/`-` activation or `()` central connections. */
	private parseMessage(out: SequenceStatement[]): void {
		const start = this.at;
		if (this.numberHere()) return;
		const from = (this.match(ACTOR)?.[0] ?? "").trim();
		const fromEnd = this.at;
		this.skipSpaces();
		const operatorAt = this.at;
		const centralFrom = from !== "" && this.match(/\(\)/y) !== null;
		this.skipSpaces();
		const arrow = from === "" ? undefined : this.scanArrow();
		if (!arrow) {
			this.fail(
				`Not a sequence statement: "${this.statementText(start)}". A message is written A->>B: text.`,
				start,
			);
			return;
		}
		this.markTrimmed(start, "type", fromEnd);
		this.skipSpaces();
		const suffixAt = this.at;
		const suffix = this.match(/\+|-|\(\)/y)?.[0];
		this.markTrimmed(operatorAt, "operator");
		if (centralFrom && (suffix === "+" || suffix === "-")) {
			this.fail(
				`${suffix} cannot follow the arrow of a message that leaves a () connection.`,
				suffixAt,
			);
			return;
		}
		const to = this.scanActor();
		if (to === undefined) return;
		this.skipSpaces();
		if (!this.match(/:/y)) {
			this.fail(
				`A message needs ": text" after ${to}, found ${this.describeHere()}.`,
				this.at,
			);
			return;
		}
		const { text, wrap } = this.text();

		if (this.pendingCreate) {
			if (to !== this.pendingCreate.actor) {
				this.fail(
					`create ${this.pendingCreate.actor} must be followed by a message to ${this.pendingCreate.actor}.`,
					this.pendingCreate.at,
				);
			}
			this.pendingCreate = undefined;
		} else if (this.pendingDestroy) {
			if (
				to !== this.pendingDestroy.actor &&
				from !== this.pendingDestroy.actor
			) {
				this.fail(
					`destroy ${this.pendingDestroy.actor} must be followed by a message to or from ${this.pendingDestroy.actor}.`,
					this.pendingDestroy.at,
				);
			}
			this.pendingDestroy = undefined;
		}

		this.ensure(from);
		this.ensure(to);
		const message: MessageStatement = {
			kind: "message",
			from,
			to,
			label: text,
			arrow,
		};
		const centralTo = suffix === "()";
		if (centralFrom || centralTo) {
			message.central =
				centralFrom && centralTo ? "both" : centralTo ? "to" : "from";
		}
		if (wrap !== undefined) message.wrap = wrap;
		out.push(message);
		// `+` activates the receiver; `-` ends an activation of the sender.
		if (suffix === "+") this.activate(to, true, suffixAt, out);
		if (suffix === "-") this.activate(from, false, suffixAt, out);
	}

	/** A participant id in a message or a note. Mermaid reads a keyword
	 * wherever a token starts, so an id cannot begin with one there. */
	private scanActor(): string | undefined {
		this.skipSpaces();
		const start = this.at;
		const keyword = this.peekKeyword();
		if (keyword) {
			this.fail(
				`"${this.src.slice(start, start + keyword.length)}" is a keyword and cannot start a participant id here.`,
				start,
			);
			return undefined;
		}
		if (this.numberHere()) return undefined;
		const name = (this.match(ACTOR)?.[0] ?? "").trim();
		if (!name) {
			this.fail(`Expected a participant, found ${this.describeHere()}.`, start);
			return undefined;
		}
		this.markTrimmed(start, "type");
		return name;
	}

	/** Mermaid reads digits followed by a space as a number, not as an id:
	 * `1->>2: hi` is a message and `1 ->> 2: hi` is not. Reports it. */
	private numberHere(): boolean {
		NUMBER_THEN_SPACE.lastIndex = this.at;
		const m = NUMBER_THEN_SPACE.exec(this.src);
		if (!m || m.index !== this.at) return false;
		this.fail(
			`A participant id that is a number cannot be followed by a space: "${m[0]} ". Write it against what follows, as in 1->>2: text.`,
			this.at,
		);
		return true;
	}

	private scanArrow(): ArrowType | undefined {
		for (const arrow of ARROWS_LONGEST_FIRST) {
			if (
				this.src.startsWith(arrow, this.at) ||
				(arrow.endsWith("x") &&
					this.src.startsWith(arrow.toUpperCase(), this.at))
			) {
				this.at += arrow.length;
				return arrow;
			}
		}
		return undefined;
	}

	// ─── Scanning ────────────────────────────────────────────────────────────

	/** The keyword at the position, lower-cased, without moving past it.
	 * `this.keyword(KEYWORD)` then reads and marks it. */
	private peekKeyword(): string | null {
		KEYWORD.lastIndex = this.at;
		const m = KEYWORD.exec(this.src);
		return m?.[1] && m.index === this.at ? m[1].toLowerCase() : null;
	}

	/** A `#` here starts a comment that runs to the end of the line, as
	 * does a `%%` after a statement. */
	private skipComment(): void {
		if (this.src[this.at] !== "#" && !this.src.startsWith("%%", this.at)) {
			return;
		}
		const from = this.at;
		this.skipLine();
		this.markTrimmed(from, "comment");
	}

	private skipBlankAndComments(): void {
		while (true) {
			const before = this.at;
			this.skipBlank();
			this.skipComment();
			if (this.at === before) return;
		}
	}

	/** Free text up to the end of the statement, marked as `kind`. With
	 * `settings`, a `wrap:` or `nowrap:` in front is a setting, not text.
	 * `raw` is the text as written; `text` is it decoded, line by line. */
	private text(
		kind: HighlightKind = "label",
		settings = true,
	): { text: string; raw: string; wrap?: boolean } {
		this.skipSpaces();
		let from = this.at;
		let raw = (this.match(TEXT)?.[0] ?? "").trim();
		const end = this.at;
		this.skipComment();
		const prefix = settings ? /^:?(no)?wrap:/.exec(raw) : null;
		if (prefix) {
			this.mark(from, from + prefix[0].length, "keyword");
			from += prefix[0].length;
			raw = raw.slice(prefix[0].length).trim();
		}
		this.markTrimmed(from, kind, end);
		const text = decode(raw)
			.split("\n")
			.map((line) => line.trim())
			.join("\n");
		return prefix ? { text, raw, wrap: !prefix[1] } : { text, raw };
	}

	/** The rest of the line as label text, whatever it holds: for
	 * `accTitle` and `accDescr`. */
	private labelToEndOfLine(): string {
		const from = this.at;
		const text = this.restOfLine().trim();
		this.markTrimmed(from, "label");
		return text;
	}

	/** After a statement that does not take the rest of its line. */
	private endStatement(): void {
		this.skipSpaces();
		this.skipComment();
		if (this.atStatementEnd()) return;
		this.fail(`Unexpected ${this.describeHere()}.`, this.at);
	}

	private statementText(start: number): string {
		const text = this.src.slice(start, this.lineEnd()).trim();
		return text.length > 40 ? `${text.slice(0, 40)}…` : text;
	}
}

/** Sequence text as it displays: entity codes decoded, and a line break
 * for each `<br>`. Unlike a flowchart label it does not break at a
 * backslash-n, which Mermaid draws here as the two characters it is. */
function decode(raw: string): string {
	const KEEP = "\uE000";
	return decodeText(raw.replace(/\\n/g, `\\${KEEP}n`)).replaceAll(KEEP, "");
}

/** The block a branch word belongs to, for error messages. */
function blockOf(word: string): string {
	return word === "else" ? "alt" : word === "and" ? "par" : "critical";
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A JSON object with entity codes in its strings decoded. */
function decoded(data: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(data)) {
		out[decode(key)] = typeof value === "string" ? decode(value) : value;
	}
	return out;
}

/** The entries of an `@{ … }` body, each with where it starts in the body:
 * split at commas and line ends outside quotes. Undefined when a quote is
 * left open. */
function splitEntries(
	body: string,
): { text: string; offset: number }[] | undefined {
	const entries: { text: string; offset: number }[] = [];
	let current = "";
	let offset = 0;
	let quote: string | undefined;
	for (let i = 0; i < body.length; i++) {
		const c = body[i] as string;
		if (quote) {
			if (c === quote) quote = undefined;
			else if (c === "\n") return undefined;
			current += c;
		} else if (c === "," || c === "\n") {
			entries.push({ text: current, offset });
			current = "";
			offset = i + 1;
		} else {
			if (c === '"' || c === "'") quote = c;
			current += c;
		}
	}
	if (quote) return undefined;
	entries.push({ text: current, offset });
	return entries.filter((entry) => entry.text.trim() !== "");
}

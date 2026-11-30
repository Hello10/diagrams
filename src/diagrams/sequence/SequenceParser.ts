import { DiagramParser } from "../../DiagramParser.ts";
import type { ParseResult } from "../../types.ts";
import { decodeLabel, isColorValue, oneLine } from "./sequenceText.ts";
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
 * Parses Mermaid sequence diagram source (the 12.x grammar) straight from
 * the text.
 *
 * The shared tokenizer cannot carry this grammar: participant ids hold
 * spaces and dashes, message text runs to the end of the line whatever it
 * holds, and the arrows are their own alphabet. So the parser scans the
 * source itself, statement by statement, the way Mermaid's lexer does, and
 * anything it does not recognise is an error rather than a guess.
 */

/** `#` and `;` inside an entity code (`#9829;`), swapped for these while
 * scanning so that neither reads as a comment or a statement end. */
const ENTITY_HASH = "";
const ENTITY_SEMI = "";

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

type Declared = {
	participant: Participant;
	box?: ParticipantBox;
};

export class SequenceParser extends DiagramParser<SequenceDiagramAST> {
	private readonly src: string;
	private at = 0;
	private participants: Participant[] = [];
	private declared = new Map<string, Declared>();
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
	/** Set by a syntax error: the rest of its line is unreadable. */
	private lost = false;

	/** The parser reads the source text itself, not a token stream. */
	constructor(source: string) {
		super([]);
		this.src = this.prepare(source);
	}

	parse(): ParseResult<SequenceDiagramAST> {
		this.readFrontMatter();
		this.parseHeader();
		const statements: SequenceStatement[] = [];
		this.parseDocument(statements, null);
		if (this.pendingCreate) {
			this.report(
				`create ${this.pendingCreate.actor} is not followed by a message to ${this.pendingCreate.actor}.`,
				this.pendingCreate.at,
			);
		}
		if (this.pendingDestroy) {
			this.report(
				`destroy ${this.pendingDestroy.actor} is not followed by a message to or from ${this.pendingDestroy.actor}.`,
				this.pendingDestroy.at,
			);
		}

		const ast: SequenceDiagramAST = {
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
		return this.result(ast);
	}

	// ─── Source preparation ──────────────────────────────────────────────────

	/** Read the directives, then blank them and the comment lines, keeping
	 * every character's position. Entity codes are masked so that their `#`
	 * and `;` do not read as a comment or a statement end. */
	private prepare(source: string): string {
		const blank = (text: string) => text.replace(/[^\n]/g, " ");
		return source
			.replace(/\r/g, " ")
			.replace(/%%\{([\s\S]*?)\}%%/g, (whole, body: string) => {
				this.readDirective(body);
				return blank(whole);
			})
			.replace(/^[ \t]*%%.*$/gm, blank)
			.replace(/#(\w+);/g, `${ENTITY_HASH}$1${ENTITY_SEMI}`);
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

	/** A `---` block before the header: its `title` names the diagram. The
	 * public `parse()` strips it first; this is for direct use. */
	private readFrontMatter(): void {
		const m = /^\s*---[ \t]*\n([\s\S]*?)\n[ \t]*---[ \t]*(?=\n|$)/.exec(
			this.src,
		);
		if (!m) return;
		const title = /^[ \t]*title[ \t]*:[ \t]*(.*)$/m.exec(m[1] ?? "");
		const text = title?.[1]?.trim();
		if (text) {
			this.title = /^(".*"|'.*')$/.test(text) ? text.slice(1, -1) : text;
		}
		this.at = m[0].length;
	}

	private parseHeader(): void {
		this.skipBlank();
		if (this.match(/sequenceDiagram(?![A-Za-z0-9_])/y)) return;
		this.report("A sequence diagram starts with sequenceDiagram.", this.at);
	}

	// ─── Document ────────────────────────────────────────────────────────────

	/** Statements up to the end of the source, or up to the word that ends
	 * or divides the block `within`. Returns that word, left unread. */
	private parseDocument(
		out: SequenceStatement[],
		within: Block | null,
	): string | null {
		while (true) {
			this.skipBlank();
			if (this.at >= this.src.length) return null;
			const start = this.at;
			const word = this.peekKeyword();
			// `end-user->>API: hi`: Mermaid reads the keyword first, so the
			// id cannot be written this way. Say so, not "end without …".
			const after = word ? this.src[start + word.length] : undefined;
			if (word && after !== undefined && !/[\s;#%]/.test(after)) {
				this.fail(
					`"${this.src.slice(start, start + word.length)}" is a keyword and cannot start a participant id: "${this.statementText(start)}".`,
					start,
				);
				this.recover(start);
				continue;
			}
			if (word === "end" || (word && BRANCH_WORDS.has(word))) {
				if (word === "end" && within) return word;
				if (within && BRANCH_OF[within] === word) return word;
				this.at += word.length;
				this.fail(
					word === "end"
						? "end without an open block."
						: `${word} outside ${blockOf(word)}.`,
					start,
				);
				this.recover(start);
				continue;
			}
			this.parseStatement(out, word);
			this.recover(start);
		}
	}

	/** After a statement that began at `start`: drop the rest of the line
	 * if the statement could not be read, and always move forward. */
	private recover(start: number): void {
		if (this.lost || this.at === start) this.skipLine();
		this.lost = false;
	}

	private parseStatement(out: SequenceStatement[], word: string | null): void {
		const start = this.at;
		switch (word) {
			case "participant":
			case "actor":
				this.at += word.length;
				this.parseParticipant(word, false, start);
				this.endStatement();
				return;
			case "create": {
				this.at += word.length;
				this.skipSpaces();
				const kind = this.peekKeyword();
				if (kind !== "participant" && kind !== "actor") {
					this.fail("Expected participant or actor after create.", this.at);
					return;
				}
				this.at += kind.length;
				const actor = this.parseParticipant(kind, true, start);
				if (actor === undefined) return;
				this.endStatement();
				out.push({ kind: "create", actor });
				this.pendingCreate = { actor, at: start };
				return;
			}
			case "destroy": {
				this.at += word.length;
				const actor = this.scanName("destroy");
				if (actor === undefined) return;
				this.endStatement();
				out.push({ kind: "destroy", actor });
				this.pendingDestroy = { actor, at: start };
				return;
			}
			case "box":
				this.at += word.length;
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
				this.at += word.length;
				this.parseBlock(word, start, out);
				return;
			case "note":
				this.at += word.length;
				this.parseNote(out);
				return;
			case "activate":
			case "deactivate":
				this.at += word.length;
				this.parseActivation(word === "activate", start, out);
				return;
			case "autonumber":
				this.at += word.length;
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

		if (this.match(/title:?[ \t]+(?=[^#\n;])/iy)) {
			this.title = oneLine(this.restOfText().text) || undefined;
			return;
		}
		if (this.match(/accTitle[ \t]*:[ \t]*/iy)) {
			this.accTitle = this.restOfLine() || undefined;
			return;
		}
		if (this.match(/accDescr[ \t]*:[ \t]*/iy)) {
			this.accDescr = this.restOfLine() || undefined;
			return;
		}
		if (this.match(/accDescr[ \t]*\{/iy)) {
			const close = this.src.indexOf("}", this.at);
			if (close === -1) {
				this.fail("accDescr { has no closing }.", start);
				return;
			}
			this.accDescr =
				unmask(this.src.slice(this.at, close))
					.split("\n")
					.map((line) => line.trim())
					.filter(Boolean)
					.join("\n") || undefined;
			this.at = close + 1;
			return;
		}
		const menu = this.match(
			/(links|link|properties|details)(?=[ \t]+[^/\\+()<>:\n,;\s-])/iy,
		);
		if (menu?.[1]) {
			this.parseMenu(menu[1].toLowerCase(), start);
			return;
		}
		this.parseMessage(out);
	}

	// ─── Participants ────────────────────────────────────────────────────────

	/** `participant` or `actor`, then an id, an optional `@{ … }`, and an
	 * optional `as` label. Returns the id. */
	private parseParticipant(
		keyword: "participant" | "actor",
		created: boolean,
		start: number,
		box?: ParticipantBox,
	): string | undefined {
		this.skipSpaces();
		let actor: string;
		let config: { type?: ParticipantKind; alias?: string } | undefined;
		let alias: string | undefined;

		const withConfig = this.match(/([^<>:\n,;@\s]+)[ \t]*@\{/y);
		const withAlias = withConfig
			? null
			: this.match(/([^<>:\n,;@\s]+)(?=[ \t]+as(?:[ \t]|\n|$))/iy);
		if (withConfig?.[1]) {
			actor = withConfig[1];
			config = this.parseConfig(this.at - 2);
			if (!config) return undefined;
		} else if (withAlias?.[1]) {
			actor = withAlias[1];
		} else {
			const name = this.scanName(keyword);
			if (name === undefined) return undefined;
			actor = name;
		}

		if (this.match(/[ \t]+as(?=[ \t]|\n|$)/iy)) {
			const label = this.restOfText().text;
			if (!label) {
				this.fail("Expected a label after as.", this.at);
				return undefined;
			}
			alias = label;
		}

		this.addParticipant(
			actor,
			{
				kind: config?.type ?? keyword,
				alias: alias ?? config?.alias,
				created,
			},
			start,
			box,
		);
		return actor;
	}

	/** The rest of a statement as one id: after `participant`, `actor`,
	 * `destroy`, `activate`, and `deactivate` an id may hold spaces. */
	private scanName(after: string): string | undefined {
		this.skipSpaces();
		const start = this.at;
		const m = this.match(/[^\n;#]*/y);
		const name = m ? m[0].trim() : "";
		if (!name) {
			this.fail(`Expected a participant after ${after}.`, start);
			return undefined;
		}
		const bad = /[<>:,@]/.exec(name);
		if (bad) {
			this.fail(
				`A participant id cannot contain "${bad[0]}": "${unmask(name)}". Give it a label with as.`,
				start,
			);
			return undefined;
		}
		return unmask(name);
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
		const body = unmask(this.src.slice(this.at, close));
		this.at = close + 1;

		const config: { type?: ParticipantKind; alias?: string } = {};
		const entries = splitEntries(body);
		if (!entries) {
			this.fail(`@{ … } has an unclosed quote: "${body.trim()}".`, start);
			return undefined;
		}
		for (const entry of entries) {
			const m =
				/^\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*:\s*(?:"([^"]*)"|'([^']*)'|([^"'\s][^"']*?))\s*$/.exec(
					entry,
				);
			if (!m) {
				this.fail(
					`@{ … } entry "${entry.trim()}" is not a "key": "value" pair.`,
					start,
				);
				return undefined;
			}
			const key = m[1] ?? m[2] ?? m[3] ?? "";
			const value = m[4] ?? m[5] ?? m[6] ?? "";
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
				config.alias = decodeLabel(value);
			}
		}
		return config;
	}

	/** Add a participant, or apply a later declaration to one already
	 * there. As in Mermaid, a later declaration that gives no label leaves
	 * the participant as it was. */
	private addParticipant(
		actor: string,
		given: { kind: ParticipantKind; alias?: string; created: boolean },
		at: number,
		box?: ParticipantBox,
	): void {
		const existing = this.declared.get(actor);
		if (existing) {
			if (given.created) {
				this.report(
					`${actor} already exists: a created participant needs an id of its own.`,
					at,
				);
				return;
			}
			if (box) {
				if (existing.box && existing.box !== box) {
					this.report(
						`${actor} is already in another box: a participant belongs to one box.`,
						at,
					);
					return;
				}
				if (!existing.box) {
					existing.box = box;
					box.participants.push(actor);
				}
			}
			if (given.alias === undefined) return;
			const p = existing.participant;
			p.kind = given.kind;
			p.alias = given.alias;
			return;
		}
		const participant: Participant = { actor, kind: given.kind };
		if (given.alias !== undefined) participant.alias = given.alias;
		this.participants.push(participant);
		this.declared.set(actor, { participant, box });
		if (box) box.participants.push(actor);
	}

	/** A participant named by a message or a note, declared if new. */
	private ensure(actor: string): Participant {
		const existing = this.declared.get(actor);
		if (existing) return existing.participant;
		const participant: Participant = { actor, kind: "participant" };
		this.participants.push(participant);
		this.declared.set(actor, { participant });
		return participant;
	}

	// ─── Boxes ───────────────────────────────────────────────────────────────

	/** `box [colour] [label]`, participant declarations, `end`. */
	private parseBox(start: number): void {
		const header = oneLine(this.restOfText().text);
		const box: ParticipantBox = { participants: [] };
		const m = /^((?:rgba?|hsla?)\s*\([^)]*\)|\w+)?\s*(.*)$/.exec(header) ?? [];
		const first = m[1] ?? "";
		if (first && isColorValue(first)) {
			box.color = first;
			if (m[2]) box.label = m[2];
		} else if (header) {
			box.label = header;
		}
		this.boxes.push(box);

		while (true) {
			this.skipBlank();
			if (this.at >= this.src.length) {
				this.fail("box has no end.", start);
				return;
			}
			const lineStart = this.at;
			const word = this.peekKeyword();
			if (word === "end") {
				this.at += word.length;
				return;
			}
			if (word === "participant" || word === "actor") {
				this.at += word.length;
				this.parseParticipant(word, false, lineStart, box);
				this.endStatement();
			} else {
				this.fail(
					`A box holds participant and actor declarations only, found ${this.describeHere()}.`,
					lineStart,
				);
			}
			this.recover(lineStart);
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
		const sections: { label: string; statements: SequenceStatement[] }[] = [];
		let label = this.restOfText().text;
		while (true) {
			const statements: SequenceStatement[] = [];
			sections.push({ label, statements });
			const stop = this.parseDocument(statements, kind);
			if (stop === null) {
				this.fail(`${word} has no end.`, start);
				break;
			}
			this.at += stop.length;
			if (stop === "end") break;
			label = this.restOfText().text;
		}

		const first = sections[0] ?? { label: "", statements: [] };
		switch (kind) {
			case "loop":
			case "opt":
			case "break":
				out.push({
					kind,
					label: oneLine(first.label),
					statements: first.statements,
				});
				return;
			case "rect":
				out.push({
					kind,
					color: oneLine(first.label),
					statements: first.statements,
				});
				return;
			case "alt":
				out.push({
					kind,
					branches: sections.map((s) => ({
						condition: oneLine(s.label),
						statements: s.statements,
					})),
				});
				return;
			case "par":
				out.push({
					kind,
					overlap: word === "par_over",
					branches: sections.map((s) => ({
						label: oneLine(s.label),
						statements: s.statements,
					})),
				});
				return;
			case "critical":
				out.push({
					kind,
					label: oneLine(first.label),
					statements: first.statements,
					options: sections.slice(1).map((s) => ({
						label: oneLine(s.label),
						statements: s.statements,
					})),
				});
				return;
		}
	}

	// ─── Notes ───────────────────────────────────────────────────────────────

	private parseNote(out: SequenceStatement[]): void {
		this.skipSpaces();
		const where = this.match(/(left of|right of|over)(?![A-Za-z0-9_])/iy);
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
		const { text, wrap } = this.restOfText();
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
			this.report(`${actor} is not active: nothing to deactivate.`, at);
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
		if (this.match(/off(?![A-Za-z0-9_])/iy)) {
			statement.visible = false;
		} else {
			const first = this.match(number);
			if (first?.[1]) {
				statement.start = Number(first[1]);
				statement.step = 1;
				this.skipSpaces();
				const second = this.match(number);
				if (second?.[1]) statement.step = Number(second[1]);
			}
		}
		this.skipSpaces();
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
		const raw = this.restOfText().raw;
		const participant = this.ensure(actor);
		if (word === "details") {
			if (raw) participant.details = decodeLabel(raw);
			return;
		}
		if (word === "link") {
			const sep = raw.indexOf("@");
			const label = sep === -1 ? "" : decodeLabel(raw.slice(0, sep).trim());
			const url = sep === -1 ? "" : decodeLabel(raw.slice(sep + 1).trim());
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
		const from = unmask(this.match(ACTOR)?.[0].trim() ?? "");
		this.skipSpaces();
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
		this.skipSpaces();
		const suffixAt = this.at;
		const suffix = this.match(/\+|-|\(\)/y)?.[0];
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
		const { text, wrap } = this.restOfText();

		if (this.pendingCreate) {
			if (to !== this.pendingCreate.actor) {
				this.report(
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
				this.report(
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
		const m = this.match(ACTOR);
		const name = m ? m[0].trim() : "";
		if (!name) {
			this.fail(`Expected a participant, found ${this.describeHere()}.`, start);
			return undefined;
		}
		return unmask(name);
	}

	/** Mermaid reads digits followed by a space as a number, not as an id:
	 * `1->>2: hi` is a message and `1 ->> 2: hi` is not. Reports it. */
	private numberHere(): boolean {
		NUMBER_THEN_SPACE.lastIndex = this.at;
		const m = NUMBER_THEN_SPACE.exec(this.src);
		if (!m) return false;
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

	/** Match `re` (sticky) at the current position and move past it. */
	private match(re: RegExp): RegExpExecArray | null {
		re.lastIndex = this.at;
		const m = re.exec(this.src);
		if (m) this.at += m[0].length;
		return m;
	}

	/** The keyword at the current position, lower-cased, without moving. */
	private peekKeyword(): string | null {
		KEYWORD.lastIndex = this.at;
		const m = KEYWORD.exec(this.src);
		return m?.[1] ? m[1].toLowerCase() : null;
	}

	private skipSpaces(): void {
		while (this.src[this.at] === " " || this.src[this.at] === "\t") {
			this.at += 1;
		}
	}

	/** Skip whitespace, `;` separators, and comments: `#` or `%%` to the
	 * end of the line. */
	private skipBlank(): void {
		while (this.at < this.src.length) {
			const c = this.src[this.at];
			if (c === " " || c === "\t" || c === "\n" || c === ";") {
				this.at += 1;
			} else if (c === "#" || this.src.startsWith("%%", this.at)) {
				this.skipLine();
			} else {
				return;
			}
		}
	}

	private lineEnd(): number {
		const end = this.src.indexOf("\n", this.at);
		return end === -1 ? this.src.length : end;
	}

	private skipLine(): void {
		this.at = this.lineEnd();
	}

	/** The rest of the line, whatever it holds: for `accTitle` and
	 * `accDescr`. */
	private restOfLine(): string {
		const end = this.lineEnd();
		const text = unmask(this.src.slice(this.at, end)).trim();
		this.at = end;
		return text;
	}

	/** Free text up to the end of the statement: a `;`, a `#` comment, or
	 * the end of the line. A `wrap:` or `nowrap:` in front is a setting, not
	 * text. `raw` is the text as written; `text` is it decoded. */
	private restOfText(): { text: string; raw: string; wrap?: boolean } {
		const m = this.match(/[^#\n;]*/y);
		let raw = unmask(m ? m[0] : "").trim();
		if (this.src[this.at] === "#") this.skipLine();
		const prefix = /^:?(no)?wrap:/.exec(raw);
		if (prefix) raw = raw.slice(prefix[0].length).trim();
		const text = decodeLabel(raw)
			.split("\n")
			.map((line) => line.trim())
			.join("\n");
		return prefix ? { text, raw, wrap: !prefix[1] } : { text, raw };
	}

	private atStatementEnd(): boolean {
		const c = this.src[this.at];
		return (
			c === undefined ||
			c === "\n" ||
			c === ";" ||
			c === "#" ||
			this.src.startsWith("%%", this.at)
		);
	}

	/** After a statement that does not take the rest of its line. */
	private endStatement(): void {
		if (this.lost) return;
		this.skipSpaces();
		if (this.atStatementEnd()) return;
		this.fail(`Unexpected ${this.describeHere()}.`, this.at);
	}

	private statementText(start: number): string {
		const end = this.lineEnd();
		const text = unmask(this.src.slice(start, end)).trim();
		return text.length > 40 ? `${text.slice(0, 40)}…` : text;
	}

	private describeHere(): string {
		const word = /^\S{1,20}/.exec(
			unmask(this.src.slice(this.at, this.lineEnd())),
		);
		return word ? `"${word[0]}"` : "end of line";
	}

	/** A syntax error: what follows on the line cannot be read. */
	private fail(message: string, offset: number): void {
		this.report(message, offset);
		this.lost = true;
	}

	/** An error in a statement that was read to its end. */
	private report(message: string, offset: number): void {
		const before = this.src.slice(0, Math.max(0, offset));
		const line = before.split("\n").length;
		const col = offset - before.lastIndexOf("\n");
		this.errors.push({ message, line, col, severity: "error" });
	}
}

/** The block a branch word belongs to, for error messages. */
function blockOf(word: string): string {
	return word === "else" ? "alt" : word === "and" ? "par" : "critical";
}

/** Put the `#` and `;` of entity codes back. */
function unmask(text: string): string {
	return text.replaceAll(ENTITY_HASH, "#").replaceAll(ENTITY_SEMI, ";");
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A JSON object with entity codes in its strings decoded. */
function decoded(data: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(data)) {
		out[decodeLabel(key)] =
			typeof value === "string" ? decodeLabel(value) : value;
	}
	return out;
}

/** The entries of an `@{ … }` body: split at commas and line ends outside
 * quotes. Undefined when a quote is left open. */
function splitEntries(body: string): string[] | undefined {
	const entries: string[] = [];
	let current = "";
	let quote: string | undefined;
	for (const c of body) {
		if (quote) {
			if (c === quote) quote = undefined;
			else if (c === "\n") return undefined;
			current += c;
		} else if (c === '"' || c === "'") {
			quote = c;
			current += c;
		} else if (c === "," || c === "\n") {
			entries.push(current);
			current = "";
		} else {
			current += c;
		}
	}
	if (quote) return undefined;
	entries.push(current);
	return entries.filter((entry) => entry.trim() !== "");
}

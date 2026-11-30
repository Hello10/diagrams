import type { HighlightRange } from "../../highlight.ts";
import {
	isWord,
	mark,
	metaLine,
	restOfLine,
	statements,
} from "../../tokenHighlight.ts";
import type { Token } from "../../types.ts";
import { ARROW_TYPES } from "./sequenceTypes.ts";

/** Block keywords that take the rest of their line as a label. */
const LABELED_BLOCKS = [
	"loop",
	"alt",
	"else",
	"opt",
	"par",
	"par_over",
	"and",
	"critical",
	"option",
	"break",
	"box",
];

/** Statements that take the rest of their line as a participant id. */
const NAMING = ["activate", "deactivate", "destroy"];

/** Actor menu statements: a participant, a colon, then free text. */
const MENUS = ["link", "links", "properties", "details"];

/** A message arrow, with the `()` of a central connection on either side.
 * The shared tokenizer knows the plain arrows only, so the line is searched
 * for the rest. */
const ARROW = new RegExp(
	`(?:\\(\\)[ \\t]*)?(?:${[...ARROW_TYPES]
		.sort((a, b) => b.length - a.length)
		.map((arrow) => arrow.replace(/[\\|()/]/g, "\\$&"))
		.join("|")})(?:[ \\t]*\\(\\))?`,
	"i",
);

/** Mermaid reads sequence keywords in any case: `Note`, `End`, `Loop`. */
function word(token: Token | undefined, ...words: string[]): boolean {
	return (
		token?.type === "identifier" && words.includes(token.value.toLowerCase())
	);
}

export function sequenceHighlight(
	tokens: Token[],
	lines: string[],
): HighlightRange[] {
	const out: HighlightRange[] = [];
	for (const [index, statement] of statements(tokens).entries()) {
		const first = statement[0];
		if (!first) continue;
		const meta = metaLine(statement, lines);
		if (meta) {
			out.push(...meta);
			continue;
		}
		if (index === 0 && isWord(first, "sequenceDiagram")) {
			out.push(mark(first, "keyword"));
			continue;
		}
		// `participant A as Label`, with `create` in front or `@{ … }` after
		// the id.
		const created = word(first, "create") ? 1 : 0;
		const declares = statement[created];
		if (created) out.push(mark(first, "keyword"));
		if (word(declares, "participant", "actor") && declares) {
			out.push(mark(declares, "keyword"));
			const name = statement[created + 1];
			if (name?.type === "identifier") out.push(mark(name, "type"));
			const as = statement.slice(created + 2).find((t) => word(t, "as"));
			if (as) {
				out.push(mark(as, "keyword"));
				out.push(...restOfLine(lines, as.line, as.endCol, "label"));
			}
			continue;
		}
		if (created) continue;
		if (word(first, ...NAMING)) {
			out.push(mark(first, "keyword"));
			out.push(...restOfLine(lines, first.line, first.endCol, "type"));
			continue;
		}
		if (word(first, ...LABELED_BLOCKS)) {
			out.push(mark(first, "keyword"));
			out.push(...restOfLine(lines, first.line, first.endCol, "label"));
			continue;
		}
		if (word(first, "rect")) {
			out.push(mark(first, "keyword"));
			out.push(...restOfLine(lines, first.line, first.endCol, "data"));
			continue;
		}
		if (word(first, "end")) {
			out.push(mark(first, "keyword"));
			continue;
		}
		if (word(first, "autonumber")) {
			out.push(mark(first, "keyword"));
			for (const t of statement.slice(1)) {
				if (word(t, "off")) out.push(mark(t, "keyword"));
				else if (t.type === "identifier") out.push(mark(t, "data"));
			}
			continue;
		}
		// A note, an actor menu, or a message: names, then free text after
		// the colon.
		const note = word(first, "note");
		const menu =
			word(first, ...MENUS) &&
			statement[1]?.type === "identifier" &&
			!isWord(statement[1], ":");
		for (const t of statement) {
			if (isWord(t, ":")) {
				out.push(...restOfLine(lines, t.line, t.endCol, "label"));
				break;
			}
			if (t.type !== "identifier" || t.value === "-") continue;
			const keyword =
				t === first
					? note || menu
					: note && word(t, "over", "left", "right", "of");
			out.push(mark(t, keyword ? "keyword" : "type"));
		}
		if (note || menu) continue;
		// Later ranges win, so the arrow goes last: over the pieces of it
		// the loop above took for names.
		const text = lines[first.line - 1] ?? "";
		const colon = text.indexOf(":");
		const arrow = ARROW.exec(colon === -1 ? text : text.slice(0, colon));
		if (arrow) {
			out.push({
				line: first.line,
				col: arrow.index + 1,
				endCol: arrow.index + arrow[0].length + 1,
				kind: "operator",
			});
		}
	}
	return out;
}

import type {
	ClassDiagramAST,
	ClassInterface,
	ClassMarker,
	ClassMember,
	ClassRelationship,
	ClassVisibility,
} from "./classTypes.ts";

/**
 * How class-diagram text reads and is written back: names, generics,
 * members, and the arrow between two classes. The parser, the renderer,
 * `toPlaintext`, and the highlighter share these so they cannot drift
 * apart.
 */

/** A letter, digit, or `_`: what a plain class name is made of. */
export const NAME_CHAR = "[\\p{L}\\p{N}_]";

/** A plain name: name characters, with single dashes and dots inside
 * (`Ca-r`, `com.acme.User`). `--` and `..` are arrows, so they end it. */
export const PLAIN_NAME = `${NAME_CHAR}(?:${NAME_CHAR}|-(?!-)|\\.(?=${NAME_CHAR}))*`;

/** A class as a statement names it: plain or in backticks, and either with
 * a generic (`Name~T~`). */
export const OPERAND = `(?:\`[^\`\\n]+\`|${PLAIN_NAME})(?:~[^~\\n]*~)?`;

/** The arrow between two classes: an optional marker, a line, an optional
 * marker. `o` is a marker only where it is not the start of a name. */
export const ARROW = `(<\\||\\*|o|<|\\(\\))?[ \\t]*(--|\\.\\.)[ \\t]*(\\|>|\\*|o(?!${NAME_CHAR})|>|\\(\\))?`;

/** What follows a class name when the statement is a relationship or a
 * `Name : member` line. A statement keyword followed by this is a class
 * that happens to share the keyword's name (`note --> Pad`). */
export const AFTER_NAME = `(?:"[^"\\n]*"[ \\t]*)?(?:<\\||\\*|o(?!${NAME_CHAR})|<(?!<)|\\(\\))?[ \\t]*(?:--|\\.\\.)|:(?!::)`;

const PLAIN_NAME_ONLY = new RegExp(`^${PLAIN_NAME}$`, "u");

/** Words that start a statement, and `o`, which is an arrow end: a class
 * with one of these names is written in backticks. */
const RESERVED = new Set([
	"accDescr",
	"accTitle",
	"call",
	"callback",
	"class",
	"classDef",
	"classDiagram",
	"click",
	"cssClass",
	"direction",
	"href",
	"link",
	"namespace",
	"note",
	"o",
	"style",
]);

/** A class or namespace name as source: bare when it can be, otherwise in
 * backticks. */
export function nameSource(name: string): string {
	return PLAIN_NAME_ONLY.test(name) && !RESERVED.has(name)
		? name
		: `\`${name}\``;
}

/** Text as it goes inside a quoted string: `"` cannot be written there, and
 * a line break is `\n`. */
export function stringSource(text: string): string {
	return text.replace(/"/g, "#quot;").replace(/\n/g, "\\n");
}

/** `List~List~int~~` as `List<List<int>>`. A `~` opens a type list when a
 * name comes before it and a type after it, and closes one otherwise; a `~`
 * with no partner stays. */
export function genericText(text: string): string {
	if (!text.includes("~")) return text;
	const chars = text.split("");
	const opens: number[] = [];
	const nameEnd = /[\p{L}\p{N}_\]]/u;
	const typeStart = /[\p{L}\p{N}_?]/u;
	for (let i = 0; i < chars.length; i++) {
		if (chars[i] !== "~") continue;
		const opening =
			nameEnd.test(chars[i - 1] ?? "") && typeStart.test(chars[i + 1] ?? "");
		if (opening) {
			opens.push(i);
		} else if (opens.length > 0) {
			chars[opens.pop() as number] = "<";
			chars[i] = ">";
		}
	}
	return chars.join("");
}

// ─── Members ─────────────────────────────────────────────────────────────────

const VISIBILITY: Record<string, ClassVisibility> = {
	"+": "public",
	"-": "private",
	"#": "protected",
	"~": "package",
};

const VISIBILITY_CHAR: Record<ClassVisibility, string> = {
	public: "+",
	private: "-",
	protected: "#",
	package: "~",
	none: "",
};

/** An attribute or method from its line, the way Mermaid reads one: a
 * visibility marker first; `*` (abstract) or `$` (static) last, or right
 * after a method's parameter list; and a method is a line with a
 * parameter list. */
export function parseMember(line: string): ClassMember {
	let text = line.trim();
	const visibility = VISIBILITY[text[0] ?? ""] ?? "none";
	if (visibility !== "none") text = text.slice(1).trim();

	const open = text.indexOf("(");
	const close = text.lastIndexOf(")");
	if (open !== -1 && close > open) {
		let returnType = text.slice(close + 1);
		let mark = "";
		if (/^[$*]/.test(returnType)) {
			mark = returnType[0] as string;
			returnType = returnType.slice(1);
		} else if (/[$*]$/.test(returnType.trimEnd())) {
			returnType = returnType.trimEnd();
			mark = returnType[returnType.length - 1] as string;
			returnType = returnType.slice(0, -1);
		}
		returnType = returnType.trim().replace(/^:\s*/, "");
		const method: ClassMember = {
			kind: "method",
			visibility,
			name: text.slice(0, open).trim(),
			parameters: text.slice(open + 1, close).trim(),
		};
		if (returnType) method.returnType = returnType;
		if (mark) method.classifier = mark === "*" ? "abstract" : "static";
		return method;
	}

	const attribute: ClassMember = { kind: "attribute", visibility, text };
	if (/[$*]$/.test(text) && text.length > 1) {
		attribute.classifier = text.endsWith("*") ? "abstract" : "static";
		attribute.text = text.slice(0, -1).trim();
	}
	return attribute;
}

/** A member without its visibility and classifier, as source. */
function memberText(m: ClassMember): string {
	if (m.kind === "attribute") return m.text;
	return `${m.name}(${m.parameters})${m.returnType ? ` ${m.returnType}` : ""}`;
}

/** A member as source: its marker, its text, and `*` or `$`. */
export function memberSource(m: ClassMember): string {
	const classifier =
		m.classifier === "abstract" ? "*" : m.classifier === "static" ? "$" : "";
	return `${VISIBILITY_CHAR[m.visibility]}${memberText(m)}${classifier}`;
}

/** A member as it is drawn: generics in angle brackets, and a method's
 * return type after a colon, the way UML and Mermaid print it. */
export function memberDisplay(m: ClassMember): string {
	const text =
		m.kind === "attribute"
			? m.text
			: `${m.name}(${m.parameters})${m.returnType ? ` : ${m.returnType}` : ""}`;
	return `${VISIBILITY_CHAR[m.visibility]}${genericText(text)}`;
}

// ─── Relationships ───────────────────────────────────────────────────────────

/** The markers as they are written on the first class's side. */
export const FROM_MARKERS: Record<string, ClassMarker> = {
	"<|": "triangle",
	"<": "arrow",
	"*": "diamond-filled",
	o: "diamond-hollow",
	"()": "lollipop",
};

/** The markers as they are written on the second class's side. */
export const TO_MARKERS: Record<string, ClassMarker> = {
	"|>": "triangle",
	">": "arrow",
	"*": "diamond-filled",
	o: "diamond-hollow",
	"()": "lollipop",
};

const sourceOf = (table: Record<string, ClassMarker>, marker: ClassMarker) =>
	Object.keys(table).find((text) => table[text] === marker) ?? "";

/** The arrow between the two classes, as source: `<|--`, `..>`, `*--o`. */
export function arrowSource(r: ClassRelationship): string {
	const line = r.line === "dashed" ? ".." : "--";
	return `${sourceOf(FROM_MARKERS, r.fromMarker)}${line}${sourceOf(TO_MARKERS, r.toMarker)}`;
}

/** The interface a relationship ends on, and at which end: a lollipop with
 * nothing on the relationship's other end names one. */
export function interfaceOf(
	ast: ClassDiagramAST,
	r: ClassRelationship,
): { end: "from" | "to"; interface: ClassInterface } | undefined {
	const find = (id: string, classId: string) =>
		ast.interfaces.find((face) => face.id === id && face.class === classId);
	if (r.fromMarker === "lollipop" && r.toMarker === "none") {
		const face = find(r.from, r.to);
		if (face) return { end: "from", interface: face };
	}
	if (r.toMarker === "lollipop" && r.fromMarker === "none") {
		const face = find(r.to, r.from);
		if (face) return { end: "to", interface: face };
	}
	return undefined;
}

/** A relationship as source, in the order it was written. */
export function relationshipSource(
	ast: ClassDiagramAST,
	r: ClassRelationship,
): string {
	const face = interfaceOf(ast, r);
	const name = (end: "from" | "to") =>
		nameSource(face?.end === end ? face.interface.label : r[end]);
	const cardinality = (text: string | undefined) =>
		text ? `"${stringSource(text)}"` : "";
	const from = [name("from"), cardinality(r.fromCardinality)]
		.filter(Boolean)
		.join(" ");
	const to = [cardinality(r.toCardinality), name("to")]
		.filter(Boolean)
		.join(" ");
	const label = r.label ? ` : ${r.label.replace(/\n/g, "\\n")}` : "";
	return `${from} ${arrowSource(r)} ${to}${label}`;
}

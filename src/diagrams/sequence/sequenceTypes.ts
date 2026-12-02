import type { DiagramAST } from "../../types.ts";

// ─── AST types ────────────────────────────────────────────────────────────────

export type SequenceDiagramAST = DiagramAST & {
	type: "sequenceDiagram";
	/** Participants in order of appearance, left to right. */
	participants: Participant[];
	/** `box … end` groups of participants, in source order. */
	boxes: ParticipantBox[];
	/** All statements (messages, notes, activations, groups) in order. */
	statements: SequenceStatement[];
	/** `%%{wrap}%%`: text wraps to its column unless a statement says
	 * `nowrap:`. */
	wrap: boolean;
	/** Whether the participants are drawn again at the foot of the diagram.
	 * True unless an init directive (`sequence.mirrorActors`) says not to. */
	mirrorActors: boolean;
};

/** What a participant is, which is the symbol it is drawn with: a box, a
 * stick figure, or one of the six shapes `@{ "type": … }` names. */
export type ParticipantKind =
	| "participant"
	| "actor"
	| "boundary"
	| "control"
	| "entity"
	| "database"
	| "collections"
	| "queue";

export const PARTICIPANT_KINDS: readonly ParticipantKind[] = [
	"participant",
	"actor",
	"boundary",
	"control",
	"entity",
	"database",
	"collections",
	"queue",
];

/** A participant as declared. Statements and boxes refer to one by its
 * id, in a field named `actor` or `actors`, Mermaid's word for the
 * reference. */
export type Participant = {
	/** The name the source uses for it. */
	id: string;
	/** The text drawn, from `as …` or the config's `alias`, when it is not
	 * the id. Line breaks are `\n`. */
	label?: string;
	/** From the keyword (`participant` or `actor`), or from
	 * `@{ "type": … }` when the declaration has one. */
	kind: ParticipantKind;
	/** `link` and `links`: menu entries, label to URL. Parsed, not drawn. */
	links?: Record<string, string>;
	/** `properties`. Parsed, not drawn. */
	properties?: Record<string, unknown>;
	/** `details`: Mermaid reads it as the id of a page element. Parsed, not
	 * drawn. */
	details?: string;
};

export type ParticipantBox = {
	/** A CSS colour as written (`Purple`, `rgb(33,66,99)`, `transparent`). */
	color?: string;
	label?: string;
	/** The participants declared inside the box. */
	actors: string[];
};

export type SequenceStatement =
	| MessageStatement
	| NoteStatement
	| ActivationStatement
	| CreateStatement
	| DestroyStatement
	| AutonumberStatement
	| BlockStatement;

/** The statements that hold other statements, up to their `end`. */
export type BlockStatement =
	| LoopStatement
	| OptStatement
	| AltStatement
	| ParStatement
	| CriticalStatement
	| BreakStatement
	| RectStatement;

export type MessageStatement = {
	kind: "message";
	from: string;
	to: string;
	/** Message text as displayed: entity codes decoded, line breaks `\n`. */
	label: string;
	arrow: ArrowType;
	/** `()` central connection: which end sits on a lifeline dot. */
	central?: "from" | "to" | "both";
	/** `wrap:` (true) or `nowrap:` (false) before the text. */
	wrap?: boolean;
};

/** Every Mermaid sequence arrow, as written. Longer forms come before the
 * forms they start with, so the first that matches a source is the arrow. */
export const ARROW_TYPES = [
	"<<-->>", // dotted line, arrowheads at both ends
	"<<->>", // solid line, arrowheads at both ends
	"-->>", // dotted line, arrowhead
	"--|\\", // dotted line, top half arrowhead
	"--|/", // dotted line, bottom half arrowhead
	"--\\\\", // dotted line, top stick arrowhead
	"--//", // dotted line, bottom stick arrowhead
	"/|--", // dotted line, top half arrowhead at the sender
	"\\|--", // dotted line, bottom half arrowhead at the sender
	"//--", // dotted line, top stick arrowhead at the sender
	"\\\\--", // dotted line, bottom stick arrowhead at the sender
	"->>", // solid line, arrowhead
	"-->", // dotted line, no arrowhead
	"--x", // dotted line, cross
	"--)", // dotted line, open (async) arrowhead
	"-|\\", // solid line, top half arrowhead
	"-|/", // solid line, bottom half arrowhead
	"-\\\\", // solid line, top stick arrowhead
	"-//", // solid line, bottom stick arrowhead
	"/|-", // solid line, top half arrowhead at the sender
	"\\|-", // solid line, bottom half arrowhead at the sender
	"//-", // solid line, top stick arrowhead at the sender
	"\\\\-", // solid line, bottom stick arrowhead at the sender
	"->", // solid line, no arrowhead
	"-x", // solid line, cross
	"-)", // solid line, open (async) arrowhead
] as const;

export type ArrowType = (typeof ARROW_TYPES)[number];

export type NoteStatement = {
	kind: "note";
	/** Where the note sits, as written. */
	position: "over" | "left of" | "right of";
	/** The participant it is beside, or the one or two it is over. */
	actors: string[];
	/** Note text as displayed: entity codes decoded, line breaks `\n`. */
	text: string;
	/** `wrap:` (true) or `nowrap:` (false) before the text. */
	wrap?: boolean;
};

export type ActivationStatement = {
	kind: "activation";
	actor: string;
	active: boolean; // true = activate, false = deactivate
};

/** `create participant …`: the next message is the one that creates
 * `actor`, whose declaration is in `participants`. Its symbol is drawn at
 * that message, not in the row at the top. */
export type CreateStatement = {
	kind: "create";
	actor: string;
};

/** `destroy …`: the next message to or from `actor` ends its lifeline. */
export type DestroyStatement = {
	kind: "destroy";
	actor: string;
};

export type LoopStatement = {
	kind: "loop";
	label: string;
	statements: SequenceStatement[];
};

export type OptStatement = {
	kind: "opt";
	label: string;
	statements: SequenceStatement[];
};

export type AltStatement = {
	kind: "alt";
	/** The `alt` branch, then each `else`. */
	branches: { label: string; statements: SequenceStatement[] }[];
};

export type ParStatement = {
	kind: "par";
	/** True when written `par_over`. Mermaid 12 draws it as it draws `par`. */
	overlap: boolean;
	branches: { label: string; statements: SequenceStatement[] }[];
};

/** `critical … option … end`: what must happen, then what is done in each
 * circumstance that stops it. */
export type CriticalStatement = {
	kind: "critical";
	label: string;
	statements: SequenceStatement[];
	options: { label: string; statements: SequenceStatement[] }[];
};

export type BreakStatement = {
	kind: "break";
	label: string;
	statements: SequenceStatement[];
};

export type RectStatement = {
	kind: "rect";
	color: string;
	statements: SequenceStatement[];
};

/** `autonumber`, `autonumber <start> [<step>]`, or `autonumber off`. The
 * count runs whether or not it shows; this says whether it shows from here
 * on, and where it and its step are set anew. */
export type AutonumberStatement = {
	kind: "autonumber";
	/** False for `autonumber off`. */
	visible: boolean;
	start?: number;
	step?: number;
};

import { COLOR_PRIMARY_TEXT } from "../../style.ts";
import type { DiagramAST } from "../../types.ts";

// ─── Imports ─────────────────────────────────────────────────────────────────

export type UiImport =
	| { kind: "namespace"; module: string; alias: string }
	| { kind: "named"; module: string; names: string[] };

/** `api "<module>" name, …`: the operations a document may `in` or `out`.
 * With no names the source is formal (an OpenAPI or GraphQL document) and
 * every operation it is asked for is accepted; checking the names against
 * that document is a step outside this library. */
export type UiApi = { module: string; names: string[] };

/** The module that ships the standard elements. Imported like any other;
 * nothing is ambient. */
export const UI_STANDARD_MODULE = "@hello10/diagrams/ui";

// ─── Standard elements ───────────────────────────────────────────────────────

export type UiRenderType =
	| "stack"
	| "heading"
	| "text"
	| "link"
	| "button"
	| "input"
	| "select"
	| "checkbox"
	| "radio"
	| "image"
	| "audio"
	| "video"
	| "table"
	| "dialog"
	| "outlet";

/** What an element is, in the terms the language needs: how it draws,
 * what it takes, what it fires, and which flags it owns. Mirrors the
 * HTML5 element it stands for. `click` is an event of every element and is
 * not listed. */
export type UiElementContract = {
	type: UiRenderType;
	html: string;
	attributes: string[];
	events: string[];
	flags: string[];
	/** Flags under which the element fires nothing: a `disabled` button, a
	 * `selected` link (the one to where you already are). A frame draws no
	 * callout on an inert element. */
	inert?: string[];
};

/** Flags every element and component accepts. */
export const UI_UNIVERSAL_FLAGS = ["hidden"] as const;

/** The event every element fires. */
export const UI_UNIVERSAL_EVENT = "click";

export const UI_STANDARD_ELEMENTS: Record<string, UiElementContract> = {
	Stack: {
		type: "stack",
		html: "div",
		attributes: ["direction"],
		events: [],
		flags: [],
	},
	Heading: {
		type: "heading",
		html: "h1-h6",
		attributes: ["level"],
		events: [],
		flags: [],
	},
	Text: { type: "text", html: "p", attributes: [], events: [], flags: [] },
	Link: {
		type: "link",
		html: "a",
		attributes: ["to"],
		events: [],
		flags: ["selected"],
		inert: ["selected"],
	},
	Button: {
		type: "button",
		html: "button",
		attributes: [],
		events: [],
		flags: ["disabled", "primary", "busy"],
		inert: ["disabled"],
	},
	Input: {
		type: "input",
		html: "input",
		attributes: ["placeholder", "value", "label"],
		events: ["change", "submit", "focus", "blur"],
		flags: ["disabled", "invalid"],
		inert: ["disabled"],
	},
	Select: {
		type: "select",
		html: "select",
		attributes: ["options", "value", "placeholder", "label"],
		events: ["change"],
		flags: ["disabled"],
		inert: ["disabled"],
	},
	Checkbox: {
		type: "checkbox",
		html: "input[type=checkbox]",
		attributes: [],
		events: ["change"],
		flags: ["checked", "disabled"],
		inert: ["disabled"],
	},
	Radio: {
		type: "radio",
		html: "input[type=radio]",
		attributes: [],
		events: ["change"],
		flags: ["checked", "disabled"],
		inert: ["disabled"],
	},
	Image: {
		type: "image",
		html: "img",
		attributes: ["src", "alt", "aspect"],
		events: [],
		flags: [],
	},
	Audio: {
		type: "audio",
		html: "audio",
		attributes: ["src"],
		events: ["play", "pause", "ended"],
		flags: ["controls"],
	},
	Video: {
		type: "video",
		html: "video",
		attributes: ["src", "aspect"],
		events: ["play", "pause", "ended"],
		flags: ["controls"],
	},
	Table: {
		type: "table",
		html: "table",
		attributes: ["columns", "rows"],
		events: [],
		flags: [],
	},
	Dialog: {
		type: "dialog",
		html: "dialog",
		attributes: [],
		events: ["close"],
		flags: ["open"],
	},
	/** Where a layout places the screen it wraps. Valid only in a layout. */
	Outlet: {
		type: "outlet",
		html: "slot",
		attributes: [],
		events: [],
		flags: [],
	},
};

// ─── Values ──────────────────────────────────────────────────────────────────

/** Data by its path: `band.name` is `["band", "name"]`. A bare name is a
 * path of one. */
export type UiData = { kind: "data"; path: string[] };

/** What is read of an instance: `#qty.value` is the handle `qty` and the
 * path `["value"]`. */
export type UiHandleRef = { kind: "handle"; id: string; path: string[] };

/** A screen or a layout by name, with the arguments it is given:
 * `Band(id=show.band.id)`. A name alone is a call with none. */
export type UiCall = { kind: "call"; name: string; args: UiArgs };

/** What an argument, an attribute, or a `when` case holds, as what it is.
 * Quoted text is `text` and nothing else; a number keeps how it was
 * written beside its value. */
export type UiValue =
	| { kind: "text"; text: string }
	| { kind: "number"; value: number; text: string }
	/** `16/9`, `4:3`, `1x1`. */
	| { kind: "ratio"; width: number; height: number }
	/** A declared name used as a value: `current=Search`. */
	| { kind: "name"; name: string }
	/** `true` or `false`. */
	| { kind: "boolean"; value: boolean }
	/** The names a `columns=` gives, in order. */
	| { kind: "list"; items: string[] }
	| UiData
	| UiHandleRef
	| UiCall;

/** Arguments by name: `(id=picked.id, tab=2)`. `name` alone is short for
 * `name=name`. */
export type UiArgs = Record<string, UiValue>;

/** The quoted text an element shows: runs of text as they stand, and the
 * data shown between them, `"Hi, {session.user.name}"`. */
export type UiContent = (
	| { kind: "text"; text: string }
	| UiData
	| UiHandleRef
)[];

/** How the value after `key=` is read, for the keys that are not plain
 * text. `data` is a path, bare or dotted. `value` is a path when it is
 * dotted and text otherwise. `call` is a screen by name with its
 * arguments. `list` is names between commas. */
export const UI_ATTRIBUTE_KINDS: Record<
	string,
	"data" | "value" | "call" | "list"
> = {
	src: "data",
	options: "data",
	value: "value",
	to: "call",
	columns: "list",
};

// ─── References ──────────────────────────────────────────────────────────────

export type UiRef =
	/** A component of this document, or, with `module`, one imported from
	 * that document. `name` is the declared name, without any alias. */
	| { kind: "component"; name: string; module?: string }
	| { kind: "element"; module: string; name: string }
	| { kind: "unknown"; module: string; name: string };

// ─── Io ──────────────────────────────────────────────────────────────────────

export const UI_IO_MODES = ["loading", "error", "ready", "empty"] as const;
export type UiIoMode = (typeof UI_IO_MODES)[number];

/** `in ~band(id)`, `out ~signIn(email=#email.value)`. An `in` runs on entry
 * and again when an argument changes; an `out` runs when an action names
 * it. The name is the operation's; the data an `in` returns is addressed
 * by the same name without the sigil. */
export type UiIo = {
	kind: "in" | "out";
	name: string;
	args: UiArgs;
	/** `ready => go Search`: what happens on entering an io mode. */
	outcomes: UiOutcome[];
};

export type UiOutcome = { mode: UiIoMode; action: UiAction };

// ─── Actions and handlers ────────────────────────────────────────────────────

/** What follows `=>` after an event or an io mode. */
export type UiAction =
	| { kind: "mode"; mode: string; value?: UiValue }
	| { kind: "emit"; event: string; value?: UiValue }
	| { kind: "io"; name: string }
	| { kind: "go"; screen: string; args: UiArgs };

/** `$click => ~signIn`, `$open(picked) => go Band(id=picked.id)`: on an
 * element or instance line, or in an override. */
export type UiHandler = { event: string; param?: string; action: UiAction };

// ─── Conditions ──────────────────────────────────────────────────────────────

/** What a `when` switches on: the component's mode (`when @`), one
 * operation's state (`when ~signIn`), or a data path's value (`when
 * current`). */
export type UiSubject =
	| { kind: "mode" }
	| { kind: "io"; name: string }
	| UiData;

/** A case's label, as its `when`'s subject reads it. */
export type UiCondition =
	| { kind: "else" }
	/** Under `when path`: a value the path is matched against. */
	| { kind: "value"; value: UiValue }
	/** Under `when ~signIn`: the operation in that state. */
	| { kind: "io"; name: string; mode: UiIoMode }
	/** Under `when @`: the component in that mode. */
	| { kind: "mode"; mode: string };

export type UiCase = {
	condition: UiCondition;
	/** A case in the tree yields tree lines… */
	nodes: UiNode[];
	/** …and a case at component level yields overrides. */
	overrides: UiOverride[];
};

// ─── Tree ────────────────────────────────────────────────────────────────────

/** One line of a tree: an element or component instance, a `list`, a
 * `modal`, or a `when`. */
export type UiNode = {
	/** Parser-assigned key, unique within the document. */
	key: string;
	kind: "instance" | "list" | "modal" | "when";
	/** As written: `Button`, `App.Nav`. Instances only. */
	name?: string;
	ref?: UiRef;
	content?: UiContent;
	/** `#id` */
	id?: string;
	/** Bare words after the head, in order; become flags once the name
	 * resolves. */
	words: string[];
	/** `key=value` pairs; become attributes once the name resolves. */
	pairs: Record<string, UiValue>;
	/** Component use: `Nav(current=Search)`. */
	args: UiArgs;
	attributes: Record<string, UiValue>;
	flags: string[];
	/** `$click => ~signIn`, one per event the line handles. */
	handlers: UiHandler[];
	/** `list <data> as <item>` */
	data?: UiData;
	item?: string;
	/** `when <subject>` */
	subject?: UiSubject;
	cases?: UiCase[];
	children: UiNode[];
};

/** `#search selected`, `#nav @search`, `#audio $pause => @paused`: a
 * change to an instance the tree declares, in a component-level `when`. */
export type UiOverride = {
	handle: string;
	content?: UiContent;
	attributes: Record<string, UiValue>;
	flags: string[];
	mode?: { mode: string; value?: UiValue };
	handlers: UiHandler[];
};

// ─── Components ──────────────────────────────────────────────────────────────

/** `@shows`, `@playing(current)`: declared on the header. */
export type UiMode = { name: string; param?: string };

export type UiComponent = {
	name: string;
	/** Present on screens. */
	route?: string;
	routeParams: string[];
	/** True for a `layout`: a component with one `Outlet` that wraps screens. */
	isLayout?: boolean;
	/** On a screen: the `layout=` it names, as written, with the arguments
	 * it passes. */
	layout?: UiCall;
	/** On a screen: the declared name of the layout that wraps it, once
	 * `layout=` resolves. With `usesLayoutModule`, the layout is imported
	 * from that document. Computed after parsing. */
	usesLayout?: string;
	usesLayoutModule?: string;
	params: string[];
	/** Declared on the header, in order. The first is where the component
	 * starts. */
	modes: UiMode[];
	io: UiIo[];
	/** The tree, as a sequence of lines. */
	tree: UiNode[];
	/** Component-level `when` nodes, whose cases hold overrides. */
	whens: UiNode[];
	/** Events this component emits, from `=> $event` actions anywhere in
	 * it; true when the event carries a value. Computed after parsing. */
	emits: Record<string, boolean>;
	/** Data names in scope throughout the component: params, route params,
	 * io names, document-level io. List items, mode params, and handler
	 * params are local to where they are declared. Computed after parsing. */
	scope: string[];
};

/** The numeral color for a badge: white on a dark accent, the ink on a
 * light one, by the accent's relative luminance. */
export function badgeInk(accent: string, ink: string): string {
	const hex = accent.replace("#", "");
	const full =
		hex.length === 3 || hex.length === 4
			? hex
					.slice(0, 3)
					.split("")
					.map((c) => c + c)
					.join("")
			: hex.slice(0, 6);
	const channel = (i: number) => {
		const v = Number.parseInt(full.slice(i, i + 2), 16) / 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	const luminance =
		0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
	return luminance < 0.4 ? COLOR_PRIMARY_TEXT : ink;
}

/** What an imported name resolved to: a declaration of another document,
 * or, when its module is neither an adapter nor a document in reach, an
 * unresolved name accepted as it is used. */
export type UiImportedDecl = {
	module: string;
	/** The declared name in its home document. */
	name: string;
	kind: "screen" | "layout" | "component" | "unresolved";
	route?: string;
	routeParams: string[];
	params: string[];
};

export type UiAST = DiagramAST & {
	type: "ui";
	/** The module string this document is known by, when parsed as part
	 * of a set. */
	module?: string;
	uses: UiImport[];
	apis: UiApi[];
	/** Document-level `in`: app data every component can read. */
	io: UiIo[];
	/** The screen whose route is `/`. Computed after parsing. */
	entry?: string;
	components: Record<string, UiComponent>;
	/** Declaration order. */
	order: string[];
	/** Names imported from documents, keyed as written (`Show`,
	 * `Tickets.Show`). Element imports are not listed: they resolve on the
	 * ref. Computed after parsing. */
	imports: Record<string, UiImportedDecl>;
};

/** A set of documents rendered together. */
export type UiAppAST = DiagramAST & {
	type: "ui-app";
	/** By module string; each document has `module` set. */
	documents: Record<string, UiAST>;
	/** The module strings, in the order given. */
	order: string[];
	/** The one screen at `/` across the set. */
	entry?: { module: string; screen: string };
};

// ─── Adapters ────────────────────────────────────────────────────────────────

export type UiSvgRenderContext = {
	ast: UiAST;
	node: UiNode;
	label: string;
	x: number;
	y: number;
	width: number;
	height: number;
	childrenSvg?: string;
};

export type UiAsciiRenderContext = { ast: UiAST; node: UiNode; label: string };

export type UiElementAdapter = {
	type?: UiRenderType;
	renderSvg?: (ctx: UiSvgRenderContext) => string;
	renderAscii?: (ctx: UiAsciiRenderContext) => string;
};

export type UiLibraryAdapter = {
	module: string;
	elements: Record<string, UiElementAdapter>;
};

// ─── Printing ────────────────────────────────────────────────────────────────

/** A value as source writes it: text in its quotes, a path with its dots,
 * a handle with its sigil. */
export function renderValue(value: UiValue): string {
	switch (value.kind) {
		case "text":
			return `"${value.text}"`;
		case "number":
			return value.text;
		case "ratio":
			return `${value.width}/${value.height}`;
		case "name":
			return value.name;
		case "boolean":
			return String(value.value);
		case "list":
			return `"${value.items.join(", ")}"`;
		case "data":
			return value.path.join(".");
		case "handle":
			return [`#${value.id}`, ...value.path].join(".");
		case "call":
			return `${value.name}${renderArgs(value.args)}`;
	}
}

/** What an attribute says in words, when it holds text or a number. */
export function attributeText(value: UiValue | undefined): string | undefined {
	return value?.kind === "text" || value?.kind === "number"
		? value.text
		: undefined;
}

/** Content as source writes it between its quotes: `Hi, {user.name}`. */
export function renderContent(content: UiContent): string {
	return content
		.map((part) =>
			part.kind === "text" ? part.text : `{${renderValue(part)}}`,
		)
		.join("");
}

export function renderAction(action: UiAction): string {
	switch (action.kind) {
		case "mode":
			return `@${action.mode}${action.value !== undefined ? `(${renderValue(action.value)})` : ""}`;
		case "emit":
			return `$${action.event}${action.value !== undefined ? `(${renderValue(action.value)})` : ""}`;
		case "io":
			return `~${action.name}`;
		case "go": {
			const args = renderArgs(action.args);
			return `go ${action.screen}${args}`;
		}
	}
}

/** `(id=picked.id)`, with `name=name` printed as `name`; empty when there
 * are no arguments. */
export function renderArgs(args: UiArgs): string {
	const parts = Object.entries(args).map(([k, v]) =>
		v.kind === "data" && v.path.length === 1 && v.path[0] === k
			? k
			: `${k}=${renderValue(v)}`,
	);
	return parts.length ? `(${parts.join(", ")})` : "";
}

/** A `when`'s subject as written: `@`, `~signIn`, `current`. */
export function renderSubject(subject: UiSubject): string {
	switch (subject.kind) {
		case "mode":
			return "@";
		case "io":
			return `~${subject.name}`;
		case "data":
			return renderValue(subject);
	}
}

/** A case's label as written under its subject: `shows`, `loading`,
 * `Search`, `else`. */
export function renderCaseLabel(c: UiCondition): string {
	switch (c.kind) {
		case "else":
			return "else";
		case "value":
			return renderValue(c.value);
		case "io":
		case "mode":
			return c.mode;
	}
}

export function renderHandler(h: UiHandler): string {
	return `$${h.event}${h.param ? `(${h.param})` : ""} => ${renderAction(h.action)}`;
}

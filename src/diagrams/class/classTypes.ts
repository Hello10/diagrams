import type { DiagramAST } from "../../types.ts";

/** A Mermaid class diagram, as Mermaid 12 models one: classes, the
 * relations between them, lollipop interfaces, notes, namespaces, and the
 * style classes `classDef` defines. `title` comes from front matter. */
export type ClassDiagramAST = DiagramAST & {
	type: "classDiagram";
	/** `direction TB | BT | LR | RL`; `TB` when none is written. */
	direction: ClassDirection;
	classes: ClassNode[];
	relationships: ClassRelationship[];
	/** The interfaces lollipop relationships end on, in the order written. */
	interfaces: ClassInterface[];
	notes: ClassNote[];
	namespaces: ClassNamespace[];
	/** `classDef` definitions: style class name to its declarations, each
	 * `property:value`. The class named `default` applies to every class. */
	classDefs: Record<string, string[]>;
};

export type ClassDirection = "TB" | "BT" | "LR" | "RL";

export type ClassNode = {
	id: string;
	/** `class Animal["Animal with a label"]`: shown in place of the id. A
	 * line break is `\n`. */
	label?: string;
	/** `T` for `class Repository~T~`. The id stays the bare name, so a
	 * reference written `Repository~Order~` is the same class. */
	typeParam?: string;
	/** `<<interface>>`, `<<enumeration>>`, …, in the order given. The first
	 * is drawn in « » above the name, as Mermaid does. */
	annotations: string[];
	/** Attributes and methods in the order written. */
	members: ClassMember[];
	/** Style classes from `:::name` and `cssClass`, in order. */
	cssClasses: string[];
	/** Declarations from `style` statements, each `property:value`. */
	styles: string[];
	/** `link` and `click … href`. */
	link?: ClassLink;
	/** `callback` and `click … call`: a function for the page to run. A
	 * static SVG carries it as data. */
	callback?: ClassCallback;
	/** The tooltip a link or callback was given. */
	tooltip?: string;
};

export type ClassLink = {
	href: string;
	target?: "_self" | "_blank" | "_parent" | "_top";
};

export type ClassCallback = {
	name: string;
	/** The text between the parentheses of `click X call fn(…)`. */
	args?: string;
};

export type ClassMember = ClassAttribute | ClassMethod;

export type ClassAttribute = {
	kind: "attribute";
	visibility: ClassVisibility;
	/** The attribute as written, without its visibility and classifier:
	 * `String name`, `idCard : IdCard`. */
	text: string;
	classifier?: ClassClassifier;
};

export type ClassMethod = {
	kind: "method";
	visibility: ClassVisibility;
	/** What comes before the parameter list: `deposit`. */
	name: string;
	/** What is between the parentheses, as written: `amount`. */
	parameters: string;
	/** What comes after the parameter list: `bool`. */
	returnType?: string;
	classifier?: ClassClassifier;
};

/** `+`, `-`, `#`, `~`, or no marker. */
export type ClassVisibility =
	| "public"
	| "private"
	| "protected"
	| "package"
	| "none";

/** `*` marks a member abstract, drawn italic; `$` static, drawn
 * underlined. */
export type ClassClassifier = "abstract" | "static";

/** One relationship, as written: `from` is the class named first, `to` the
 * second, and each end has the marker written beside it. Mermaid lays
 * `from` out above `to` whichever way an arrow points. */
export type ClassRelationship = {
	/** A class id, or an interface id when this end is a lollipop's. */
	from: string;
	to: string;
	fromMarker: ClassMarker;
	toMarker: ClassMarker;
	line: ClassLineStyle;
	/** The text after `:`. A line break is `\n`. */
	label?: string;
	/** `"1"`, `"0..*"`: the text written beside each class. */
	fromCardinality?: string;
	toCardinality?: string;
};

/** What is drawn where a relationship meets a class. */
export type ClassMarker =
	| "none"
	| "arrow" // `>` `<`: association, dependency
	| "triangle" // `|>` `<|`: inheritance, realization
	| "diamond-filled" // `*`: composition
	| "diamond-hollow" // `o`: aggregation
	| "lollipop"; // `()`: a provided interface

/** `--` or `..`. */
export type ClassLineStyle = "solid" | "dashed";

/** `bar ()-- foo`: the class `foo` provides the interface `bar`. A lollipop
 * with nothing on its other end makes one; the relationship then names it
 * by `id` on its lollipop end. Each such relationship has its own. */
export type ClassInterface = {
	/** `interface0`, `interface1`, …, as Mermaid numbers them. */
	id: string;
	/** The name written. */
	label: string;
	/** The id of the class that provides it. */
	class: string;
};

/** `note "text"`, or `note for Class "text"`. */
export type ClassNote = {
	/** A line break is `\n`. */
	text: string;
	/** The id of the class the note is for. */
	target?: string;
	/** The id of the namespace the note was written in. */
	namespace?: string;
};

/** A group of classes, drawn as a frame around them. */
export type ClassNamespace = {
	/** The qualified name: `Company.Engineering` for `Engineering` inside
	 * `Company`, whether written dotted or as nested blocks. */
	id: string;
	/** What the frame is titled: `namespace Auth["Authentication Service"]`
	 * gives its label, and without one it is the last part of the id. */
	label: string;
	/** Id of the namespace this one is inside. */
	parent?: string;
	/** Ids of the classes directly in this namespace. */
	classes: string[];
};

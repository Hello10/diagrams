import type { DiagramAST } from "../../types.ts";

/** Which way a diagram, or the inside of a composite state, flows. `TD`
 * in the source is `TB` here. */
export type StateDirection = "TB" | "BT" | "LR" | "RL";

/**
 * A Mermaid state diagram. Its `title` comes from front matter only; state
 * diagrams have no title statement.
 */
export type StateDiagramAST = DiagramAST & {
	type: "stateDiagram";
	/** `direction LR` at the top level; top to bottom when unset. */
	direction?: StateDirection;
	/** The states at the top level; a composite holds its own in `children`.
	 * `[*]` is not a state: it appears only as a transition's `from` or `to`. */
	states: StateNode[];
	transitions: Transition[];
	notes: StateNote[];
	/** `classDef name property:value,…`: the declarations of each class. */
	classDefs?: Record<string, string[]>;
};

export type StateNode = {
	id: string;
	/** The text shown in place of the id, as written: `state "text" as id`
	 * or the first `id : text`. `<br>`, `\n`, and entity codes are still in
	 * it; drawing turns them into line breaks and characters. */
	label?: string;
	/** Each further `id : text`, drawn as lines under the label. */
	descriptions?: string[];
	/** `state id <<choice>>`, `<<fork>>`, `<<join>>`; any other is `state`. */
	kind: "state" | "choice" | "fork" | "join";
	/** The states inside a composite state. Present, even when empty, for
	 * every state declared with a `{ … }` body, and for no other. */
	children?: StateNode[];
	/** On a composite whose body `--` splits: how many regions it has, two
	 * or more. They run side by side, each with its own `[*]`. */
	regions?: number;
	/** On a child of a composite with `regions`: its region, from 0. */
	region?: number;
	/** `direction LR` inside this composite's body; top to bottom when
	 * unset, whatever the diagram's own direction. */
	direction?: StateDirection;
	/** Classes given with `class` or `:::`, in order. */
	classes?: string[];
	/** The declarations of a `style` statement. */
	styles?: string[];
	/** `click id href "url"`, or `click id "url" "tooltip"`. */
	link?: StateLink;
};

export type StateLink = {
	href: string;
	tooltip?: string;
};

export type Transition = {
	/** A state's id, or `[*]` for the start of the scope it is written in. */
	from: string;
	/** A state's id, or `[*]` for the end of the scope it is written in. */
	to: string;
	/** The text as written; see `StateNode.label`. */
	label?: string;
	/** For a transition from or to `[*]` written inside a composite: that
	 * composite's id. Unset at the top level, and when neither end is
	 * `[*]`: a transition between two states means the same anywhere. */
	scope?: string;
	/** With `scope`, when that composite has `regions`: the region, from 0. */
	region?: number;
};

export type StateNote = {
	position: "left of" | "right of";
	state: string;
	/** The text as written, one line per line of a block note. */
	text: string;
};

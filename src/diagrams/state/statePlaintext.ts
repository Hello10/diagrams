import {
	type Home,
	indexStates,
	isComposite,
	STAR,
	type StateIndex,
	sameHome,
	scopeKey,
	starHome,
} from "./stateScopes.ts";
import type {
	StateDiagramAST,
	StateNode,
	StateNote,
	Transition,
} from "./stateTypes.ts";

/**
 * A state diagram as Mermaid source. Parsing the result gives the same
 * diagram: each state is declared in the composite and region that holds
 * it, and each transition is written where its `[*]` means the same marker.
 */
export function statePlaintext(ast: StateDiagramAST): string {
	const index = indexStates(ast);
	const lines: string[] = [];
	if (ast.title) {
		// A title is front matter. One in quotes of its own is quoted again,
		// since reading it takes a pair off.
		const quoted = /^(".*"|'.*')$/.test(ast.title);
		lines.push("---", `title: ${quoted ? `"${ast.title}"` : ast.title}`, "---");
	}
	lines.push("stateDiagram-v2");
	if (ast.direction) lines.push(`  direction ${ast.direction}`);
	if (ast.accTitle) lines.push(`  accTitle: ${ast.accTitle}`);
	if (ast.accDescr) {
		if (ast.accDescr.includes("\n")) {
			lines.push("  accDescr {");
			for (const line of ast.accDescr.split("\n")) lines.push(`    ${line}`);
			lines.push("  }");
		} else {
			lines.push(`  accDescr: ${ast.accDescr}`);
		}
	}
	for (const [name, styles] of Object.entries(ast.classDefs ?? {})) {
		lines.push(`  classDef ${name} ${styleList(styles)}`);
	}

	lines.push(...new Writer(ast, index).scope(ast.states, {}, "  "));

	for (const state of index.byId.values()) {
		// Mermaid's `class` statement takes word characters only.
		const wordy = /^\w+$/.test(state.id);
		for (const name of state.classes ?? []) {
			lines.push(
				wordy ? `  class ${state.id} ${name}` : `  ${state.id}:::${name}`,
			);
		}
	}
	for (const state of index.byId.values()) {
		if (state.styles?.length) {
			lines.push(`  style ${state.id} ${styleList(state.styles)}`);
		}
	}
	for (const state of index.byId.values()) {
		if (!state.click?.href) continue;
		const href = `"${written(state.click.href, "quoted")}"`;
		lines.push(
			state.click.tooltip
				? `  click ${state.id} ${href} "${written(state.click.tooltip, "quoted")}"`
				: `  click ${state.id} href ${href}`,
		);
	}
	for (const note of ast.notes) lines.push(...noteLines(note));

	return lines.join("\n");
}

function transitionHome(t: Transition, index: StateIndex): Home {
	if (t.from === STAR || t.to === STAR) return starHome(t, index);
	const from = index.home.get(t.from);
	const to = index.home.get(t.to);
	return from && to && sameHome(from, to) ? from : {};
}

function noteLines(note: StateNote): string[] {
	// One line holds neither a line break, a colon, nor a semicolon.
	if (!/[\n:;]/.test(note.text)) {
		return [
			`  note ${note.position} ${note.state}: ${written(note.text, "note")}`,
		];
	}
	return [
		`  note ${note.position} ${note.state}`,
		...written(note.text, "note")
			.split("\n")
			// A line that would read as the closing one is spelt out of it.
			.map((line) => `    ${line.replace(/^e(?=nd\s+note\b)/i, "#101;")}`),
		"  end note",
	];
}

/** Style declarations as one list. A comma inside a value is escaped. */
function styleList(styles: string[]): string {
	return styles.map((style) => style.replace(/,/g, "\\,")).join(",");
}

/** Text as source that reads back as `text`: in quotes, after a colon, or
 * in a note. What would end it or mean something else there is written as
 * an entity code, and a line break as `<br/>` where the form is one line. */
function written(text: string, form: "quoted" | "colon" | "note"): string {
	return text.replace(
		/#(?=\w+;)|\\(?=n)|<(?=br\s*\/?>)|%%|"|^`|\n|;|:(?=:|$)/gi,
		(found) => {
			switch (found) {
				case "#":
					return "#35;";
				case "\\":
					return "#92;";
				case "<":
					return "#lt;";
				case "%%":
					return "#37;#37;";
				case '"':
					return form === "quoted" ? "#quot;" : found;
				case "`":
					return form === "quoted" ? "#96;" : found;
				case "\n":
					return form === "note" ? found : "<br/>";
				case ";":
					return form === "colon" ? "#59;" : found;
				default:
					return form === "colon" ? "#58;" : found;
			}
		},
	);
}

/** A transition and where it comes in the diagram's list of them. */
type Placed = { transition: Transition; order: number };

class Writer {
	private readonly transitions = new Map<string, Placed[]>();
	/** For each composite with transitions written inside it, at any
	 * depth: the order of the first of them. */
	private readonly firstInside = new Map<string, number>();

	constructor(
		ast: StateDiagramAST,
		private readonly index: StateIndex,
	) {
		// Each transition goes in the scope that holds both its ends, or the
		// one its `[*]` belongs to; one that crosses scopes goes at the top.
		ast.transitions.forEach((transition, order) => {
			const home = transitionHome(transition, index);
			const key = scopeKey(home);
			const list = this.transitions.get(key) ?? [];
			list.push({ transition, order });
			this.transitions.set(key, list);
			for (
				let id = home.composite;
				id !== undefined && !this.firstInside.has(id);
				id = index.home.get(id)?.composite
			) {
				this.firstInside.set(id, order);
			}
		});
	}

	/** The states and transitions of one scope, in an order that parses
	 * back to the same lists: a composite's body comes where its first
	 * transition does, and a state gets a line of its own only when the
	 * lines around it would not make it, or would make it out of turn. */
	scope(states: StateNode[], home: Home, indent: string): string[] {
		const here = states;
		const position = new Map(here.map((s, i) => [s.id, i]));

		type Item = { key: number; placed?: Placed; body?: StateNode };
		const items: Item[] = (this.transitions.get(scopeKey(home)) ?? []).map(
			(placed) => ({ key: placed.order, placed }),
		);
		for (const s of here) {
			const first = this.firstInside.get(s.id);
			if (first !== undefined) items.push({ key: first - 0.5, body: s });
		}
		items.sort((a, b) => a.key - b.key);

		const lines: string[] = [];
		const made = new Set<string>();
		const declare = (s: StateNode) => {
			made.add(s.id);
			// A composite whose body comes later holds its place with its id.
			if (this.firstInside.has(s.id)) lines.push(`${indent}${s.id}`);
			else lines.push(...this.state(s, indent));
		};
		let next = 0;
		const catchUp = (to: number) => {
			for (; next < to; next++) {
				const s = here[next];
				if (s && !made.has(s.id)) declare(s);
			}
		};

		for (const item of items) {
			if (item.body) {
				catchUp(position.get(item.body.id) ?? 0);
				made.add(item.body.id);
				lines.push(...this.state(item.body, indent));
				continue;
			}
			const t = item.placed?.transition;
			if (!t) continue;
			for (const id of [t.from, t.to]) {
				const at = position.get(id);
				const s = at === undefined ? undefined : here[at];
				if (at === undefined || !s || made.has(id)) continue;
				catchUp(at);
				// The transition makes the state. One that is more than its id
				// is declared first, unless its body, still to come, does that.
				if (isPlain(s) || this.firstInside.has(id)) made.add(id);
				else declare(s);
			}
			const label = t.label ? `: ${written(t.label, "colon")}` : "";
			lines.push(`${indent}${t.from} --> ${t.to}${label}`);
		}
		catchUp(here.length);
		return lines;
	}

	/** A state's declaration, with its body when it is a composite. A state
	 * that is no more than its id is declared by the id alone. */
	private state(state: StateNode, indent: string): string[] {
		const lines: string[] = [];
		const named = state.label
			? `"${written(state.label, "quoted")}" as ${state.id}`
			: state.id;
		if (isComposite(state)) {
			lines.push(`${indent}state ${named} {`);
			const inner = `${indent}  `;
			if (state.direction) lines.push(`${inner}direction ${state.direction}`);
			const children = state.children ?? [];
			if (state.regions) {
				for (let r = 0; r < state.regions; r++) {
					if (r > 0) lines.push(`${inner}--`);
					lines.push(
						...this.scope(
							children.filter((c) => (c.region ?? 0) === r),
							{ composite: state.id, region: r },
							inner,
						),
					);
				}
			} else {
				lines.push(...this.scope(children, { composite: state.id }, inner));
			}
			lines.push(`${indent}}`);
		} else if (isMarked(state)) {
			lines.push(`${indent}state ${state.id} <<${state.kind}>>`);
			if (state.label) lines.push(`${indent}state ${named}`);
		} else {
			lines.push(state.label ? `${indent}state ${named}` : indent + state.id);
		}
		for (const text of state.descriptions ?? []) {
			lines.push(`${indent}${state.id} : ${written(text, "colon")}`);
		}
		return lines;
	}
}

function isMarked(state: StateNode): boolean {
	return (
		state.kind === "choice" || state.kind === "fork" || state.kind === "join"
	);
}

/** True for a state that a bare mention of its id fully describes. */
function isPlain(state: StateNode): boolean {
	return (
		!isComposite(state) &&
		!state.label &&
		!state.descriptions?.length &&
		!isMarked(state)
	);
}

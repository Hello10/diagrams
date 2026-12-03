import type { DiagramAST } from "../../types.ts";

// ─── AST types ────────────────────────────────────────────────────────────────

export type StoryAST = DiagramAST & {
	type: "story";
	/** Who wants the behavior, what they do, and what they get. */
	persona: StoryPart[];
	action: StoryPart[];
	benefit: StoryPart[];
	scenarios: StoryScenario[];
};

export type StoryScenario = {
	name: string;
	verification: "automated" | "manual";
	given: StoryExpr;
	/** Each `when` with the `then` that follows it, in order. */
	acts: StoryAct[];
};

export type StoryAct = {
	when: StoryExpr;
	then: StoryExpr;
	/** The events declared after the `then`. */
	emits: StoryEvent[];
};

export type StoryEvent = { name: string; fields: string[] };

/** What a step says: conditions joined by AND and OR. AND binds tighter
 * than OR, so an `or` holds `and`s and conditions, and an `and` holds
 * conditions; anything else is inside a group. */
export type StoryExpr =
	| { kind: "or"; items: StoryExpr[] }
	| { kind: "and"; items: StoryExpr[] }
	| { kind: "condition"; parts: StoryPart[] };

/** A stretch of a condition, in the order written. */
export type StoryPart =
	| { kind: "text"; text: string }
	/** `NOT`: what follows it does not hold. */
	| { kind: "not" }
	/** `( … )` holding AND or OR. */
	| { kind: "group"; expr: StoryExpr }
	/** `&&interface(element)`: an element of an interface's definition. */
	| {
			kind: "element";
			interface: string;
			element: string;
			qualifier?: string;
	  }
	/** `&type(id)`: an entity. */
	| { kind: "reference"; type: string; id: string; qualifier?: string };

/** How many times a scenario's test runs: once for every combination of
 * the alternatives its `given` and its `when`s offer. An OR in a `then`
 * is one check, not a branch. */
export function storyRuns(scenario: StoryScenario): number {
	return scenario.acts.reduce(
		(runs, act) => runs * branches(act.when),
		branches(scenario.given),
	);
}

function branches(expr: StoryExpr): number {
	if (expr.kind === "or") {
		return expr.items.reduce((sum, item) => sum + branches(item), 0);
	}
	if (expr.kind === "and") {
		return expr.items.reduce((product, item) => product * branches(item), 1);
	}
	let count = 1;
	expr.parts.forEach((part, index) => {
		// A group NOT applies to is one state: none of its alternatives.
		if (part.kind === "group" && expr.parts[index - 1]?.kind !== "not") {
			count *= branches(part.expr);
		}
	});
	return count;
}

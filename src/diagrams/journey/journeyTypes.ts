import type { DiagramAST } from "../../types.ts";

// ─── AST types ────────────────────────────────────────────────────────────────

export type JourneyDiagramAST = DiagramAST & {
	type: "journey";
	/** The sections in source order. Tasks written before the first
	 * `section` are in a section with no name, which comes first. */
	sections: JourneySection[];
};

export type JourneySection = {
	/** As displayed: entity codes decoded, line breaks as `\n`. */
	name?: string;
	tasks: JourneyTask[];
};

export type JourneyTask = {
	/** As displayed: entity codes decoded, line breaks as `\n`. */
	name: string;
	/** How the task goes for the people in it, from 1 (worst) to 5 (best). */
	score: number;
	/** Who takes part, by name, in the order written. */
	actors: string[];
};

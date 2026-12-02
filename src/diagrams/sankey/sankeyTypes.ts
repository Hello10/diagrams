import type { DiagramAST } from "../../types.ts";

/** One row of the CSV: `value` flows from the node named `source` to the
 * node named `target`. A node is whatever a link names; nothing else
 * declares one. */
export type SankeyLink = {
	source: string;
	target: string;
	value: number;
};

/** A Sankey diagram: its links, in the order written. The nodes are the
 * names the links hold, in the order they first appear. */
export type SankeyAST = DiagramAST & {
	type: "sankey";
	links: SankeyLink[];
};

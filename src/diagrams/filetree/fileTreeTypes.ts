import type { DiagramAST } from "../../types.ts";

// ─── AST types ────────────────────────────────────────────────────────────────

export type FileTreeAST = DiagramAST & {
	type: "filetree";
	/** The entries at the top of the tree, in source order. */
	entries: FileTreeEntry[];
};

export type FileTreeEntry = {
	/** As written: a name or a path of several. One that ends in `/` is a
	 * directory. */
	name: string;
	/** What the entry is, drawn beside it. */
	description?: string;
	/** What a directory holds, in source order. */
	children: FileTreeEntry[];
};

/** True when an entry is a directory: its name ends in `/`. */
export function isDirectory(entry: FileTreeEntry): boolean {
	return entry.name.endsWith("/");
}

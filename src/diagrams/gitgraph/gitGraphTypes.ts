import type { DiagramAST } from "../../types.ts";

/**
 * A Mermaid git graph: a program of git commands, in the order written.
 * Which commit each statement makes, on which branch and with which
 * parents, is worked out from the statements by `buildGitGraph`.
 *
 * Its `title` comes from a `title` statement, or from front matter.
 *
 * Strings are held as Mermaid reads them: without their quotes, and with
 * each backslash escape as the character it stands for.
 */
export type GitGraphAST = DiagramAST & {
	type: "gitGraph";
	/** `LR:`, `TB:`, or `BT:` after `gitGraph`: the way the commits run.
	 * Left to right unless the header says. */
	direction: GitGraphDirection;
	statements: GitStatement[];
};

export type GitGraphDirection = "LR" | "TB" | "BT";

export const GIT_GRAPH_DIRECTIONS: readonly GitGraphDirection[] = [
	"LR",
	"TB",
	"BT",
];

/** What `type:` gives a commit or a merge. */
export type CommitType = "NORMAL" | "REVERSE" | "HIGHLIGHT";

export const COMMIT_TYPES: readonly CommitType[] = [
	"NORMAL",
	"REVERSE",
	"HIGHLIGHT",
];

export type GitStatement =
	| CommitStatement
	| BranchStatement
	| CheckoutStatement
	| MergeStatement
	| CherryPickStatement;

/** `commit`: a new commit on the current branch. */
export type CommitStatement = {
	kind: "commit";
	/** `id: "…"`. A commit with none gets one from its place in the
	 * sequence. */
	id?: string;
	/** `msg: "…"`, or a string with no key. */
	message?: string;
	/** Each `tag: "…"`, in order. */
	tags?: string[];
	/** `type: …`; `NORMAL` when unset. */
	type?: CommitType;
};

/** `branch name`: a new branch at the current commit, made the current
 * branch. */
export type BranchStatement = {
	kind: "branch";
	name: string;
	/** `order: n`: where its lane goes among the others. */
	order?: number;
};

/** `checkout name` or `switch name`: makes an existing branch the current
 * one. */
export type CheckoutStatement = {
	kind: "checkout";
	branch: string;
};

/** `merge name`: a merge commit on the current branch, joining it with
 * the head of the named branch. */
export type MergeStatement = {
	kind: "merge";
	branch: string;
	/** `id: "…"`. A merge with one has it drawn; a merge with none has no
	 * label. */
	id?: string;
	tags?: string[];
	/** `type: …`: draws the merge as a commit of that type in place of the
	 * merge symbol. */
	type?: CommitType;
};

/** `cherry-pick id: "…"`: a commit on the current branch that copies the
 * commit with that id from another branch. */
export type CherryPickStatement = {
	kind: "cherry-pick";
	/** The commit picked. */
	id?: string;
	/** `tag: "…"`. With none, the commit is tagged `cherry-pick:<id>`; a
	 * single empty tag leaves it bare. */
	tags?: string[];
	/** `parent: "…"`: which parent of a picked merge commit the pick
	 * follows. A merge commit cannot be picked without it. */
	parent?: string;
};

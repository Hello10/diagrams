import type {
	CherryPickStatement,
	CommitType,
	GitGraphAST,
	MergeStatement,
} from "./gitGraphTypes.ts";

/**
 * The commit graph a git graph's statements make: the one place it is
 * worked out. The parser reports its `problems`; the renderer draws its
 * `branches` and `commits`.
 *
 * It follows Mermaid 12.4.0's `gitGraphAst.ts` statement by statement. A
 * statement Mermaid refuses is a problem here and makes nothing; the
 * statements after it run all the same.
 */

/** The branch a git graph starts on. */
export const MAIN_BRANCH = "main";

/** How a commit is drawn: its `type:`, or the symbol of the statement
 * that made it. */
export type CommitSymbol = CommitType | "MERGE" | "CHERRY_PICK";

export type GitCommit = {
	/** The id written, or the one its place in the sequence gives it. */
	id: string;
	/** Its place among the commits, from 0. */
	seq: number;
	/** The branch it was made on. */
	branch: string;
	/** The statement that made it. */
	made: "commit" | "merge" | "cherry-pick";
	symbol: CommitSymbol;
	/** The ids of the commits it follows. The first is the head of its
	 * branch before it; a merge's second is the head it merged, and a
	 * cherry-pick's second is the commit it picked. A branch's first commit
	 * in a graph with none before it has no parents. */
	parents: string[];
	/** The id as drawn beside the commit. A merge with no id of its own
	 * and a cherry-pick have none. */
	label?: string;
	tags: string[];
	/** `msg:`, for a commit that has one. */
	message?: string;
};

export type GitBranch = {
	name: string;
	/** `order:`, or 0: lanes run in this order, and in the order the
	 * branches were made where it is the same. */
	order: number;
};

/** Something wrong with one statement. */
export type GitProblem = {
	/** The statement's index in the AST. */
	statement: number;
	message: string;
	severity: "error" | "warning";
};

export type GitGraph = {
	/** Every branch, in lane order. */
	branches: GitBranch[];
	/** Every commit, in sequence. */
	commits: GitCommit[];
	problems: GitProblem[];
};

/** The id of a commit written without one: seven hex digits, as a git
 * short hash reads, that depend on its place in the sequence alone. An
 * odd multiplier modulo 2^28 gives every place its own. */
export function sequenceId(seq: number): string {
	const mixed = Math.imul(seq + 1, 0x9e3779b1) & 0xfffffff;
	return mixed.toString(16).padStart(7, "0");
}

export function buildGitGraph(ast: GitGraphAST): GitGraph {
	/** Commits by id. A `commit` that reuses an id replaces the earlier
	 * commit, as in Mermaid. */
	const commits = new Map<string, GitCommit>();
	/** Each branch's head: a commit id, or null before its first commit. */
	const heads = new Map<string, string | null>([[MAIN_BRANCH, null]]);
	const branches: GitBranch[] = [{ name: MAIN_BRANCH, order: 0 }];
	const problems: GitProblem[] = [];
	let current = MAIN_BRANCH;
	let seq = 0;

	const headOf = (branch: string): GitCommit | undefined => {
		const id = heads.get(branch);
		return id == null ? undefined : commits.get(id);
	};
	const add = (
		commit: Omit<GitCommit, "seq" | "branch" | "tags"> & { tags?: string[] },
	): void => {
		commits.set(commit.id, {
			...commit,
			seq,
			branch: current,
			tags: (commit.tags ?? []).filter(Boolean),
		});
		heads.set(current, commit.id);
		seq += 1;
	};

	/** Why `merge` cannot run: each of the reasons Mermaid gives. */
	const mergeProblem = (statement: MergeStatement): string | undefined => {
		const other = statement.branch;
		const ours = headOf(current);
		const theirs = headOf(other);
		if (current === other) return `Cannot merge ${other} into itself.`;
		if (ours && theirs && ours.branch === other) {
			return `Cannot merge ${other} into ${current}: the head of ${current} is a commit made on ${other}.`;
		}
		if (!ours) return `Cannot merge into ${current}: it has no commits.`;
		if (!heads.has(other)) return `Branch "${other}" does not exist.`;
		if (!theirs) return `Cannot merge ${other}: it has no commits.`;
		if (ours === theirs) {
			return `Cannot merge ${other} into ${current}: both have the same head.`;
		}
		if (statement.id && commits.has(statement.id)) {
			return `A commit with the id "${statement.id}" already exists: a merge needs an id of its own.`;
		}
		return undefined;
	};

	/** Why `cherry-pick` cannot run, in the order Mermaid checks. */
	const cherryPickProblem = (
		statement: CherryPickStatement,
	): string | undefined => {
		const source = statement.id ? commits.get(statement.id) : undefined;
		if (!source) {
			return statement.id
				? `No commit has the id "${statement.id}".`
				: 'cherry-pick needs the commit to pick: id: "…".';
		}
		if (statement.parent && !source.parents.includes(statement.parent)) {
			return `"${statement.parent}" is not a parent of the commit "${source.id}".`;
		}
		if (source.made === "merge" && !statement.parent) {
			return `"${source.id}" is a merge commit: say which of its parents the pick follows with parent: "…".`;
		}
		if (source.branch === current) {
			return `The commit "${source.id}" is already on ${current}.`;
		}
		if (!headOf(current)) {
			return `Cannot cherry-pick onto ${current}: it has no commits.`;
		}
		return undefined;
	};

	for (const [index, statement] of ast.statements.entries()) {
		const refuse = (message: string, severity: GitProblem["severity"]) => {
			problems.push({ statement: index, message, severity });
		};
		const head = headOf(current);
		switch (statement.kind) {
			case "commit": {
				const id = statement.id || sequenceId(seq);
				if (commits.has(id)) {
					refuse(
						`A commit with the id "${id}" already exists: this one takes its place.`,
						"warning",
					);
				}
				add({
					id,
					made: "commit",
					symbol: statement.type ?? "NORMAL",
					parents: head ? [head.id] : [],
					label: id,
					tags: statement.tags,
					message: statement.message || undefined,
				});
				break;
			}
			case "branch":
				if (heads.has(statement.name)) {
					refuse(
						`Branch "${statement.name}" already exists: use checkout ${statement.name}, or another name.`,
						"error",
					);
					break;
				}
				heads.set(statement.name, head ? head.id : null);
				branches.push({ name: statement.name, order: statement.order ?? 0 });
				current = statement.name;
				break;
			case "checkout":
				if (!heads.has(statement.branch)) {
					refuse(
						`Branch "${statement.branch}" does not exist: make it with branch ${statement.branch}.`,
						"error",
					);
					break;
				}
				current = statement.branch;
				break;
			case "merge": {
				const problem = mergeProblem(statement);
				const theirs = headOf(statement.branch);
				if (problem || !head || !theirs) {
					if (problem) refuse(problem, "error");
					break;
				}
				add({
					id: statement.id || sequenceId(seq),
					made: "merge",
					symbol: statement.type ?? "MERGE",
					parents: [head.id, theirs.id],
					label: statement.id || undefined,
					tags: statement.tags,
				});
				break;
			}
			case "cherry-pick": {
				const problem = cherryPickProblem(statement);
				const source = statement.id ? commits.get(statement.id) : undefined;
				if (problem || !head || !source) {
					if (problem) refuse(problem, "error");
					break;
				}
				const picked =
					source.made === "merge"
						? `cherry-pick:${source.id}|parent:${statement.parent}`
						: `cherry-pick:${source.id}`;
				add({
					id: sequenceId(seq),
					made: "cherry-pick",
					symbol: "CHERRY_PICK",
					parents: [head.id, source.id],
					tags: statement.tags?.length ? statement.tags : [picked],
				});
				break;
			}
		}
	}

	return {
		// The sort is stable: branches of one order stay as they were made.
		branches: branches.sort((a, b) => a.order - b.order),
		commits: [...commits.values()].sort((a, b) => a.seq - b.seq),
		problems,
	};
}

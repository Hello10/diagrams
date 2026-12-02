import { accessibilitySource } from "../../text.ts";
import { isBareBranchName, STRING_ESCAPES } from "./GitGraphParser.ts";
import type { GitGraphAST, GitStatement } from "./gitGraphTypes.ts";

/** Canonical source for a git graph: its statements as written, each
 * option in a fixed order, and no id but the ones the author wrote. */
export function gitGraphPlaintext(ast: GitGraphAST): string {
	const lines = [
		ast.direction === "LR" ? "gitGraph" : `gitGraph ${ast.direction}:`,
	];
	if (ast.title) lines.push(`  title ${ast.title}`);
	lines.push(...accessibilitySource(ast));
	for (const statement of ast.statements) {
		lines.push(`  ${statementSource(statement)}`);
	}
	return lines.join("\n");
}

function statementSource(statement: GitStatement): string {
	const words: string[] = [statement.kind];
	const option = (key: string, value: string | undefined) => {
		if (value !== undefined) words.push(`${key}: ${quote(value)}`);
	};
	switch (statement.kind) {
		case "commit":
			option("id", statement.id);
			option("msg", statement.message);
			break;
		case "branch":
			words.push(branchName(statement.name));
			if (statement.order !== undefined) {
				words.push(`order: ${statement.order}`);
			}
			break;
		case "checkout":
			words.push(branchName(statement.branch));
			break;
		case "merge":
			words.push(branchName(statement.branch));
			option("id", statement.id);
			break;
		case "cherry-pick":
			option("id", statement.id);
			option("parent", statement.parent);
			break;
	}
	if (statement.kind === "commit" || statement.kind === "merge") {
		if (statement.type) words.push(`type: ${statement.type}`);
	}
	if (statement.kind !== "branch" && statement.kind !== "checkout") {
		for (const tag of statement.tags ?? []) option("tag", tag);
	}
	return words.join(" ");
}

function branchName(name: string): string {
	return isBareBranchName(name) ? name : quote(name);
}

/** The letter each character is written with after a backslash, where
 * it cannot stand for itself in a string. */
const ESCAPE_LETTERS = new Map(
	Object.entries(STRING_ESCAPES).map(([letter, char]) => [char, letter]),
);

/** `text` as a string in the source. */
function quote(text: string): string {
	const written = Array.from(text, (char) => {
		if (char === "\\" || char === '"') return `\\${char}`;
		const letter = ESCAPE_LETTERS.get(char);
		return letter === undefined ? char : `\\${letter}`;
	});
	return `"${written.join("")}"`;
}

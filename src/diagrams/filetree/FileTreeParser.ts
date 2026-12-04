import { SourceParser } from "../../SourceParser.ts";
import {
	type FileTreeAST,
	type FileTreeEntry,
	isDirectory,
} from "./fileTreeTypes.ts";

/**
 * The one reader of file tree source.
 *
 * A file tree is its header, `filetree`, then one entry to a line. An
 * entry is a name, and after a `#` what the entry is. A name that ends in
 * `/` is a directory, and the entries one level further in under it are
 * what it holds. A level is two spaces or a tab. What is read goes into
 * the AST and is marked for highlighting; anything else is an error.
 */

const HEADER = /filetree(?![\w-])/y;

/** The `#` that starts a description: the first one with space before it,
 * so that a `#` inside a name stays in the name. */
const DESCRIPTION = /(?:^|[ \t])#/;

export class FileTreeParser extends SourceParser<FileTreeAST> {
	private readonly entries: FileTreeEntry[] = [];
	/** The entry last read at each level, and where its name starts. */
	private readonly open: Array<{ entry: FileTreeEntry; at: number }> = [];

	protected read(): FileTreeAST {
		this.skipBlankLines();
		this.skipSpaces();
		if (this.keyword(HEADER)) {
			this.skipSpaces();
			if (this.at < this.src.length && this.src[this.at] !== "\n") {
				this.fail(
					`Unexpected ${this.describeHere()} after filetree: the entries start on the next line.`,
					this.at,
				);
			}
		} else {
			this.fail("A file tree starts with filetree.", this.at);
		}
		this.skipLine();
		while (true) {
			this.skipBlankLines();
			if (this.at >= this.src.length) break;
			this.readEntry();
			this.skipLine();
		}
		if (this.entries.length === 0 && this.errors.length === 0) {
			this.fail("A file tree has at least one entry.", this.src.length);
		}
		return { type: "filetree", entries: this.entries };
	}

	/** One line: its level, its name, and what describes it. */
	private readEntry(): void {
		const lineStart = this.at;
		const indent = this.match(/[ \t]*/y)?.[0] ?? "";
		const spaces = indent.replaceAll("\t", "").length;
		if (spaces % 2 === 1) {
			this.fail("Indent an entry two spaces, or a tab, a level.", lineStart);
			return;
		}
		const level = indent.length - spaces + spaces / 2;
		const nameAt = this.at;
		const line = this.peekLine();
		const divider = DESCRIPTION.exec(line);
		const name = (divider ? line.slice(0, divider.index) : line).trim();
		if (!name) {
			this.fail(
				'Expected a name before "#": a description follows the entry it describes.',
				nameAt,
			);
			return;
		}
		const entry: FileTreeEntry = { name, children: [] };
		this.mark(
			nameAt,
			nameAt + name.length,
			isDirectory(entry) ? "type" : "property",
		);
		if (divider) {
			const hashAt = nameAt + divider.index + divider[0].length - 1;
			this.mark(hashAt, hashAt + 1, "operator");
			this.at = hashAt + 1;
			const description = this.labelToEndOfLine();
			if (!description) {
				this.fail('Expected a description after "#".', hashAt);
				return;
			}
			entry.description = description;
		}

		if (level > this.open.length) {
			this.fail(
				level === 1
					? `"${name}" is indented under nothing: the first entry starts its line.`
					: `"${name}" is indented ${level} levels, and the entry above it ${this.open.length - 1}: an entry sits one level under its directory.`,
				nameAt,
			);
			return;
		}
		const parent = this.open[level - 1];
		if (parent && !isDirectory(parent.entry)) {
			this.fail(
				`"${parent.entry.name}" holds "${name}", so it is a directory: end its name with "/".`,
				parent.at,
			);
		}
		(parent ? parent.entry.children : this.entries).push(entry);
		this.open.length = level;
		this.open.push({ entry, at: nameAt });
	}

	/** Lines with nothing on them, which mean nothing wherever they are. */
	private skipBlankLines(): void {
		while (this.match(/[ \t]*\n/y)) {
			// keep going
		}
		if (/^[ \t]*$/.test(this.src.slice(this.at))) this.at = this.src.length;
	}
}

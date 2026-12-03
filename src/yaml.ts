/**
 * The part of YAML a diagram's front matter is written in: keys nested by
 * indentation, lists of `- ` items, and plain or quoted values, with `#`
 * comments. Anything else YAML allows (a `{…}` or `[…]` written on one
 * line, a `|` or `>` block of text, an anchor) is left unread and reported,
 * never guessed at.
 */

export type YamlValue =
	| string
	| number
	| boolean
	| null
	| YamlValue[]
	| { [key: string]: YamlValue };

export type YamlProblem = {
	message: string;
	line: number;
	col: number;
	/** The keys that lead to what was not read. */
	path: string[];
};

export type YamlDocument = {
	value: { [key: string]: YamlValue };
	problems: YamlProblem[];
	/** Where each key was written, by its path joined with `.`. */
	where: Map<string, { line: number; col: number }>;
};

type Line = { indent: number; text: string; line: number };

const KEY =
	/^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#\-[\]{}&*!|>%@`][^:]*?|-[^\s:][^:]*?)[ \t]*:(?:[ \t]+(.*))?$/;

/** Read `text` as a mapping. `firstLine` is the line `text` starts on in
 * the source it was taken from, so a problem names its own line. */
export function readYaml(text: string, firstLine = 1): YamlDocument {
	const problems: YamlProblem[] = [];
	const where: YamlDocument["where"] = new Map();
	const lines: Line[] = [];
	text.split("\n").forEach((raw, index) => {
		const body = raw.replace(/\r$/, "");
		const content = body.trimStart();
		if (content === "" || content.startsWith("#")) return;
		lines.push({
			indent: body.length - content.length,
			text: content.trimEnd(),
			line: firstLine + index,
		});
	});

	let at = 0;
	const fail = (line: Line, message: string, path: string[]) => {
		problems.push({ message, line: line.line, col: line.indent + 1, path });
	};
	/** Pass over what is nested under a line that was not read. */
	const skipDeeper = (indent: number) => {
		while (at < lines.length && (lines[at] as Line).indent > indent) at++;
	};

	const sequence = (indent: number, path: string[]): YamlValue[] => {
		const items: YamlValue[] = [];
		while (at < lines.length) {
			const line = lines[at] as Line;
			if (line.indent !== indent || !/^-(\s|$)/.test(line.text)) break;
			at++;
			const rest = line.text.slice(1).trim();
			if (rest === "" || unread(rest) || KEY.test(rest)) {
				fail(line, "A list item is read only as a single value.", path);
				skipDeeper(indent);
				continue;
			}
			items.push(scalar(rest));
		}
		return items;
	};

	const mapping = (indent: number, path: string[]) => {
		const out: { [key: string]: YamlValue } = {};
		while (at < lines.length) {
			const line = lines[at] as Line;
			if (line.indent < indent) break;
			if (line.indent > indent) {
				fail(line, "This line is indented further than its key.", path);
				at++;
				continue;
			}
			const match = KEY.exec(line.text);
			if (!match) {
				fail(line, `Expected a key and a colon, got "${line.text}".`, path);
				at++;
				skipDeeper(indent);
				continue;
			}
			at++;
			const key = String(scalar(match[1] as string));
			const here = [...path, key];
			where.set(here.join("."), { line: line.line, col: line.indent + 1 });
			const rest = withoutComment(match[2] ?? "");
			if (rest === "") {
				const next = lines[at];
				if (next && next.indent > indent) {
					out[key] = /^-(\s|$)/.test(next.text)
						? sequence(next.indent, here)
						: mapping(next.indent, here);
					// What is left further in belongs to nothing that was read.
					skipDeeper(indent);
				} else if (
					next &&
					next.indent === indent &&
					/^-(\s|$)/.test(next.text)
				) {
					out[key] = sequence(indent, here);
				} else {
					out[key] = null;
				}
				continue;
			}
			if (unread(rest)) {
				fail(
					line,
					`"${key}" is written in a form that is not read; write it as indented keys.`,
					here,
				);
				skipDeeper(indent);
				continue;
			}
			out[key] = scalar(rest);
		}
		return out;
	};

	const base = Math.min(...lines.map((line) => line.indent), Infinity);
	const value = lines.length > 0 ? mapping(base, []) : {};
	return { value, problems, where };
}

/** Whether a value starts in a YAML form this reader leaves alone. */
function unread(text: string): boolean {
	return /^[[{|>&*!]/.test(text);
}

/** A value without the comment after it. A `#` starts a comment at the
 * start of a value or after a space, outside quotes. */
function withoutComment(text: string): string {
	const trimmed = text.trim();
	if (trimmed.startsWith("#")) return "";
	const quote = trimmed[0];
	if (quote === '"' || quote === "'") {
		const end = closingQuote(trimmed, quote);
		// A comment may follow a quoted value; anything else there keeps
		// the whole of it as plain text.
		if (end !== -1 && /^\s*(#.*)?$/.test(trimmed.slice(end + 1))) {
			return trimmed.slice(0, end + 1);
		}
	}
	const comment = trimmed.search(/\s#/);
	return comment === -1 ? trimmed : trimmed.slice(0, comment).trimEnd();
}

function closingQuote(text: string, quote: string): number {
	for (let i = 1; i < text.length; i++) {
		if (quote === '"' && text[i] === "\\") i++;
		else if (quote === "'" && text[i] === "'" && text[i + 1] === "'") i++;
		else if (text[i] === quote) return i;
	}
	return -1;
}

function scalar(written: string): string | number | boolean | null {
	const text = withoutComment(written);
	const quote = text[0];
	if (
		text.length >= 2 &&
		(quote === '"' || quote === "'") &&
		closingQuote(text, quote) === text.length - 1
	) {
		const inner = text.slice(1, -1);
		if (quote === "'") return inner.replace(/''/g, "'");
		try {
			return JSON.parse(text) as string;
		} catch {
			return inner;
		}
	}
	if (text === "" || text === "~" || text === "null") return null;
	if (text === "true") return true;
	if (text === "false") return false;
	if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/.test(text)) return Number(text);
	return text;
}

/** `text` as a YAML value: as it is where that reads back as the same
 * text, in double quotes otherwise. */
export function yamlText(text: string): string {
	const plain = !text.includes("\n") && !unread(text) && scalar(text) === text;
	return plain ? text : JSON.stringify(text);
}

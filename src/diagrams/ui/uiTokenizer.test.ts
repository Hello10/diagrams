import { tokenize } from "./uiTokenizer.ts";

/** Every token but the line structure, as `type:value`. */
const lex = (source: string) =>
	tokenize(source)
		.filter((t) => !["newline", "indent", "dedent"].includes(t.type))
		.map((t) => `${t.type}:${t.value}`);

describe("tokenize", () => {
	// ─── Basic token types ─────────────────────────────────────────────────

	test("produces identifier tokens for bare words", () => {
		expect(lex("screen Home")).toEqual([
			"identifier:screen",
			"identifier:Home",
		]);
	});

	test("produces string tokens for double-quoted values", () => {
		const tokens = tokenize('Text "Hello World"');
		const str = tokens.find((t) => t.type === "string");
		expect(str?.value).toBe("Hello World");
	});

	test("produces attribute tokens for key=value pairs", () => {
		const tokens = tokenize("Stack direction=row");
		const attr = tokens.find((t) => t.type === "attribute");
		expect(attr?.value).toBe("direction=row");
	});

	test('produces attribute tokens for key="quoted value" pairs', () => {
		const tokens = tokenize('Input placeholder="Your email"');
		const attr = tokens.find((t) => t.type === "attribute");
		expect(attr?.value).toBe("placeholder=Your email");
	});

	test("produces an arrow token for =>", () => {
		const tokens = tokenize("ready => go Search");
		const arrow = tokens.find((t) => t.type === "arrow");
		expect(arrow?.value).toBe("=>");
	});

	test("reads another notation's arrow as one arrow token, for the parser to name", () => {
		for (const arrow of ["-->", "->", "==>", "--", "---", "--->"]) {
			expect(lex(`$click ${arrow} @mine`)).toEqual([
				"identifier:$click",
				`arrow:${arrow}`,
				"hook:@mine",
			]);
		}
	});

	test("a lone - is punctuation, not an arrow", () => {
		expect(lex("#save -disabled")).toEqual([
			"hash:save",
			"identifier:-",
			"identifier:disabled",
		]);
	});

	test("produces hook tokens for @-prefixed identifiers", () => {
		const tokens = tokenize('Link "Shows" $click => @shows');
		const hook = tokens.find((t) => t.type === "hook");
		expect(hook?.value).toBe("@shows");
	});

	test("treats @scope/module paths as identifiers for use declarations", () => {
		const tokens = tokenize("use @acme/ui as UI");
		const moduleRef = tokens.find(
			(t) => t.type === "identifier" && t.value === "@acme/ui",
		);
		expect(moduleRef).toBeDefined();
	});

	test("an @ with no name after it is not a hook", () => {
		expect(lex("@ something")).toEqual(["identifier:something"]);
		expect(tokenize("Nav@{x}").some((t) => t.type === "hook")).toBe(false);
	});

	test("a list in parens directly after a name is one bracket token", () => {
		expect(lex("TicketPicker(show=show.id, qty=#qty.value)")).toEqual([
			"identifier:TicketPicker",
			"bracket:(show=show.id, qty=#qty.value)",
		]);
		expect(lex("component Card(band, size) @closed @open(picked)")).toEqual([
			"identifier:component",
			"identifier:Card",
			"bracket:(band, size)",
			"hook:@closed",
			"hook:@open",
			"bracket:(picked)",
		]);
		expect(lex("in ~band(id) $open(picked)")).toEqual([
			"identifier:in",
			"tilde:band",
			"bracket:(id)",
			"identifier:$open",
			"bracket:(picked)",
		]);
	});

	test("a paren that does not follow a name is not a token", () => {
		expect(lex('Text "x" (wide)')).toEqual([
			"identifier:Text",
			"string:x",
			"identifier:wide",
		]);
	});

	test("braces are block punctuation wherever they sit", () => {
		expect(lex('Stack{ Text "a" }')).toEqual([
			"identifier:Stack",
			"identifier:{",
			"identifier:Text",
			"string:a",
			"identifier:}",
		]);
		expect(lex("@mine => { #mine selected }")).toEqual([
			"hook:@mine",
			"arrow:=>",
			"identifier:{",
			"hash:mine",
			"identifier:selected",
			"identifier:}",
		]);
	});

	test("a word in square brackets is one bracket token, for the parser to reject", () => {
		const tokens = tokenize('Button "Go" [primary]');
		const bracket = tokens.find((t) => t.type === "bracket");
		expect(bracket?.value).toBe("[primary]");
	});

	test("produces comment tokens for %% lines", () => {
		const tokens = tokenize("%% this is a comment");
		const comment = tokens.find((t) => t.type === "comment");
		expect(comment?.value).toBe("this is a comment");
	});

	test("produces directive tokens for %%{...}%% lines", () => {
		expect(lex("%%{theme ink=#002676 accent=#FDB515}%%")).toEqual([
			"directive:%%{theme ink=#002676 accent=#FDB515}%%",
		]);
	});

	test("a title's text keeps its colon, digits, and ampersand as words", () => {
		expect(lex("title: Search & browse 2")).toEqual([
			"identifier:title",
			"identifier::",
			"identifier:Search",
			"identifier:&",
			"identifier:browse",
			"identifier:2",
		]);
	});

	// ─── Indent / dedent ───────────────────────────────────────────────────

	test("emits indent token when indent level increases", () => {
		const src = `ui\n  screen A route=/`;
		const tokens = tokenize(src);
		expect(tokens.some((t) => t.type === "indent")).toBe(true);
	});

	test("emits dedent token when indent level decreases", () => {
		const src = `ui\n  screen A route=/\nend`;
		const tokens = tokenize(src);
		expect(tokens.some((t) => t.type === "dedent")).toBe(true);
	});

	test("emits multiple dedents when jumping multiple levels", () => {
		const src = `a\n  b\n    c\nend`;
		const tokens = tokenize(src);
		const dedents = tokens.filter((t) => t.type === "dedent");
		expect(dedents.length).toBeGreaterThanOrEqual(2);
	});

	// ─── Line and column tracking ──────────────────────────────────────────

	test("records correct line numbers", () => {
		const src = `line1\nline2\nline3`;
		const tokens = tokenize(src);
		const identifiers = tokens.filter((t) => t.type === "identifier");
		expect(identifiers[0]?.line).toBe(1);
		expect(identifiers[1]?.line).toBe(2);
		expect(identifiers[2]?.line).toBe(3);
	});

	test("records indent level on tokens", () => {
		const src = `a\n  b`;
		const tokens = tokenize(src);
		const bToken = tokens.filter(
			(t) => t.type === "identifier" && t.value === "b",
		)[0];
		expect(bToken?.indentLevel).toBe(1);
	});

	// ─── Edge cases ────────────────────────────────────────────────────────

	test("handles empty string", () => {
		const tokens = tokenize("");
		expect(tokens).toEqual([]);
	});

	test("handles blank lines gracefully", () => {
		const src = `a\n\nb`;
		const tokens = tokenize(src);
		const ids = tokens.filter((t) => t.type === "identifier");
		expect(ids.map((t) => t.value)).toEqual(["a", "b"]);
	});

	test("correctly tokenizes unclosed string to end of line", () => {
		const tokens = tokenize('Text "unclosed');
		const str = tokens.find((t) => t.type === "string");
		expect(str?.value).toBe("unclosed");
	});

	test("handles $event identifiers", () => {
		const tokens = tokenize('Button "Go" $click => ~save');
		const event = tokens.find(
			(t) => t.type === "identifier" && t.value === "$click",
		);
		expect(event).toBeDefined();
	});

	test("multiple tokens on one line have correct order", () => {
		const src = 'Button "Sign in" primary $click => @busy';
		const tokens = tokenize(src).filter((t) => t.type !== "newline");
		const types = tokens.map((t) => t.type);
		expect(types).toEqual([
			"identifier",
			"string",
			"identifier",
			"identifier",
			"arrow",
			"hook",
		]);
	});

	test("handles unclosed brackets and quotes", () => {
		const result = tokenize('a [b c\nd key="val');
		expect(result).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ type: "bracket", value: "[b c" }),
				expect.objectContaining({ type: "attribute", value: "key=val" }),
			]),
		);
	});

	test("a run of digits is a word", () => {
		expect(lex('0 => Text "None"')).toEqual([
			"identifier:0",
			"arrow:=>",
			"identifier:Text",
			"string:None",
		]);
	});

	test("tokenizes the ui arrow, io sigil, and a mode followed by parens", () => {
		const tokens = tokenize('Button "Go" $click => ~signIn');
		expect(tokens.map((t) => `${t.type}:${t.value}`)).toEqual([
			"identifier:Button",
			"string:Go",
			"identifier:$click",
			"arrow:=>",
			"tilde:signIn",
			"newline:",
		]);
		const cond = tokenize("~band.loading => @playing(picked)");
		expect(cond.map((t) => `${t.type}:${t.value}`)).toEqual([
			"tilde:band.loading",
			"arrow:=>",
			"hook:@playing",
			"bracket:(picked)",
			"newline:",
		]);
	});

	test("an unquoted attribute value keeps a call with spaces in it", () => {
		const tokens = tokenize("screen Home layout=Shell(current=Home, x=1) @a");
		const values = tokens.map((t) => `${t.type}:${t.value}`);
		expect(values).toContain("attribute:layout=Shell(current=Home, x=1)");
		expect(values).toContain("hook:@a");
	});

	test("unquoted attribute values stop at ; and }", () => {
		expect(lex("@a => { #query value=query.value; #results hidden }")).toEqual([
			"hook:@a",
			"arrow:=>",
			"identifier:{",
			"hash:query",
			"attribute:value=query.value",
			"identifier:;",
			"hash:results",
			"identifier:hidden",
			"identifier:}",
		]);
	});
});

describe("token end positions", () => {
	const ends = (source: string, type: string) =>
		tokenize(source)
			.filter((t) => t.type === type)
			.map((t) => source.slice(t.col - 1, t.endCol - 1));

	test("each token's range is its source text, not its stripped value", () => {
		expect(ends('Text "hi there"', "string")).toEqual(['"hi there"']);
		expect(ends('Text "unclosed', "string")).toEqual(['"unclosed']);
		expect(ends("%% a note  ", "comment")).toEqual(["%% a note"]);
		expect(ends("%%{theme ink=#fff}%%", "directive")).toEqual([
			"%%{theme ink=#fff}%%",
		]);
		expect(ends('a placeholder="x y" b=c', "attribute")).toEqual([
			'placeholder="x y"',
			"b=c",
		]);
		expect(ends("Input #query", "hash")).toEqual(["#query"]);
		expect(ends("in ~band.error", "tilde")).toEqual(["~band.error"]);
		expect(ends("$click --> @mine", "arrow")).toEqual(["-->"]);
		expect(ends("Card(band) $open(picked)", "bracket")).toEqual([
			"(band)",
			"(picked)",
		]);
	});
});

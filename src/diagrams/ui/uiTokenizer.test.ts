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

	test("a sigil with no name after it is not a token of the language", () => {
		expect(lex("@ something")).toEqual(["unknown:@", "identifier:something"]);
		expect(lex("# ~")).toEqual(["unknown:#", "unknown:~"]);
		expect(tokenize("Nav@{x}").some((t) => t.type === "hook")).toBe(false);
	});

	test("a list directly after a name is its parens, its items, and its commas", () => {
		expect(lex("TicketPicker(show=show.id, qty=#qty.value)")).toEqual([
			"identifier:TicketPicker",
			"identifier:(",
			"identifier:show",
			"identifier:=",
			"identifier:show.id",
			"identifier:,",
			"identifier:qty",
			"identifier:=",
			"hash:qty.value",
			"identifier:)",
		]);
		expect(lex("component Card(band, size) @closed @open(picked)")).toEqual([
			"identifier:component",
			"identifier:Card",
			"identifier:(",
			"identifier:band",
			"identifier:,",
			"identifier:size",
			"identifier:)",
			"hook:@closed",
			"hook:@open",
			"identifier:(",
			"identifier:picked",
			"identifier:)",
		]);
		expect(lex("in ~band(id) $open(picked)")).toEqual([
			"identifier:in",
			"tilde:band",
			"identifier:(",
			"identifier:id",
			"identifier:)",
			"identifier:$open",
			"identifier:(",
			"identifier:picked",
			"identifier:)",
		]);
	});

	test("in a list, quoted text is one string whatever is in it", () => {
		expect(lex('Card(title="Hello (there), you", note="a=b")')).toEqual([
			"identifier:Card",
			"identifier:(",
			"identifier:title",
			"identifier:=",
			"string:Hello (there), you",
			"identifier:,",
			"identifier:note",
			"identifier:=",
			"string:a=b",
			"identifier:)",
		]);
	});

	test("in a list, = stands alone and spaces do not matter", () => {
		expect(lex("Card( size = 1.5 ,title=Big )")).toEqual([
			"identifier:Card",
			"identifier:(",
			"identifier:size",
			"identifier:=",
			"identifier:1.5",
			"identifier:,",
			"identifier:title",
			"identifier:=",
			"identifier:Big",
			"identifier:)",
		]);
	});

	test("the list of a call follows the attribute that names it", () => {
		expect(lex('Link "Band" to=Band(id=show.band.id) selected')).toEqual([
			"identifier:Link",
			"string:Band",
			"attribute:to=Band",
			"identifier:(",
			"identifier:id",
			"identifier:=",
			"identifier:show.band.id",
			"identifier:)",
			"identifier:selected",
		]);
		expect(lex("screen Home layout=Shell(current=Home, x=1) @a")).toEqual([
			"identifier:screen",
			"identifier:Home",
			"attribute:layout=Shell",
			"identifier:(",
			"identifier:current",
			"identifier:=",
			"identifier:Home",
			"identifier:,",
			"identifier:x",
			"identifier:=",
			"identifier:1",
			"identifier:)",
			"hook:@a",
		]);
	});

	test("a character the language has no use for is unknown in a list too", () => {
		expect(lex("Card(band=x!, size=[2])")).toEqual([
			"identifier:Card",
			"identifier:(",
			"identifier:band",
			"identifier:=",
			"identifier:x",
			"unknown:!",
			"identifier:,",
			"identifier:size",
			"identifier:=",
			"unknown:[",
			"identifier:2",
			"unknown:]",
			"identifier:)",
		]);
	});

	test("a list ends with its line; a ) with no list open is unknown", () => {
		expect(lex("Card(band\nText a=b)")).toEqual([
			"identifier:Card",
			"identifier:(",
			"identifier:band",
			"identifier:Text",
			"attribute:a=b)",
		]);
		expect(lex("Card(band)) )")).toEqual([
			"identifier:Card",
			"identifier:(",
			"identifier:band",
			"identifier:)",
			"unknown:)",
			"unknown:)",
		]);
	});

	test("a paren that does not follow a name is unknown", () => {
		expect(lex('Text "x" (wide)')).toEqual([
			"identifier:Text",
			"string:x",
			"unknown:(",
			"identifier:wide",
			"unknown:)",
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

	test("a character the language has no use for is an unknown token, one per run", () => {
		expect(lex('Button "Go" [primary]')).toEqual([
			"identifier:Button",
			"string:Go",
			"unknown:[",
			"identifier:primary",
			"unknown:]",
		]);
		expect(lex("Text [[a]] & !?! b %% note")).toEqual([
			"identifier:Text",
			"unknown:[[",
			"identifier:a",
			"unknown:]]",
			"unknown:&",
			"unknown:!?!",
			"identifier:b",
			"unknown:%%",
			"identifier:note",
		]);
		expect(lex("a = b : c")).toEqual([
			"identifier:a",
			"unknown:=",
			"identifier:b",
			"unknown::",
			"identifier:c",
		]);
	});

	test("an unknown token spans its run", () => {
		const [run] = tokenize("  Text !?! x").filter((t) => t.type === "unknown");
		expect(run).toMatchObject({ value: "!?!", line: 1, col: 8, endCol: 11 });
	});

	test("a comma is punctuation", () => {
		expect(lex('use "@acme/ui" Stack, Text')).toEqual([
			"identifier:use",
			"string:@acme/ui",
			"identifier:Stack",
			"identifier:,",
			"identifier:Text",
		]);
	});

	test("a line ends at \\n or \\r\\n", () => {
		const strip = (source: string) =>
			tokenize(source).map(({ type, value, line, col }) => ({
				type,
				value,
				line,
				col,
			}));
		const lf = 'screen Home route=/ @a\n  Text "x"\n\n  Link "y" to=Home\nend';
		expect(strip(lf.replaceAll("\n", "\r\n"))).toEqual(strip(lf));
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

	test("title, accTitle, and accDescr take the rest of their line as one text token", () => {
		expect(lex("title Orders (beta) & more: 50% [live] --> {{x}}")).toEqual([
			"identifier:title",
			"text:Orders (beta) & more: 50% [live] --> {{x}}",
		]);
		expect(lex('accTitle: "Quoted" key=value #a ~b @c  ')).toEqual([
			"identifier:accTitle",
			'text:"Quoted" key=value #a ~b @c',
		]);
		expect(lex("  accDescr   :   Where the gigs are")).toEqual([
			"identifier:accDescr",
			"text:Where the gigs are",
		]);
		expect(lex("title::-)")).toEqual(["identifier:title", "text::-)"]);
	});

	test("a text line with no text is the keyword alone", () => {
		expect(lex("title")).toEqual(["identifier:title"]);
		expect(lex("title :  ")).toEqual(["identifier:title"]);
	});

	test("a word that only starts like title is an ordinary word", () => {
		expect(lex("titled Foo")).toEqual(["identifier:titled", "identifier:Foo"]);
		expect(lex("title.length => x")).toEqual([
			"identifier:title.length",
			"arrow:=>",
			"identifier:x",
		]);
		expect(lex("title=Foo")).toEqual(["attribute:title=Foo"]);
		expect(lex("Card(title) title")).toEqual([
			"identifier:Card",
			"identifier:(",
			"identifier:title",
			"identifier:)",
			"identifier:title",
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

	test("handles an unclosed list and an unclosed quote", () => {
		expect(lex('Card(band\nInput placeholder="val')).toEqual([
			"identifier:Card",
			"identifier:(",
			"identifier:band",
			"identifier:Input",
			"attribute:placeholder=val",
		]);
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
			"identifier:(",
			"identifier:picked",
			"identifier:)",
			"newline:",
		]);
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
		expect(ends('Card(band, title="a b")', "identifier")).toEqual([
			"Card",
			"(",
			"band",
			",",
			"title",
			"=",
			")",
		]);
		expect(ends("  title:  Sign-in flow  ", "text")).toEqual(["Sign-in flow"]);
		expect(ends('Text "x" !?! y', "unknown")).toEqual(["!?!"]);
	});
});

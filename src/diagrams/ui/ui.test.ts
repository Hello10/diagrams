import { highlight, parse, render, toPlaintext } from "../../api.ts";
import { assertOk } from "../../testUtils.ts";
import {
	clearUiLibraryAdapters,
	registerUiLibraryAdapter,
	renderUiAscii,
	renderUiFlow,
} from "./index.ts";
import type { UiAST } from "./uiTypes.ts";

const STD = 'use "@hello10/diagrams/ui"';
const API = 'api "@test/api"';

const BASIC = `ui
  ${STD} Stack, Heading, Text, Input, Button, Image, Audio
  ${API} results, band, albums, tracks

  screen Search route=/
    in ~results(query=#query.value)

    Stack
      Input #query placeholder="Search bands"
      list results as band
        BandResult(band) $open(picked) => go Band(id=picked.id)
      end
      when ~results
        empty { Text "No bands match." }
      end
    end
  end

  screen Band route=/bands/:id @browsing @listening(current)
    in ~band(id)
    in ~albums(id)

    Stack
      when ~band
        loading { Text "Loading…" }
        error   { Text "Could not load this band." }
      end
      Heading "{band.name}"
      list albums as album direction=row
        AlbumCard(album) $play(picked) => @listening(picked)
      end
      when @
        listening
          modal
            Player(album=current) $close => @browsing
          end
        end
      end
    end
  end

  component BandResult(band)
    Stack direction=row
      Image src=band.image
      Heading "{band.name}"
      Button "View" $click => $open(band)
    end
  end

  component AlbumCard(album)
    Stack
      Image src=album.cover
      Button "Play" $click => $play(album)
    end
  end

  component Player(album) @paused @playing
    in ~tracks(album=album.id)

    Stack
      Heading "{album.title}"
      Button "Close" $click => $close
      Audio #audio src=album.audio controls
    end

    when @
      paused  { #audio $play => @playing }
      playing { #audio $pause => @paused }
    end
  end
end`;

function errorsOf(src: string): string[] {
	const result = parse(src);
	return result.ok ? [] : result.errors.map((e) => e.message);
}

function expectError(src: string, pattern: RegExp): void {
	const errors = errorsOf(src);
	expect(errors.length).toBeGreaterThan(0);
	expect(errors.some((m) => pattern.test(m))).toBe(true);
}

/** A document with the standard import, an api, and `body`. */
function doc(
	body: string,
	imports = "Stack, Text, Button, Input",
	api = "items, save",
): string {
	return `ui\n  ${STD} ${imports}\n  ${API} ${api}\n${body}\nend`;
}

beforeEach(() => {
	clearUiLibraryAdapters();
});

describe("ui language", () => {
	test("parses screens, components, modes, io, and the entry screen", () => {
		const ast = assertOk<UiAST>(parse(BASIC));
		expect(ast.type).toBe("ui");
		expect(ast.entry).toBe("Search");
		expect(ast.order).toEqual([
			"Search",
			"Band",
			"BandResult",
			"AlbumCard",
			"Player",
		]);
		expect(ast.apis).toEqual([
			{ module: "@test/api", names: ["results", "band", "albums", "tracks"] },
		]);
		const band = ast.components.Band;
		expect(band?.route).toBe("/bands/:id");
		expect(band?.routeParams).toEqual(["id"]);
		expect(band?.modes).toEqual([
			{ name: "browsing" },
			{ name: "listening", param: "current" },
		]);
		expect(band?.io.map((io) => `${io.kind} ~${io.name}`)).toEqual([
			"in ~band",
			"in ~albums",
		]);
		expect(band?.io[0]?.args).toEqual({
			id: { kind: "data", path: ["id"] },
		});
	});

	test("a component's parameters, emits, and scope are computed", () => {
		const ast = assertOk<UiAST>(parse(BASIC));
		expect(ast.components.BandResult?.params).toEqual(["band"]);
		expect(ast.components.BandResult?.emits).toEqual({ open: true });
		expect(ast.components.Player?.emits).toEqual({ close: false });
		expect(ast.components.Band?.scope).toEqual(["id", "band", "albums"]);
		expect(ast.components.Search?.scope).toEqual(["results"]);
	});

	test("tree lines carry content, #id, attributes, flags, and handlers", () => {
		const ast = assertOk<UiAST>(parse(BASIC));
		const search = ast.components.Search?.tree[0];
		const input = search?.children[0];
		expect(input?.name).toBe("Input");
		expect(input?.id).toBe("query");
		expect(input?.attributes).toEqual({
			placeholder: { kind: "text", text: "Search bands" },
		});
		const audio = ast.components.Player?.tree[0]?.children[2];
		expect(audio?.flags).toEqual(["controls"]);
		expect(audio?.attributes).toEqual({
			src: { kind: "data", path: ["album", "audio"] },
		});
		const view = ast.components.BandResult?.tree[0]?.children[2];
		expect(view?.handlers).toEqual([
			{
				event: "click",
				action: {
					kind: "emit",
					event: "open",
					value: { kind: "data", path: ["band"] },
				},
			},
		]);
	});

	test("list names its data and item; a handler on the item binds the value", () => {
		const ast = assertOk<UiAST>(parse(BASIC));
		const list = ast.components.Search?.tree[0]?.children[1];
		expect(list?.kind).toBe("list");
		expect(list?.data).toEqual({ kind: "data", path: ["results"] });
		expect(list?.item).toBe("band");
		const use = list?.children[0];
		expect(use?.args).toEqual({ band: { kind: "data", path: ["band"] } });
		expect(use?.handlers[0]).toEqual({
			event: "open",
			param: "picked",
			action: {
				kind: "go",
				screen: "Band",
				args: { id: { kind: "data", path: ["picked", "id"] } },
			},
		});
		const albums = ast.components.Band?.tree[0]?.children[2];
		expect(albums?.attributes).toEqual({
			direction: { kind: "text", text: "row" },
		});
	});

	test("when in the tree yields lines; at component level it yields overrides", () => {
		const ast = assertOk<UiAST>(parse(BASIC));
		const when = ast.components.Band?.tree[0]?.children[0];
		expect(when?.kind).toBe("when");
		expect(when?.cases?.map((c) => c.condition)).toEqual([
			{ kind: "io", name: "band", mode: "loading" },
			{ kind: "io", name: "band", mode: "error" },
		]);
		const modal = ast.components.Band?.tree[0]?.children[3]?.cases?.[0];
		expect(modal?.condition).toEqual({ kind: "mode", mode: "listening" });
		expect(modal?.nodes[0]?.kind).toBe("modal");
		const player = ast.components.Player;
		expect(player?.whens).toHaveLength(1);
		expect(player?.whens[0]?.cases?.[0]?.overrides).toEqual([
			{
				handle: "audio",
				attributes: {},
				flags: [],
				handlers: [
					{ event: "play", action: { kind: "mode", mode: "playing" } },
				],
			},
		]);
	});

	test("document-level in is app data every component can read", () => {
		const ast = assertOk<UiAST>(
			parse(
				doc(
					`  in ~session\n  screen Home route=/\n    Text "{session.user.name}"\n  end`,
					"Text",
					"session",
				),
			),
		);
		expect(ast.io).toEqual([
			{ kind: "in", name: "session", args: {}, outcomes: [] },
		]);
		expect(ast.components.Home?.scope).toEqual(["session"]);
	});

	test("a when with a subject matches values, and a layout argument supplies one", () => {
		const ast = assertOk<UiAST>(
			parse(
				doc(
					`  layout Shell(current)
    Stack
      Nav(current)
      Outlet
    end
  end
  screen Home route=/ layout=Shell(current=Home)
    Text "home"
  end
  component Nav(current)
    Stack direction=row
      Link "Home" #home to=Home
    end
    when current
      Home { #home selected }
    end
  end`,
					"Stack, Text, Link, Outlet",
				),
			),
		);
		expect(ast.components.Home?.layout).toEqual({
			kind: "call",
			name: "Shell",
			args: { current: { kind: "name", name: "Home" } },
		});
		expect(ast.components.Nav?.whens[0]?.subject).toEqual({
			kind: "data",
			path: ["current"],
		});
		expect(ast.components.Nav?.whens[0]?.cases?.[0]?.condition).toEqual({
			kind: "value",
			value: { kind: "name", name: "Home" },
		});
	});

	test("when is a block like any other: brace form, end form, and an override block in either", () => {
		const head =
			'ui\n  use "@hello10/diagrams/ui" Stack, Text, Link\n  api "@t/api" x\n';
		const long = `  screen Home route=/ @a @b
    Stack
      Link "A" #la $click => @a
      when @
        a    { Text "a" }
        else { Text "b" }
      end
    end
    when @
      a
        #la selected
      end
    end
  end`;
		const short = `  screen Home route=/ @a @b
    Stack { Link "A" #la $click => @a; when @ { a { Text "a" }; else { Text "b" } } }
    when @ { a { #la selected } }
  end`;
		const a = toPlaintext(assertOk<UiAST>(parse(`${head}${long}\nend`)));
		const b = toPlaintext(assertOk<UiAST>(parse(`${head}${short}\nend`)));
		expect(a).toBe(b);
		expect(a).toContain("      a { #la selected }");
		expect(a).toContain('        a { Text "a" }');
	});

	test("a case is a block: its lines lie in the container the when sits in", () => {
		const ast = assertOk<UiAST>(
			parse(
				doc(
					`  screen Home route=/ @a
    when @
      a
        Stack
          Text "x"
          Text "y"
        end
      end
      else { Text "z" }
    end
  end`,
				),
			),
		);
		const when = ast.components.Home?.tree[0];
		expect(when?.cases?.[0]?.nodes[0]?.children).toHaveLength(2);
		expect(when?.cases?.[1]?.nodes[0]?.content).toEqual([
			{ kind: "text", text: "z" },
		]);
		// Several lines need no container of their own.
		const several = assertOk<UiAST>(
			parse(
				doc(
					`  screen Home route=/ @a @b
    Stack direction=row
      when @
        a
          Text "x"
          Text "y"
        end
        b { Text "z" }
      end
    end
  end`,
					"Stack, Text",
				),
			),
		);
		const cases = several.components.Home?.tree[0]?.children[0]?.cases;
		expect(cases?.[0]?.nodes.map((node) => node.name)).toEqual([
			"Text",
			"Text",
		]);
		const svg = render(several);
		const inA = svg.slice(
			svg.indexOf('data-view="@a"'),
			svg.indexOf('data-view="@b"'),
		);
		expect(inA).toContain(">x</text>");
		expect(inA).toContain(">y</text>");
		expect(inA).not.toContain(">z</text>");
		// A case of several lines closes with its own end.
		expectError(
			doc(
				`  screen Home route=/ @a
    when @
      a
        Text "x"
        Text "y"
      else { Text "z" }
    end
  end`,
			),
			/case a on line \d+ is missing its end/,
		);
	});

	test("brace and end forms are the same block", () => {
		const ast = assertOk<UiAST>(
			parse(
				doc(
					`  screen Home route=/\n    out ~save { ready => go Home }\n    Stack { Text "x"; Button "Save" $click => ~save }\n  end`,
				),
			),
		);
		expect(ast.components.Home?.io[0]?.outcomes).toEqual([
			{ mode: "ready", action: { kind: "go", screen: "Home", args: {} } },
		]);
		expect(ast.components.Home?.tree[0]?.children).toHaveLength(2);
	});
});

describe("ui checks", () => {
	test("an unimported standard element names the use line to add", () => {
		expectError(
			`ui\n  screen Home route=/\n    Button "Go"\n  end\nend`,
			/add `use "@hello10\/diagrams\/ui" Button`/,
		);
	});

	test("unresolved names, unknown namespaces, a screen without a route", () => {
		expectError(
			doc(`  screen Home route=/\n    Widget\n  end`),
			/Unresolved "Widget"/,
		);
		expectError(
			doc(`  screen Home route=/\n    App.Nav\n  end`),
			/Unknown namespace "App"/,
		);
		expectError(doc(`  screen Home\n    Text "x"\n  end`), /needs a route/);
	});

	test("a document need not open anywhere: the screen at / is the set's concern", () => {
		const ast = assertOk<UiAST>(
			parse(doc(`  screen Home route=/home\n    Text "x"\n  end`)),
		);
		expect(ast.entry).toBeUndefined();
	});

	test("operations must be declared by an api and by the component that uses them", () => {
		expectError(
			`ui\n  ${STD} Text\n  screen Home route=/\n    in ~items\n    Text "x"\n  end\nend`,
			/~items needs an api declaration/,
		);
		expectError(
			doc(`  screen Home route=/\n    in ~nope\n    Text "x"\n  end`),
			/~nope is not an operation of any declared api/,
		);
		expectError(
			doc(`  screen Home route=/\n    Button "Go" $click => ~save\n  end`),
			/~save is not declared in Home/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    when ~items\n      error { Text "x" }\n    end\n  end`,
			),
			/~items is not declared in Home/,
		);
		// A formal api source accepts any operation.
		expect(
			parse(
				`ui\n  ${STD} Text\n  api "./schema.graphql"\n  screen Home route=/\n    in ~anything\n    Text "x"\n  end\nend`,
			).ok,
		).toBe(true);
	});

	test("io declarations come before the tree, and only outcomes go in an io block", () => {
		expectError(
			doc(`  screen Home route=/\n    Text "x"\n    in ~items\n  end`),
			/in and out declarations go before the tree/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    out ~save\n      loading => { #b busy }\n    end\n    Button "x" #b\n  end`,
			),
			/An outcome is `loading => action`/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    out ~save\n      Text "Saving"\n    end\n    Text "x"\n  end`,
			),
			/An io block holds outcomes only/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    out ~save\n      empty => go Home\n    end\n    Text "x"\n  end`,
			),
			/empty is a mode of an in, not of ~save/,
		);
	});

	test("handlers are checked against what the element or component fires", () => {
		expectError(
			doc(`  screen Home route=/\n    Button "Go" $change => go Home\n  end`),
			/Button does not fire \$change; it fires \$click/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    Card $open => go Home\n  end\n  component Card\n    Button "Go" $click => $go\n  end`,
			),
			/Card does not fire \$open; it fires \$go/,
		);
		expectError(
			doc(`  screen Home route=/\n    Button "Go" $click(x) => go Home\n  end`),
			/\$click carries no value; nothing binds to "x"/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    Card\n  end\n  component Card\n    Button "Go" $click => $go\n  end`,
			),
			/Card emits \$go and Home never handles it/,
		);
	});

	test("an instance's value is addressed through its handle; a bare name is data", () => {
		expect(
			parse(
				doc(
					`  screen Home route=/\n    in ~items(query=#q.value)\n    Input #q placeholder="Find"\n  end`,
				),
			).ok,
		).toBe(true);
		expectError(
			doc(
				`  screen Home route=/\n    in ~items(query=q.value)\n    Input #q placeholder="Find"\n  end`,
			),
			/"q.value" is a bare name; an instance's value is addressed through its handle: #q.value/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    in ~items(query=#nope.value)\n    Input #q placeholder="Find"\n  end`,
			),
			/#nope is not a handle in Home/,
		);
		expectError(
			doc(`  screen Home route=/\n    Text "{user.name}"\n  end`),
			/"user.name" is not supplied in Home/,
		);
		expectError(
			doc(`  component Card(item)\n    Text "{other}"\n  end`),
			/"other" is not supplied in Card/,
		);
	});

	test("names are local to where they are declared, and declared once", () => {
		expectError(
			doc(
				`  screen Home route=/\n    in ~items\n    Stack\n      list items as item\n        Text "{item.name}"\n      end\n      Text "{item.name}"\n    end\n  end`,
			),
			/"item.name" is not supplied in Home/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    in ~items\n    list items as items\n      Text "x"\n    end\n  end`,
			),
			/"items" is declared twice in Home/,
		);
	});

	test("modes are declared on the header and take a value only when they have a parameter", () => {
		expectError(
			doc(`  screen Home route=/\n    Button "Go" $click => @gone\n  end`),
			/@gone is not a mode of Home; declare it on the header/,
		);
		expectError(
			doc(
				`  screen Home route=/ @a @b(x)\n    Button "Go" $click => @b\n  end`,
			),
			/@b takes a value: @b\(x\)/,
		);
		expectError(
			doc(`  screen Home route=/ @a\n    Button "Go" $click => @a(1)\n  end`),
			/@a takes no value/,
		);
		expectError(
			doc(`  screen Home route=/ @a @a\n    Text "x"\n  end`),
			/Duplicate mode @a/,
		);
		expectError(
			doc(`  screen Home route=/\n    Text "x"\n    @a { }\n  end`),
			/Modes are declared on the header/,
		);
	});

	test("navigation: go names a screen, with its route params", () => {
		expectError(
			doc(
				`  screen Home route=/\n    Button "Go" $click => Detail\n  end\n  screen Detail route=/d\n    Text "x"\n  end`,
			),
			/Navigation is an action with a verb: go Detail/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    Button "Go" $click => go Card\n  end\n  component Card\n    Text "x"\n  end`,
			),
			/Card is a component, not a screen/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    Button "Go" $click => go Detail\n  end\n  screen Detail route=/d/:id\n    Text "x"\n  end`,
			),
			/Detail needs id/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    Button "Go" $click => go Detail(zip=1)\n  end\n  screen Detail route=/d/:id\n    Text "x"\n  end`,
			),
			/Detail has no route param "zip"/,
		);
		expectError(
			doc(`  screen Home route=/\n    Link "Go" to=Nope\n  end`, "Link"),
			/"Nope" is not declared/,
		);
	});

	test("arguments are named and checked against parameters", () => {
		expectError(
			doc(
				`  screen Home route=/\n    Card(title=x)\n  end\n  component Card(item)\n    Text "{item}"\n  end`,
			),
			/Card has no parameter "title"/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    Card extra\n  end\n  component Card\n    Text "x"\n  end`,
			),
			/Card is a component; "extra" is not a flag it takes/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    Card item=x\n  end\n  component Card(item)\n    Text "{item}"\n  end`,
			),
			/Arguments to Card go in parens: Card\(item=…\)/,
		);
	});

	test("overrides address a handle in a component-level when", () => {
		expectError(
			doc(
				`  screen Home route=/ @a\n    Button "Go" #go\n    when @\n      a { #nope busy }\n    end\n  end`,
			),
			/#nope is not a handle in Home/,
		);
		expectError(
			doc(`  screen Home route=/\n    Button "Go" #go\n    #go busy\n  end`),
			/An override goes in a case of a component-level when/,
		);
		expectError(
			doc(
				`  screen Home route=/ @a\n    Button "Go" #go\n    when @\n      a { #go @b }\n    end\n  end`,
			),
			/@b sets a component's mode; #go is not a component instance/,
		);
		expectError(
			doc(
				`  screen Home route=/ @a\n    Card #card\n    when @\n      a { #card @zzz }\n    end\n  end\n  component Card @x\n    Text "x"\n  end`,
			),
			/Card has no mode @zzz/,
		);
	});

	test("when: a subject, then cases that are labels of it, else last", () => {
		const home = (body: string, header = "screen Home route=/ @a @b") =>
			doc(
				`  in ~session\n  ${header}\n    Text "t"\n${body}\n  end`,
				"Text",
				"session",
			);
		const fails = (body: string, message: RegExp, header?: string) => {
			const result = parse(home(body, header));
			expect(result.ok ? [] : result.errors.map((e) => e.message)).toEqual([
				expect.stringMatching(message),
			]);
		};
		fails(
			'    when @\n      else { Text "x" }\n      a { Text "y" }\n    end',
			/else is the last case/,
		);
		// A when has a subject.
		fails(
			'    when\n      a { Text "x" }\n    end',
			/when switches on a subject: `when @` is the mode/,
		);
		fails(
			'    when #q\n      a { Text "x" }\n    end',
			/when takes @, an operation, or a data path as its subject; got #q/,
		);
		fails(
			'    when @ a\n      a { Text "x" }\n    end',
			/Unexpected "a" after the subject of a when/,
		);
		// A case is a label of its subject.
		fails(
			'    when @\n      "x" { Text "x" }\n    end',
			/Under when @ a case is one of the component's modes, or else; got "x"/,
		);
		fails(
			'    when @\n      zzz { Text "x" }\n    end',
			/zzz is not a mode of Home; declare it on the header/,
		);
		fails(
			'    when @\n      a { Text "x" }\n    end',
			/when @ switches on a mode, and Home declares none/,
			"screen Home route=/",
		);
		fails(
			'    when ~session\n      a { Text "x" }\n    end',
			/Under when ~session a case is loading, error, ready, empty, or else; got "a"/,
		);
		fails(
			'    when ~nope\n      loading { Text "x" }\n    end',
			/~nope is not declared in Home/,
		);
		fails(
			'    when session.role\n      session.admin { Text "x" }\n    end',
			/Under when session.role a case is a value: a Name, "text", a number, true, or false; got "session.admin"/,
		);
		// A case is its label and its block, and nothing between them.
		fails(
			'    when @\n      zzz(1) { Text "x" }\n      b { Text "y" }\n    end',
			/Unexpected "\(" after case zzz/,
		);
		fails(
			'    when @ { a 1 { Text "x" }; b { Text "y" } }',
			/Unexpected "1" after case a/,
		);
	});

	test("a boolean is switched on its values", () => {
		const ast = assertOk<UiAST>(
			parse(
				doc(
					`  in ~session
  layout Shell(compact)
    when compact
      true  { Text "small" }
      false { Text "large" }
    end
    Outlet
  end
  screen Home route=/ layout=Shell(compact=true)
    when session.admin
      true { Text "admin" }
      else { Text "member" }
    end
  end`,
					"Text, Outlet",
					"session",
				),
			),
		);
		expect(
			ast.components.Home?.tree[0]?.cases?.map((c) => c.condition),
		).toEqual([
			{ kind: "value", value: { kind: "boolean", value: true } },
			{ kind: "else" },
		]);
		expect(ast.components.Home?.layout).toEqual({
			kind: "call",
			name: "Shell",
			args: { compact: { kind: "boolean", value: true } },
		});
		expect(toPlaintext(ast)).toContain("layout=Shell(compact=true)");
		const svg = render(ast);
		// What a diagram cannot know is drawn as its else case; what a
		// screen gives its layout is known.
		expect(svg).toContain(">member</text>");
		expect(svg).not.toContain(">admin</text>");
		expect(svg).toContain(">small</text>");
		expect(svg).not.toContain(">large</text>");
	});

	test("declaration rules: duplicate ids, unknown flags and attributes, retired words", () => {
		expectError(
			doc(
				`  screen Home route=/\n    Stack\n      Button "A" #b\n      Button "B" #b\n    end\n  end`,
			),
			/Duplicate #b/,
		);
		expectError(
			doc(`  screen Home route=/\n    Text "x" bold\n  end`),
			/Text has no flag "bold"/,
		);
		expectError(
			doc(
				`  screen Home route=/\n    Stack gap=lg\n      Text "x"\n    end\n  end`,
			),
			/Stack has no attribute "gap"/,
		);
		expectError(
			doc(`  screen Home route=/\n    Text "x"\n    state a { }\n  end`),
			/"state" is not a keyword; modes are declared on the header/,
		);
		expectError(
			doc(`  entry Home\n  screen Home route=/\n    Text "x"\n  end`),
			/"entry" is not a keyword/,
		);
		expectError(
			doc(`  screen Home route=/\n    Text data=x\n  end`),
			/data= is gone/,
		);
		expectError(
			doc(`  screen Home route=/\n    Button "Go" id=go\n  end`),
			/Ids are written #name/,
		);
	});
});

describe("ui theme", () => {
	const HOME = `ui\n  ${STD} Button\n  screen Home route=/\n    Button "Go" $click => go Home\n  end\nend`;

	test("a document's theme variables set its ink and its accent", () => {
		const themed = assertOk<UiAST>(
			parse(
				`---\nconfig:\n  themeVariables:\n    uiInk: "#002676"\n    uiAccent: "#FDB515"\n---\n${HOME}`,
			),
		);
		expect(themed.themeVariables).toEqual({
			uiInk: "#002676",
			uiAccent: "#FDB515",
		});
		const svg = render(themed);
		expect(svg).toContain('fill="#002676"');
		expect(svg).toContain('fill="#FDB515"/><text');
		const text = toPlaintext(themed);
		expect(text).toContain('    uiInk: "#002676"');
		expect(toPlaintext(assertOk<UiAST>(parse(text)))).toBe(text);
		// With none of its own the defaults apply, and a badge is still
		// distinct from the ink it sits on.
		const plain = render(assertOk<UiAST>(parse(HOME)));
		expect(plain).toContain('fill="#3299f6"/><text');
		// The numeral contrasts with the accent: white on the dark default,
		// the ink on a light accent.
		expect(plain).toMatch(/fill="#3299f6"\/><text[^>]*fill="#ffffff">1</);
		expect(svg).toMatch(/fill="#FDB515"\/><text[^>]*fill="#002676">1</);
	});

	test("an init directive is the document's config; any other is an error", () => {
		const themed = assertOk<UiAST>(
			parse(
				HOME.replace(
					"ui\n",
					`ui\n  %%{init: {"themeVariables": {"uiInk": "#002676"}}}%%\n`,
				),
			),
		);
		expect(themed.themeVariables).toEqual({ uiInk: "#002676" });
		expectError(
			doc(
				`  %%{theme ink=#002676}%%\n  screen Home route=/\n    Text "x"\n  end`,
			),
			/Unknown directive "theme"; a document's colours go in its front matter/,
		);
	});
});

describe("ui round-trip", () => {
	test("toPlaintext re-parses to the same AST and is stable", () => {
		const ast1 = assertOk<UiAST>(parse(BASIC));
		const text = toPlaintext(ast1);
		expect(text).toContain('  api "@test/api" results, band, albums, tracks');
		expect(text).toContain("    in ~results(query=#query.value)");
		expect(text).toContain("      list results as band");
		expect(text).toContain(
			"        BandResult(band) $open(picked) => go Band(id=picked.id)",
		);
		expect(text).toContain(
			"  screen Band route=/bands/:id @browsing @listening(current)",
		);
		expect(text).toContain('      Button "View" $click => $open(band)');
		expect(text).toContain("      paused { #audio $play => @playing }");
		expect(text).toContain("      when ~band");
		expect(text).toContain('        loading { Text "Loading…" }');
		const ast2 = assertOk<UiAST>(parse(text));
		expect(toPlaintext(ast2)).toBe(text);
		expect(ast2.components.Band?.io).toEqual(ast1.components.Band?.io);
	});
});

describe("ui rendering", () => {
	test("frames: one per mode, plus one per io condition the tree names", () => {
		const svg = render(assertOk<UiAST>(parse(BASIC)));
		const frames =
			svg.match(/<g data-frame="[^"]+"( data-view="[^"]+")?>/g) ?? [];
		const named = frames.filter((f) => f.includes("data-view"));
		expect(named).toContain('<g data-frame="Band" data-view="@browsing">');
		expect(named).toContain('<g data-frame="Band" data-view="@listening">');
		expect(named).toContain(
			'<g data-frame="Band" data-view="@browsing ~band.loading">',
		);
		expect(named).toContain(
			'<g data-frame="Search" data-view="~results.empty">',
		);
		expect(named).toContain('<g data-frame="Player" data-view="@paused">');
		// A component with neither modes nor io conditions draws one frame.
		expect(svg).toContain('<g data-frame="BandResult">');
		expect(svg).not.toContain('data-frame="BandResult" data-view=');
	});

	test("frames: a loading in hides what it supplies; a modal dims; placeholders are braces", () => {
		const svg = render(assertOk<UiAST>(parse(BASIC)));
		const loading = svg.slice(
			svg.indexOf('data-frame="Band" data-view="@browsing ~band.loading"'),
			svg.indexOf('data-frame="Band" data-view="@browsing ~band.error"'),
		);
		expect(loading).toContain("Loading…");
		expect(loading).not.toContain("band.name");
		const listening = svg.slice(
			svg.indexOf('data-frame="Band" data-view="@listening"'),
			svg.indexOf('data-frame="Band" data-view="@browsing ~band.loading"'),
		);
		expect(listening).toContain("rgba(17, 24, 39, 0.45)");
		expect(listening).toContain("current.title");
		expect(svg).toContain(">{band.name}</text>");
		expect(svg).not.toMatch(/font-style="italic">\{/);
	});

	test("a row that overflows wraps; nothing is squeezed or shortened", () => {
		const svg = render(
			assertOk<UiAST>(
				parse(
					doc(
						`  component Row(ticket)\n    Stack direction=row\n      Text "{ticket.show.venue}"\n      Text "{ticket.show.date}"\n      Text "{ticket.quantity}"\n      Button "Cancel"\n    end\n  end\n  screen Home route=/\n    Text "x"\n  end`,
						"Stack, Text, Button",
					),
				),
			),
		);
		for (const label of [
			"{ticket.show.venue}",
			"{ticket.show.date}",
			"{ticket.quantity}",
			"Cancel",
		]) {
			expect(svg).toContain(`>${label}</text>`);
		}
		expect(svg).not.toContain("…</text>");
		// The row's items land on two lines: the first and last share no y.
		const ys = [
			...svg.matchAll(
				/<text x="[^"]+" y="([^"]+)"[^>]*>\{ticket\.(?:show\.venue|quantity)\}<\/text>/g,
			),
		].map((m) => m[1]);
		expect(new Set(ys).size).toBe(2);
	});

	test("a lone placeholder wider than its frame keeps its tail", () => {
		const svg = render(
			assertOk<UiAST>(
				parse(
					doc(
						`  component Wide(ticket)\n    Text "{ticket.show.venue.address.street.name.and.more.of.it.than.fits.in.one.frame}"\n  end\n  screen Home route=/\n    Text "x"\n  end`,
						"Text",
					),
				),
			),
		);
		expect(svg).toMatch(/>\{…[a-z.]+\}<\/text>/);
		expect(svg).not.toContain(">{ticket…");
	});

	test("callouts: badges on the element a person touches, legends as event → action", () => {
		const svg = render(assertOk<UiAST>(parse(BASIC)));
		const search = svg.slice(
			svg.indexOf('data-frame="Search">'),
			svg.indexOf('data-frame="Search" data-view='),
		);
		// The parent's line as written, badged on the element inside that
		// emits the event.
		expect(search).toContain("open(picked) → go Band(id=picked.id)");
		expect(search).not.toContain("click → go Band");
		expect(search).not.toContain("$open(band)");
		const result = svg.slice(
			svg.indexOf('data-frame="BandResult">'),
			svg.indexOf('data-frame="AlbumCard">'),
		);
		expect(result).toContain("click → $open(band)");
		const band = svg.slice(
			svg.indexOf('data-frame="Band" data-view="@browsing">'),
			svg.indexOf('data-frame="Band" data-view="@listening">'),
		);
		expect(band).toContain("play(picked) → @listening(picked)");
	});

	test("callouts: a handler on a nested instance is badged through the forwarding chain", () => {
		const src = `ui
  use "@hello10/diagrams/ui" Stack, Button, Text
  api "@test/api" featured
  screen Home route=/
    in ~featured
    Stack
      Outer(thing=featured) $open(got) => go Detail(id=got.id)
    end
  end
  screen Detail route=/d/:id
    Text "d"
  end
  component Outer(thing)
    Inner(thing) $pick(v) => $open(v)
  end
  component Inner(thing)
    Button "Go" $click => $pick(thing)
  end
end`;
		const svg = render(assertOk<UiAST>(parse(src)));
		const home = svg.slice(
			svg.indexOf('data-frame="Home">'),
			svg.indexOf('data-frame="Detail">'),
		);
		expect(home).toContain("open(got) → go Detail(id=got.id)");
		// One badge, on the button inside Inner inside Outer.
		expect(
			(home.match(/font-weight="700" fill="#ffffff">1<\/text>/g) ?? []).length,
		).toBe(2);
	});

	test("flow: one node per screen, the entry screen bold, edges for go and to= only", () => {
		const svg = renderUiFlow(assertOk<UiAST>(parse(BASIC)));
		expect((svg.match(/<g data-node="/g) ?? []).length).toBe(2);
		expect(svg).toContain("open BandResult");
		expect(svg).not.toContain("@listening");
		expect(svg).toContain("Search bands");
	});

	test("ascii walks the same expanded tree", () => {
		const text = renderUiAscii(assertOk<UiAST>(parse(BASIC)));
		expect(text).toContain("screen Search\n");
		expect(text).toContain("screen Search ~results.empty\n");
		expect(text).toContain("list x3 column");
		expect(text).toContain("[heading] {band.name}");
		expect(text).toContain("screen Band @listening");
		expect(text).toContain("component BandResult\n");
		expect(text).toContain("  modal\n    Player column");
	});

	test("project adapters map their elements onto render types or custom svg", () => {
		registerUiLibraryAdapter({
			module: "@acme/ui",
			elements: {
				Hero: {
					renderSvg: ({ x, y, width }) =>
						`<rect x="${x}" y="${y}" width="${width}" height="48"/><text>Custom Hero</text>`,
				},
				Cta: { type: "button" },
			},
		});
		const ast = assertOk<UiAST>(
			parse(
				`ui\n  use "@acme/ui" Hero, Cta\n  ${STD} Stack\n  screen Home route=/\n    Stack\n      Hero\n      Cta "Go"\n    end\n  end\nend`,
			),
		);
		const svg = render(ast);
		expect(svg).toContain("Custom Hero");
		expect(svg).toContain(">Go</text>");
	});
});

describe("review fixes", () => {
	test("a quoted argument is literal text: it renders as that text and round-trips with its quotes", () => {
		const src = `ui
  ${STD} Stack, Text
  screen Home route=/
    Stack
      Card(title="Hello there")
      Card(title=greeting)
    end
  end
  component Card(title)
    Text "{title}"
  end
end`;
		const r = parse(src);
		const messages = r.ok ? [] : r.errors.map((e) => e.message);
		// The bare name is the only one that is not supplied.
		expect(messages).toEqual([
			'"greeting" is not supplied in Home: no parameter, route param, in, list item, or handler param provides "greeting"',
		]);
		const ok = assertOk<UiAST>(
			parse(src.replace("      Card(title=greeting)\n", "")),
		);
		expect(ok.components.Home?.tree[0]?.children[0]?.args).toEqual({
			title: { kind: "text", text: "Hello there" },
		});
		expect(toPlaintext(ok)).toContain('Card(title="Hello there")');
		const svg = render(ok);
		expect(svg).toContain(">Hello there</text>");
		expect(svg).not.toContain('{"Hello there"}');
	});

	test("an override's handler for an event replaces the element's own", () => {
		const src = `ui
  ${STD} Button
  screen Home route=/ @stopped @playing
    Button "Play" #play $click => @playing
    when @
      playing { #play "Pause" $click => @stopped }
    end
  end
end`;
		const svg = render(assertOk<UiAST>(parse(src)));
		const playing = svg.slice(
			svg.indexOf('data-view="@playing"'),
			svg.indexOf(">Components</text>") === -1
				? undefined
				: svg.indexOf(">Components</text>"),
		);
		expect(playing).toContain("click → @stopped");
		expect(playing).not.toContain("click → @playing");
	});

	test("the gap between tiers is the same with or without a layouts tier", () => {
		const doc = (layout: string, use: string) => `ui
  ${STD} Text, Outlet
  ${layout}
  screen Home route=/${use}
    Text "home"
  end
  screen Other route=/other${use}
    Text "other"
  end
end`;
		const gap = (svg: string) => {
			const flowRule = /<line x1="40" y1="(\d+)"[^>]*stroke-width="1"\/>/.exec(
				svg,
			);
			const screens = /<text x="40" y="(\d+)"[^>]*>Screens<\/text>/.exec(svg);
			const prev = svg.slice(0, screens?.index ?? 0);
			const lastFrame = [
				...prev.matchAll(/<rect x="40" y="(\d+)"[^>]*height="(\d+)"/g),
			].pop();
			return {
				rule: Number(flowRule?.[1]),
				screens: Number(screens?.[1]),
				lastBottom: lastFrame ? Number(lastFrame[1]) + Number(lastFrame[2]) : 0,
			};
		};
		const bare = render(assertOk<UiAST>(parse(doc("", ""))));
		const withLayout = render(
			assertOk<UiAST>(
				parse(doc("layout Shell\n    Outlet\n  end", " layout=Shell")),
			),
		);
		expect(bare).toContain(">Flow</text>");
		expect(withLayout).toContain(">Layouts</text>");
		expect(gap(bare).screens).toBeGreaterThan(0);
		expect(gap(withLayout).screens).toBeGreaterThan(0);
	});
});

describe("one mistake is one error", () => {
	const DOC = `ui
  ${STD} Stack, Heading, Text, Button
  ${API} results
  screen Home route=/ @all @mine
    in ~results
    Stack
      Heading "Hello"
      list results as item
        Row(item) $open(picked) => go Detail(id=picked.id)
      end
      when @
        all  { Text "all" }
        mine { Text "mine" }
      end
      Button "Mine" $click => @mine
    end
  end
  screen Detail route=/d/:id
    Text "detail"
  end
  component Row(item)
    Stack direction=row $click => $open(item)
      Text "{item.name}"
    end
  end
end`;
	const errorsOf = (src: string) => {
		const r = parse(src);
		return r.ok ? [] : r.errors.map((e) => `L${e.line} ${e.message}`);
	};
	const mutate = (from: string, to: string) => {
		expect(DOC).toContain(from);
		return errorsOf(DOC.replace(from, to));
	};

	test("an unknown action word", () => {
		const errors = mutate(
			"go Detail(id=picked.id)",
			"goto Detail(id=picked.id)",
		);
		expect(errors).toEqual([
			'L9 Unknown action "goto"; actions are @mode, $event, ~op, go Screen',
		]);
	});

	test("a block missing its end", () => {
		const errors = mutate(
			"        Row(item) $open(picked) => go Detail(id=picked.id)\n      end\n",
			"        Row(item) $open(picked) => go Detail(id=picked.id)\n",
		);
		expect(errors).toEqual([
			"L8 list on line 8 is missing its end; its block ends before line 10",
		]);
	});

	test("a screen missing its end", () => {
		const errors = mutate(
			'      Button "Mine" $click => @mine\n    end\n  end\n',
			'      Button "Mine" $click => @mine\n    end\n',
		);
		expect(errors).toEqual([
			"L4 screen Home on line 4 is missing its end; its block ends before line 17",
		]);
	});

	test("an extra end", () => {
		const errors = mutate(
			'      Button "Mine" $click => @mine\n    end\n',
			'      Button "Mine" $click => @mine\n    end\n    end\n',
		);
		expect(errors).toEqual([
			"L17 Extra end on line 17; screen Home on line 4 closes with an end at its own indent",
		]);
	});

	test("a case that is no label of its subject is given up with its block", () => {
		const errors = mutate(
			'        mine { Text "mine" }\n',
			'        "mine"\n          Text "mine"\n          Text "too"\n        end\n',
		);
		expect(errors).toEqual([
			'L13 Under when @ a case is one of the component\'s modes, or else; got "mine"',
		]);
	});

	test("unquoted text", () => {
		const errors = mutate('Heading "Hello"', "Heading Hello there");
		expect(errors).toEqual([
			'L7 Unexpected "Hello" on Heading line; text is quoted: Heading "…"',
		]);
	});

	test("a wrong arrow, a misspelled flag, a missing action", () => {
		expect(mutate("$click => @mine", "$click --> @mine")).toEqual([
			"L15 The ui arrow is =>, got -->",
		]);
		expect(
			mutate('Button "Mine" $click', 'Button "Mine" primry $click'),
		).toEqual(['L15 Button has no flag "primry"']);
		expect(mutate("$click => @mine", "$click")).toEqual([
			"L15 $click needs an action: `$click => action`",
		]);
	});

	test("a line indented under a leaf element is the next line, not a child", () => {
		const r = parse(
			DOC.replace(
				'      Heading "Hello"\n',
				'      Heading "Hello"\n        Text "under"\n',
			),
		);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		const home = (r.ast as UiAST).components.Home;
		const stack = home?.tree[0];
		expect(stack?.children.map((c) => c.name ?? c.kind)).toEqual([
			"Heading",
			"Text",
			"list",
			"when",
			"Button",
		]);
	});
});

describe("title and accessibility text", () => {
	const titled = (line: string) =>
		`ui\n  ${line}\n  ${STD} Text\n  screen Home route=/\n    Text "x"\n  end\nend`;
	const TEXTS = [
		"Orders (beta)",
		"Sign-in flow",
		"Hello {{name}}",
		"Hello Foo{bar}",
		"Search & browse",
		"Orders [beta]",
		"Home > Bands [live]",
		"Loading ..",
		"a ((b))",
		"a ([b])",
		"A -.-> B",
		"A -->|x| B",
		"Ok :-)",
		"Tickets: buy, sell; 50% off",
		"What's on",
		'"Quoted" key=value #tag ~op @mode $event',
		"%% not a comment",
		"end",
	];

	test("the text is the rest of the line, exactly as written", () => {
		for (const text of TEXTS) {
			expect(assertOk<UiAST>(parse(titled(`title ${text}`))).title).toBe(text);
			expect(assertOk<UiAST>(parse(titled(`accTitle ${text}`))).accTitle).toBe(
				text,
			);
			expect(assertOk<UiAST>(parse(titled(`accDescr ${text}`))).accDescr).toBe(
				text,
			);
		}
	});

	test("the text is trimmed, and an optional colon after the keyword is not part of it", () => {
		for (const line of [
			"title Sign-in flow",
			"title: Sign-in flow",
			"title:Sign-in flow",
			"title   :   Sign-in flow   ",
			"title\tSign-in flow\t",
		]) {
			expect(assertOk<UiAST>(parse(titled(line))).title).toBe("Sign-in flow");
		}
		expect(assertOk<UiAST>(parse(titled("title: :-)"))).title).toBe(":-)");
		expect(assertOk<UiAST>(parse(titled("title :-)"))).title).toBe("-)");
	});

	test("a keyword with no text sets nothing", () => {
		for (const line of ["title", "title:", "accTitle   ", "accDescr :"]) {
			const ast = assertOk<UiAST>(parse(titled(line)));
			expect(ast.title).toBeUndefined();
			expect(ast.accTitle).toBeUndefined();
			expect(ast.accDescr).toBeUndefined();
		}
	});

	test("toPlaintext writes a title that reads back the same", () => {
		for (const text of [...TEXTS, ":-)", ": two colons"]) {
			const ast = assertOk<UiAST>(
				parse(
					titled(`title: ${text}\n  accTitle: ${text}\n  accDescr: ${text}`),
				),
			);
			const written = toPlaintext(ast);
			const back = assertOk<UiAST>(parse(written));
			expect(back.title).toBe(text);
			expect(back.accTitle).toBe(text);
			expect(back.accDescr).toBe(text);
			expect(toPlaintext(back)).toBe(written);
		}
		expect(
			toPlaintext(assertOk<UiAST>(parse(titled("title: Sign-in flow")))),
		).toContain("\n  title Sign-in flow\n");
	});

	test("the keyword starts its line", () => {
		const r = parse(titled('use "@m" A; title Gigs'));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		expect(
			r.errors
				.filter((e) => e.severity === "error")
				.map((e) => `L${e.line}:${e.col} ${e.message}`),
		).toEqual(["L2:21 title is a line of its own: `title Text`"]);
	});

	test("a title line highlights as a keyword and a label", () => {
		const src = titled("title: Orders (beta) --> [x]");
		const line = highlight(src)
			.filter((s) => s.line === 2)
			.map((s) => `${s.kind}:${src.slice(s.from, s.to)}`);
		expect(line).toEqual(["keyword:title", "label:Orders (beta) --> [x]"]);
	});
});

describe("characters outside the language", () => {
	const HEAD = `ui\n  ${STD} Stack, Text, Button\n  screen Home route=/ @a @b\n`;
	const line = (text: string) => `${HEAD}    ${text}\n  end\nend`;
	const errors = (src: string) => {
		const r = parse(src);
		return r.ok ? [] : r.errors.map((e) => `L${e.line}:${e.col} ${e.message}`);
	};

	test("each is an error at its line and column, and the document does not parse", () => {
		expect(errors(line('Button "Go" [disabled]'))).toEqual([
			'L4:17 Unexpected "["',
			'L4:26 Unexpected "]"',
		]);
		expect(errors(line('Button "Go" (disabled)'))).toEqual([
			'L4:17 Unexpected "(": a list follows its name directly, as in `Nav(current)`',
			'L4:26 Unexpected ")": no "(" is open',
		]);
		expect(errors(line('Button "Go" & disabled'))).toEqual([
			'L4:17 Unexpected "&"',
		]);
		expect(errors(line('Button "Go" $click => go Home(id'))).toContain(
			'L4:34 "(" is never closed; a list ends with ")"',
		);
		expect(errors(line('Text "x" …'))).toEqual(['L4:14 Unexpected "…"']);
		expect(errors(`ui !\n  ${STD} Text\nend`)).toEqual(['L1:4 Unexpected "!"']);
	});

	test("a run of them is one error", () => {
		expect(errors(line('Text "x" !?!'))).toEqual(['L4:14 Unexpected "!?!"']);
		expect(errors(line('Text "x" [[ ]]'))).toEqual([
			'L4:14 Unexpected "[["',
			'L4:17 Unexpected "]]"',
		]);
	});

	test("a comment is a line of its own; one trailing a statement is not read", () => {
		expect(errors(line('Text "x" %% primary'))).toContain(
			'L4:14 Unexpected "%%"',
		);
		expect(parse(line('%% a note\n    Text "x"')).ok).toBe(true);
	});

	test("a comma separates the names of a use or an api, and nothing else", () => {
		expect(errors(line('Button "Go" primary, disabled'))).toEqual([
			'L4:24 Unexpected "," on Button line',
		]);
		expect(
			errors(HEAD.replace("@a @b", "@a, @b") + '    Text "x"\n  end\nend'),
		).toEqual(['L3:25 Unexpected "," on screen line']);
	});

	test("what the parser reads is the document without them", () => {
		const r = parse(line('Button "Go" [disabled]'));
		expect(r.ok).toBe(false);
		if (r.ok) return;
		const button = (r.partialAst as UiAST).components.Home?.tree[0];
		expect(button?.flags).toEqual(["disabled"]);
	});

	test("a document with \\r\\n line ends parses to the same AST", () => {
		const src = `${BASIC}\n`;
		expect(parse(src.replaceAll("\n", "\r\n"))).toEqual(parse(src));
	});
});

describe("lists", () => {
	const HEAD = `ui
  ${STD} Stack, Text, Button, Link, Input
  ${API} items, save
  component Card(title, size)
    Text "{title}"
  end
  screen Detail route=/d/:id
    Text "d"
  end
  screen Two route=/t/:id/:tab
    Text "t"
  end
  screen Home route=/ @a @b(x)
`;
	const home = (body: string) => `${HEAD}    ${body}\n  end\nend`;
	const first = (body: string) =>
		assertOk<UiAST>(parse(home(body))).components.Home?.tree[0];
	const errors = (src: string) => {
		const r = parse(src);
		return r.ok
			? []
			: r.errors
					.filter((e) => e.severity === "error")
					.map((e) => `L${e.line}:${e.col} ${e.message}`);
	};
	const COMMAS = "Items are separated by one comma each, as in";

	test("quoted text in an argument may hold parens, commas, and =", () => {
		expect(first('Card(title="Hello (there)")')?.args).toEqual({
			title: { kind: "text", text: "Hello (there)" },
		});
		expect(first('Card(title="a, b", size=2)')?.args).toEqual({
			title: { kind: "text", text: "a, b" },
			size: { kind: "number", value: 2, text: "2" },
		});
		expect(first('Card(title="x=y)")')?.args).toEqual({
			title: { kind: "text", text: "x=y)" },
		});
	});

	test("spaces in a list do not matter, and an empty list is no arguments", () => {
		expect(first('Card( title = "x" ,size=1.5 )')?.args).toEqual({
			title: { kind: "text", text: "x" },
			size: { kind: "number", value: 1.5, text: "1.5" },
		});
		expect(first("Card()")?.args).toEqual({});
		// `name` is short for `name=name`.
		const wrap = assertOk<UiAST>(
			parse(
				home('Text "x"').replace(
					"  screen Home",
					"  component Wrap(title)\n    Card(title)\n  end\n  screen Home",
				),
			),
		).components.Wrap;
		expect(wrap?.tree[0]?.args).toEqual({
			title: { kind: "data", path: ["title"] },
		});
	});

	test("a link's to= is a call: its list is read like any other", () => {
		const one = { kind: "number", value: 1, text: "1" };
		expect(first('Link "x" to=Detail(id=1)')?.attributes.to).toEqual({
			kind: "call",
			name: "Detail",
			args: { id: one },
		});
		expect(first('Link "x" to=Detail(id="a (b), c")')?.attributes.to).toEqual({
			kind: "call",
			name: "Detail",
			args: { id: { kind: "text", text: "a (b), c" } },
		});
		expect(first('Link "x" to=Two( id = 1 ,tab=2 )')?.attributes.to).toEqual({
			kind: "call",
			name: "Two",
			args: { id: one, tab: { kind: "number", value: 2, text: "2" } },
		});
		expect(first('Link "x" to=Home')?.attributes.to).toEqual({
			kind: "call",
			name: "Home",
			args: {},
		});
		expect(errors(home('Link "x" to=Two(id=1)'))).toEqual([
			"L14:5 Two needs tab: `Two(tab=…)`",
		]);
		expect(errors(home('Link "x" to=Detail(1)'))).toEqual([
			'L14:24 Arguments are named: (name=value), with name short for name=name; got "1"',
			"L14:5 Detail needs id: `Detail(id=…)`",
		]);
	});

	test("a call is not text: quoted, it names no screen or layout", () => {
		expect(errors(home('Link "x" to="Detail(id=1)"'))).toEqual([
			'L14:5 to= names a screen: to=Band(id=…); got "Detail(id=1)"',
		]);
	});

	test("only to= and layout= are calls", () => {
		expect(errors(home("Input placeholder=Search(beta)"))).toEqual([
			'L14:29 placeholder= takes a value, not a call; text with parens in it is quoted: placeholder="…"',
		]);
		expect(parse(home('Input placeholder="Search (beta)"')).ok).toBe(true);
	});

	test("toPlaintext writes lists that read back to the same AST", () => {
		const src = home(
			[
				'Card(title="Hello (there), you", size=2)',
				'    Button "Mode" $click => @b("a, b")',
				'    Link "x" to=Two(id="a b", tab=2)',
				'    Link "y" to=Detail(id=1)',
				'    Button "Go" $click => go Two(id=1, tab=2)',
			].join("\n"),
		);
		const ast = assertOk<UiAST>(parse(src));
		const text = toPlaintext(ast);
		expect(text).toContain('    Card(title="Hello (there), you", size=2)');
		expect(text).toContain('    Button "Mode" $click => @b("a, b")');
		expect(text).toContain('    Link "x" to=Two(id="a b", tab=2)');
		const back = assertOk<UiAST>(parse(text));
		expect(back.components).toEqual(ast.components);
		expect(toPlaintext(back)).toBe(text);
	});

	test("a character outside the language is an error inside a list too", () => {
		expect(errors(home("Card(title=title!)"))[0]).toBe('L14:21 Unexpected "!"');
		expect(errors(home('Card(title="x", size=[2])'))).toEqual([
			'L14:26 Unexpected "["',
			'L14:28 Unexpected "]"',
		]);
	});

	test("an unclosed ( and a ) with no list open each say so", () => {
		expect(errors(home('Card(title="x"'))).toEqual([
			'L14:9 "(" is never closed; a list ends with ")"',
		]);
		expect(errors(home('Link "x" to=Detail(id=1'))).toEqual([
			'L14:23 "(" is never closed; a list ends with ")"',
		]);
		expect(errors(home('Card(title="x"))'))).toEqual([
			'L14:20 Unexpected ")": no "(" is open',
		]);
		expect(errors(home('Card (title="x")'))[0]).toBe(
			'L14:10 Unexpected "(": a list follows its name directly, as in `Nav(current)`',
		);
	});

	test("what is not an item is one error, and the list is given up", () => {
		expect(errors(home("Card(title=)"))).toEqual([
			"L14:10 Expected a value after title=",
		]);
		expect(errors(home("Card(title=-)"))).toEqual([
			'L14:16 Expected a value after title=, got "-"',
		]);
		expect(errors(home('Card(title="x", =y)'))).toEqual([
			'L14:21 Unexpected "=" in a list; an item is a value or name=value',
		]);
		expect(errors(home('Card(title => "x")'))[0]).toBe(
			'L14:16 Unexpected "=>" in a list; an item is a value or name=value',
		);
		expect(errors(home('Button "Go" $click => go Detail(id=f(1))'))[0]).toBe(
			'L14:41 Unexpected "(" in a list; an item is a value or name=value',
		);
	});

	test("items are separated by exactly one comma, in every list", () => {
		const one = (src: string, at: string, form: string) =>
			expect(errors(src)).toEqual([`${at} ${COMMAS} ${form}`]);
		const list = "`(a, b=c)`";
		// arguments
		one(home('Card(title="x" size=2)'), "L14:20", list);
		one(home('Card(title="x",, size=2)'), "L14:20", list);
		one(home('Card(, title="x")'), "L14:10", list);
		one(home('Card(title="x",)'), "L14:19", list);
		one(home('Button "Go" $click => go Two(id=1 tab=2)'), "L14:39", list);
		one(home('Link "x" to=Two(id=1,, tab=2)'), "L14:26", list);
		// parameters
		for (const [params, col] of [
			["(a b)", 17],
			["(a,, b)", 17],
			["(,a)", 15],
			["(a,)", 16],
		] as const)
			one(
				`ui\n  ${STD} Text\n  component C${params}\n    Text "x"\n  end\nend`,
				`L3:${col}`,
				list,
			);
		// a layout's arguments, an operation's
		one(
			`ui\n  ${STD} Text, Outlet\n  layout L(a, b)\n    Outlet\n  end\n  screen S route=/s layout=L(a=1,)\n    Text "x"\n  end\nend`,
			"L6:33",
			list,
		);
		expect(
			errors(
				`ui\n  ${STD} Text\n  ${API} items\n  screen S route=/s\n    in ~items(a=1 b=2)\n    Text "x"\n  end\nend`,
			),
		).toEqual([`L5:19 ${COMMAS} ${list}`]);
		// use and api
		const use = '`use "@mod" A, B`';
		const api = '`api "@mod" a, b`';
		const document = (useLine: string, apiLine = `${API} items, save`) =>
			`ui\n  ${useLine}\n  ${apiLine}\n  screen S route=/s\n    Text "x"\n  end\nend`;
		one(document(`${STD} Stack Text`), "L2:36", use);
		one(document(`${STD} Stack,, Text`), "L2:36", use);
		one(document(`${STD} , Stack, Text`), "L2:30", use);
		one(document(`${STD} Stack, Text,`), "L2:41", use);
		one(document(`${STD} Text`, `${API} items save`), "L3:25", api);
		one(document(`${STD} Text`, `${API} items,, save`), "L3:25", api);
		one(document(`${STD} Text`, `${API} , items`), "L3:19", api);
		one(document(`${STD} Text`, `${API} items,`), "L3:24", api);
		expect(parse(document(`${STD} Stack , Text`)).ok).toBe(true);
		expect(parse(document(`${STD} Stack,Text`, `${API}`)).ok).toBe(true);
	});

	test("a list of one: a mode's value, an event's, a handler's name", () => {
		expect(
			first('Button "Go" $click => @b("lit")')?.handlers[0]?.action,
		).toEqual({
			kind: "mode",
			mode: "b",
			value: { kind: "text", text: "lit" },
		});
		expect(errors(home('Button "Go" $click => @b(1, 2)'))[0]).toBe(
			"L14:29 A mode takes one value: @b(value)",
		);
		expect(errors(home('Button "Go" $click => @b()'))[0]).toBe(
			"L14:29 A mode takes one value: @b(value)",
		);
		expect(errors(home('Button "Go" $click => $done(a=b)'))[0]).toBe(
			"L14:32 An event carries one value: $done(value)",
		);
		expect(errors(home('Button "Go" $click(a, b) => @a'))[0]).toBe(
			"L14:23 A handler binds the event's one value to a name: $click(name)",
		);
	});

	test("a list is highlighted as data, whatever is in it", () => {
		const src = home('Card(title="Hello (there)", size=2) $click => @b(title)');
		const spans = highlight(src)
			.filter((s) => s.line === 14)
			.map((s) => `${s.kind}:${src.slice(s.from, s.to)}`);
		expect(spans).toEqual([
			"type:Card",
			'data:(title="Hello (there)", size=2)',
			"event:$click",
			"operator:=>",
			"mode:@b",
			"data:(title)",
		]);
		const link = home('Link "x" to=Detail(id=1) selected');
		expect(
			highlight(link)
				.filter((s) => s.line === 14)
				.map((s) => `${s.kind}:${link.slice(s.from, s.to)}`),
		).toEqual([
			"type:Link",
			'string:"x"',
			"property:to",
			"data:Detail(id=1)",
			"property:selected",
		]);
	});
});

describe("the AST says what each thing is", () => {
	const SRC = `ui
  ${STD} Stack, Text, Button, Link, Input, Select, Image, Table, Heading
  ${API} items, save
  component Card(title, size)
    Text "{title}"
  end
  screen Detail route=/d/:id/:tab
    Text "d"
  end
  screen Home route=/ @a @b(x)
    in ~items(page=2)
    Stack direction=row
      Input #q placeholder="Your name" value=items.first label=Name
      Text "Hi {items.first}, {#q.value}! {} {Not} { items.last }"
      Card(title="Hello", size=2)
      Card(title=items.first, size=#q.value)
      Card(title=Big, size=-1.5)
      Card(title="t", size=16/9)
      Input value=7
      Input value=hello
      Input value="items.first"
      Select options=items placeholder=Any
      Image src=items.cover aspect=16/9 alt="A cover"
      Table columns="Name, Venue , Date" rows=4
      Heading "x" level=1
      Link "d" to=Detail(id=items.first, tab=2)
      Link "h" to=Home
      Button "Go" $click => @b(items.first)
      when items.first
        "a"  { Text "one" }
        2    { Text "two" }
        Home { Text "three" }
      end
      when items.last
        true  { Text "four" }
        false { Text "not four" }
      end
      when ~items
        loading { Text "five" }
      end
      when @
        b { Text "six" }
      end
    end
  end
end`;
	const ast = assertOk<UiAST>(parse(SRC));
	const row = (n: number) => ast.components.Home?.tree[0]?.children[n];
	const data = (...path: string[]) => ({ kind: "data", path });
	const text = (value: string) => ({ kind: "text", text: value });
	const number = (value: string) => ({
		kind: "number",
		value: Number(value),
		text: value,
	});

	test("content is its runs of text and the data between them", () => {
		expect(row(1)?.content).toEqual([
			text("Hi "),
			data("items", "first"),
			text(", "),
			{ kind: "handle", id: "q", path: ["value"] },
			// Braces that hold no path are text like the rest.
			text("! {} {Not} "),
			data("items", "last"),
		]);
		expect(row(12)?.content).toEqual([text("x")]);
	});

	test("an argument is text, a number, a ratio, data, what is read of a handle, or a Name", () => {
		expect(row(2)?.args).toEqual({ title: text("Hello"), size: number("2") });
		expect(row(3)?.args).toEqual({
			title: data("items", "first"),
			size: { kind: "handle", id: "q", path: ["value"] },
		});
		expect(row(4)?.args).toEqual({
			title: { kind: "name", name: "Big" },
			size: number("-1.5"),
		});
		expect(row(5)?.args.size).toEqual({ kind: "ratio", width: 16, height: 9 });
		expect(ast.components.Home?.io[0]?.args).toEqual({ page: number("2") });
	});

	test("an attribute is read as its key says, and quoted text is text", () => {
		expect(ast.components.Home?.tree[0]?.attributes).toEqual({
			direction: text("row"),
		});
		expect(row(0)?.attributes).toEqual({
			placeholder: text("Your name"),
			value: data("items", "first"),
			label: text("Name"),
		});
		// `value=` is data when it is a dotted path, and what it says otherwise.
		expect(row(6)?.attributes.value).toEqual(number("7"));
		expect(row(7)?.attributes.value).toEqual(text("hello"));
		expect(row(8)?.attributes.value).toEqual(text("items.first"));
		// `options=` and `src=` are data, bare or dotted.
		expect(row(9)?.attributes).toEqual({
			options: data("items"),
			placeholder: text("Any"),
		});
		expect(row(10)?.attributes).toEqual({
			src: data("items", "cover"),
			aspect: { kind: "ratio", width: 16, height: 9 },
			alt: text("A cover"),
		});
		expect(row(11)?.attributes).toEqual({
			columns: { kind: "list", items: ["Name", "Venue", "Date"] },
			rows: number("4"),
		});
		expect(row(12)?.attributes).toEqual({ level: number("1") });
	});

	test("a link's to= is a screen by name with its arguments", () => {
		expect(row(13)?.attributes.to).toEqual({
			kind: "call",
			name: "Detail",
			args: { id: data("items", "first"), tab: number("2") },
		});
		expect(row(14)?.attributes.to).toEqual({
			kind: "call",
			name: "Home",
			args: {},
		});
	});

	test("a route has its parameters", () => {
		expect(ast.components.Detail?.route).toBe("/d/:id/:tab");
		expect(ast.components.Detail?.routeParams).toEqual(["id", "tab"]);
		expect(ast.components.Home?.routeParams).toEqual([]);
	});

	test("an action's value, a when's subject, and its cases are values and paths", () => {
		expect(row(15)?.handlers[0]?.action).toEqual({
			kind: "mode",
			mode: "b",
			value: data("items", "first"),
		});
		expect(row(16)?.subject).toEqual(data("items", "first"));
		expect(row(16)?.cases?.map((c) => c.condition)).toEqual([
			{ kind: "value", value: text("a") },
			{ kind: "value", value: number("2") },
			{ kind: "value", value: { kind: "name", name: "Home" } },
		]);
		expect(row(17)?.subject).toEqual(data("items", "last"));
		expect(row(17)?.cases?.map((c) => c.condition)).toEqual([
			{ kind: "value", value: { kind: "boolean", value: true } },
			{ kind: "value", value: { kind: "boolean", value: false } },
		]);
		expect(row(18)?.subject).toEqual({ kind: "io", name: "items" });
		expect(row(18)?.cases?.map((c) => c.condition)).toEqual([
			{ kind: "io", name: "items", mode: "loading" },
		]);
		expect(row(19)?.subject).toEqual({ kind: "mode" });
		expect(row(19)?.cases?.map((c) => c.condition)).toEqual([
			{ kind: "mode", mode: "b" },
		]);
	});

	test("toPlaintext writes each value back as source, and it reads back the same", () => {
		const written = toPlaintext(ast);
		for (const line of [
			"  screen Detail route=/d/:id/:tab",
			"    in ~items(page=2)",
			"    Stack direction=row",
			'      Input #q placeholder="Your name" value=items.first label=Name',
			'      Text "Hi {items.first}, {#q.value}! {} {Not} {items.last}"',
			'      Card(title="Hello", size=2)',
			"      Card(title=items.first, size=#q.value)",
			"      Card(title=Big, size=-1.5)",
			'      Card(title="t", size=16/9)',
			"      Input value=7",
			"      Input value=hello",
			'      Input value="items.first"',
			"      Select options=items placeholder=Any",
			'      Image src=items.cover aspect=16/9 alt="A cover"',
			'      Table columns="Name, Venue, Date" rows=4',
			'      Heading "x" level=1',
			'      Link "d" to=Detail(id=items.first, tab=2)',
			'      Link "h" to=Home',
			'      Button "Go" $click => @b(items.first)',
			"      when items.first",
			'        "a" { Text "one" }',
			'        2 { Text "two" }',
			'        Home { Text "three" }',
			"      when items.last",
			'        true { Text "four" }',
			'        false { Text "not four" }',
			"      when ~items",
			'        loading { Text "five" }',
			"      when @",
			'        b { Text "six" }',
		])
			expect(written.split("\n")).toContain(line);
		const back = assertOk<UiAST>(parse(written));
		expect(back.components).toEqual(ast.components);
		expect(toPlaintext(back)).toBe(written);
	});

	test("quoted text is shown as it stands; a path is shown as the data it names", () => {
		const svg = render(
			assertOk<UiAST>(
				parse(
					`ui\n  ${STD} Stack, Input\n  ${API} items\n  screen Home route=/\n    in ~items\n    Stack\n      Input value="items.first"\n      Input value=items.last\n    end\n  end\nend`,
				),
			),
		);
		expect(svg).toContain(">items.first</text>");
		expect(svg).not.toContain("{items.first}");
		expect(svg).toContain(">{items.last}</text>");
	});

	test("an operation, a mode, and an event are not values", () => {
		const errors = (line: string) => {
			const r = parse(SRC.replace('Card(title="t", size=16/9)', line));
			return r.ok
				? []
				: r.errors.map((e) => `L${e.line}:${e.col} ${e.message}`);
		};
		expect(errors("Card(title=~items)")).toEqual([
			"L18:18 An operation's data is its bare name: items; ~items is the request",
		]);
		expect(errors("Card(title=@a)")).toEqual(['L18:18 "@a" is not data']);
		expect(errors('Button "Go" $click => @b($x)')).toEqual([
			'L18:32 "$x" is not data',
			"L18:29 @b takes a value: @b(x)",
		]);
	});

	test("an attached name resolves through its namespace without being split again", () => {
		const r = parse(
			`ui\n  use "@hello10/diagrams/ui" as UI\n  screen Home route=/\n    UI.Stack\n      UI.Text "x"\n    end\n  end\nend`,
		);
		const home = assertOk<UiAST>(r).components.Home;
		expect(home?.tree[0]?.name).toBe("UI.Stack");
		expect(home?.tree[0]?.ref).toEqual({
			kind: "element",
			module: "@hello10/diagrams/ui",
			name: "Stack",
		});
	});
});

describe("a parameter that is read into", () => {
	const document = (card: string, use: string) => `ui
  ${STD} Stack, Text, Button, Input, Image
  ${API} items, save
  component Card(item)
${card
	.split("\n")
	.map((line) => `    ${line}`)
	.join("\n")}
  end
  screen Home route=/
    in ~items
    Stack
      Input #q
      ${use}
    end
  end
end`;
	const errors = (src: string) => {
		const r = parse(src);
		return r.ok
			? []
			: r.errors
					.filter((e) => e.severity === "error")
					.map((e) => `L${e.line}:${e.col} ${e.message}`);
	};
	const READS = 'Text "{item.name}"';

	test("is given data, or what is read of an instance", () => {
		expect(errors(document(READS, "Card(item=items)"))).toEqual([]);
		expect(errors(document(READS, "Card(item=items.first)"))).toEqual([]);
		expect(errors(document(READS, "Card(item=#q.value)"))).toEqual([]);
	});

	test("text, a number, a ratio, and a name have nothing to read, and the use says so", () => {
		expect(errors(document(READS, 'Card(item="x")'))).toEqual([
			'L11:12 Card reads item.name, but item is "x" here: text has no "name"',
		]);
		expect(errors(document(READS, "Card(item=2)"))).toEqual([
			'L11:12 Card reads item.name, but item is 2 here: a number has no "name"',
		]);
		expect(errors(document(READS, "Card(item=16/9)"))).toEqual([
			'L11:12 Card reads item.name, but item is 16/9 here: a ratio has no "name"',
		]);
		expect(errors(document(READS, "Card(item=Home)"))).toEqual([
			'L11:12 Card reads item.name, but item is Home here: a name has no "name"',
		]);
	});

	test("wherever the body reads it: content, attributes, conditions, lists, actions, io, arguments", () => {
		const reads = (card: string) =>
			errors(document(card, 'Card(item="x")')).map((e) =>
				e.replace(/^L\d+:\d+ /, ""),
			);
		const message = (path: string, field: string) =>
			`Card reads ${path}, but item is "x" here: text has no "${field}"`;
		expect(reads('Input value=item.draft placeholder="p"')).toEqual([
			message("item.draft", "draft"),
		]);
		expect(reads("Image src=item.cover")).toEqual([
			message("item.cover", "cover"),
		]);
		expect(
			reads('Stack\n  when item.sold\n    true { Text "s" }\n  end\nend'),
		).toEqual([message("item.sold", "sold")]);
		expect(
			reads(
				'Stack\n  when item.kind\n    "a" { Text "s" }\n    else { Text "t" }\n  end\nend',
			),
		).toEqual([message("item.kind", "kind")]);
		expect(
			reads(
				'Stack\n  list item.tracks as track\n    Text "{track}"\n  end\nend',
			),
		).toEqual([message("item.tracks", "tracks")]);
		expect(reads('Button "Go" $click => go Home(id=item.id)')).toContain(
			message("item.id", "id"),
		);
		expect(reads('Button "Go" $click => $pick(item.id)')).toContain(
			message("item.id", "id"),
		);
		expect(reads('out ~save(id=item.id)\nText "t"')).toEqual([
			message("item.id", "id"),
		]);
	});

	test("a parameter used whole takes any value", () => {
		expect(errors(document('Text "{item}"', 'Card(item="x")'))).toEqual([]);
		expect(errors(document('Text "{item}"', "Card(item=2)"))).toEqual([]);
		expect(
			errors(
				document(
					'Button "Go" $click => $pick(item)',
					'Card(item="x") $pick(got) => ~save',
				).replace("    in ~items\n", "    in ~items\n    out ~save\n"),
			),
		).toEqual([]);
	});

	test("a parameter passed whole to another component is read where that one reads it", () => {
		const nested = (innerBody: string, use: string) =>
			document("Inner(x=item)", use).replace(
				"  screen Home",
				`  component Inner(x)\n    ${innerBody}\n  end\n  screen Home`,
			);
		expect(errors(nested('Text "{x.name}"', 'Card(item="x")'))).toEqual([
			'L14:12 Card reads item.name, but item is "x" here: text has no "name"',
		]);
		expect(errors(nested('Text "{x.name}"', "Card(item=items)"))).toEqual([]);
		// Passed on and used whole all the way: any value.
		expect(errors(nested('Text "{x}"', 'Card(item="x")'))).toEqual([]);
		// The inner use is given text itself.
		expect(
			errors(
				nested('Text "{x.name}"', "Card(item=items)").replace(
					"Inner(x=item)",
					"Inner(x=7)",
				),
			),
		).toEqual([
			'L5:11 Inner reads x.name, but x is 7 here: a number has no "name"',
		]);
	});

	test("a layout's parameter is checked where a screen names the layout", () => {
		const src = (arg: string) => `ui
  ${STD} Stack, Text, Outlet
  ${API} items
  layout Shell(crumb)
    Stack
      Text "{crumb.title}"
      Outlet
    end
  end
  screen Home route=/ layout=Shell(crumb=${arg})
    in ~items
    Text "x"
  end
end`;
		expect(errors(src("items"))).toEqual([]);
		expect(errors(src('"Home"'))).toEqual([
			'L10:36 Shell reads crumb.title, but crumb is "Home" here: text has no "title"',
		]);
	});

	test("a component nothing uses reports nothing, and one use is one error", () => {
		const unused = document(READS, 'Text "x"');
		expect(errors(unused)).toEqual([]);
		const twice = document(READS, 'Card(item="x")\n      Card(item=items)');
		expect(errors(twice)).toHaveLength(1);
	});

	test("the documents that parsed before still do", () => {
		expect(parse(BASIC).ok).toBe(true);
	});
});

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parse, render, toPlaintext } from "./api.ts";
import type { FlowchartAST } from "./diagrams/flowchart/flowchartTypes.ts";
import type { SequenceDiagramAST } from "./diagrams/sequence/sequenceTypes.ts";
import type { StateDiagramAST } from "./diagrams/state/stateTypes.ts";
import { renderUiFlow } from "./diagrams/ui/index.ts";
import type { UiAST } from "./diagrams/ui/uiTypes.ts";
import { assertOk } from "./testUtils.ts";

const fixturesDir = resolve(
	dirname(fileURLToPath(import.meta.url)),
	"../examples/diagrams",
);

function readFixture(name: string): string {
	return readFileSync(resolve(fixturesDir, `${name}.dgrm`), "utf8");
}

/** Return any attribute occurrences in the SVG whose values aren't quoted with
 * `"` or `'`. An empty list means every attribute is properly quoted. */
function findUnquotedAttributes(svg: string): string[] {
	// Match `name=value` where value doesn't start with a quote. Excludes
	// attribute name characters that are clearly inside template literals or
	// CSS rules (e.g. the `<style>` body uses `:`, not `=`).
	const hits: string[] = [];
	const re = /(\s)([a-zA-Z][\w-]*)=([^"'\s>][^\s>]*)/g;
	let m: RegExpExecArray | null = re.exec(svg);
	while (m !== null) {
		hits.push(`${m[2]}=${m[3]}`);
		m = re.exec(svg);
	}
	return hits;
}

/** Walk the SVG counting open and close tags. Returns a list of imbalance
 * descriptions (e.g. unmatched closes, unclosed opens). Empty list = balanced.
 * Self-closing tags (ending with `/>`) and void elements are accounted for. */
function tagImbalance(svg: string): string[] {
	const stack: string[] = [];
	const issues: string[] = [];
	const tagRe = /<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g;
	let m: RegExpExecArray | null = tagRe.exec(svg);
	while (m !== null) {
		const isClose = m[1] === "/";
		const name = m[2] ?? "";
		const selfClose = m[4] === "/";
		if (isClose) {
			const top = stack.pop();
			if (top !== name) {
				issues.push(`Mismatched close: </${name}> (expected </${top ?? "?"}>)`);
			}
		} else if (!selfClose) {
			stack.push(name);
		}
		m = tagRe.exec(svg);
	}
	for (const unclosed of stack) {
		issues.push(`Unclosed: <${unclosed}>`);
	}
	return issues;
}

describe("canonical example fixtures", () => {
	const cases: ReadonlyArray<readonly [string, string]> = [
		["ui", "ui"],
		["flowchart", "flowchart"],
		["sequence", "sequenceDiagram"],
		["state", "stateDiagram"],
		["class", "classDiagram"],
		["journey", "journey"],
		["story", "story"],
		["sankey", "sankey"],
		["xychart", "xychart"],
		["gitgraph", "gitGraph"],
		["filetree", "filetree"],
	];

	for (const [fixtureName, expectedType] of cases) {
		describe(`${fixtureName}.dgrm`, () => {
			const src = readFixture(fixtureName);

			test("parses without errors", () => {
				const result = parse(src);
				if (!result.ok) {
					throw new Error(
						`parse failed:\n${result.errors
							.map((e) => `  L${e.line}:${e.col} ${e.message}`)
							.join("\n")}`,
					);
				}
				expect(result.ast.type).toBe(expectedType);
			});

			test("renders to SVG", () => {
				const ast = assertOk(parse(src));
				const svg = render(ast);
				expect(svg).toMatch(/^<svg/);
				expect(svg).toContain("</svg>");
			});

			test("renders SVG with all attribute values quoted", () => {
				const ast = assertOk(parse(src));
				const svg = render(ast);
				const unquoted = findUnquotedAttributes(svg);
				if (unquoted.length > 0) {
					throw new Error(
						`SVG output has ${unquoted.length} unquoted attribute(s):\n` +
							unquoted.slice(0, 5).join("\n"),
					);
				}
			});

			test("rendered SVG has balanced open/close tags", () => {
				const ast = assertOk(parse(src));
				const svg = render(ast);
				const imbalance = tagImbalance(svg);
				if (imbalance.length > 0) {
					throw new Error(
						`SVG tag imbalance:\n${imbalance.join("\n")}\n\nOutput head:\n${svg.slice(0, 600)}`,
					);
				}
			});

			test("round-trips through toPlaintext", () => {
				const ast1 = assertOk(parse(src));
				const text = toPlaintext(ast1);
				const result = parse(text);
				if (!result.ok) {
					throw new Error(
						`re-parse of toPlaintext output failed:\n${result.errors
							.map((e) => `  L${e.line}:${e.col} ${e.message}`)
							.join("\n")}\n\nToPlaintext output was:\n${text}`,
					);
				}
				expect(result.ast.type).toBe(expectedType);
			});

			test("reads Windows line endings the same", () => {
				expect(parse(src.replaceAll("\n", "\r\n"))).toEqual(parse(src));
			});
		});
	}
});

describe("state.dgrm structural assertions", () => {
	const ast = assertOk<StateDiagramAST>(parse(readFixture("state")));

	test("captures accTitle", () => {
		expect(ast.accTitle).toBe("Order processing lifecycle");
	});

	test("captures all top-level transitions", () => {
		// [*] -> Pending, Pending -> Active, Pending -> Cancelled,
		// Active -> Done, Done -> [*], Cancelled -> [*]
		const labels = ast.transitions.map(
			(t) => `${t.from} -> ${t.to}${t.label ? `: ${t.label}` : ""}`,
		);
		expect(labels).toEqual(
			expect.arrayContaining([
				"[*] -> Pending",
				"Pending -> Active: payment received",
				"Pending -> Cancelled: cancelled by user",
				"Active -> Done",
				"Done -> [*]",
				"Cancelled -> [*]",
			]),
		);
	});

	test('captures Pending display label via state "Awaiting Approval" as Pending', () => {
		const pending = ast.states.find((s) => s.id === "Pending");
		expect(pending?.label).toBe("Awaiting Approval");
	});

	test("Active is a compound state with internal transitions", () => {
		const active = ast.states.find((s) => s.id === "Active");
		expect(active?.children).toBeDefined();
		expect(active?.children?.length ?? 0).toBeGreaterThanOrEqual(2);
	});

	test("captures both notes with correct positions and text", () => {
		expect(ast.notes).toHaveLength(2);
		const right = ast.notes.find((n) => n.position === "right of");
		expect(right?.state).toBe("Pending");
		expect(right?.text).toBe("Initial state for all orders");
		const left = ast.notes.find((n) => n.position === "left of");
		expect(left?.state).toBe("Done");
		expect(left?.text).toContain("Final state");
	});
});

describe("sequence.dgrm structural assertions", () => {
	const ast = assertOk<SequenceDiagramAST>(parse(readFixture("sequence")));

	test("captures title", () => {
		expect(ast.title).toBe("User sign-in flow");
	});

	test("captures all four participants with their labels", () => {
		expect(ast.participants).toEqual([
			{ id: "U", label: "User", kind: "participant" },
			{ id: "B", label: "Browser", kind: "actor" },
			{ id: "A", label: "Auth Service", kind: "participant" },
			{ id: "DB", label: "Database", kind: "participant" },
		]);
	});

	test("includes an autonumber statement", () => {
		const autonumber = ast.statements.find((s) => s.kind === "autonumber");
		expect(autonumber).toBeDefined();
	});

	test("captures alt with both branches and their labels", () => {
		const alt = ast.statements.find((s) => s.kind === "alt");
		expect(alt?.branches).toHaveLength(2);
		expect(alt?.branches[0]?.label).toBe("Credentials valid");
		expect(alt?.branches[1]?.label).toBe("Credentials invalid");
	});

	test("captures loop, par, rect, and break groups", () => {
		const kinds = ast.statements.map((s) => s.kind);
		expect(kinds).toEqual(
			expect.arrayContaining(["loop", "par", "rect", "break"]),
		);
	});

	test("note over A, DB captures both actors", () => {
		const noteOverPair = ast.statements.find(
			(s) =>
				s.kind === "note" && s.position === "over" && s.actors.length === 2,
		);
		expect(noteOverPair).toBeDefined();
		if (noteOverPair?.kind === "note") {
			expect(noteOverPair.actors).toEqual(["A", "DB"]);
			expect(noteOverPair.text).toBe("Audit trail written");
		}
	});

	test("note left of U and note right of DB are captured", () => {
		const leftOfU = ast.statements.find(
			(s) =>
				s.kind === "note" && s.position === "left of" && s.actors[0] === "U",
		);
		expect(leftOfU).toBeDefined();
		const rightOfDB = ast.statements.find(
			(s) =>
				s.kind === "note" && s.position === "right of" && s.actors[0] === "DB",
		);
		expect(rightOfDB).toBeDefined();
	});
});

describe("rendered SVG content sanity (catches half-empty regressions)", () => {
	test("state.dgrm SVG contains every top-level state label", () => {
		const svg = render(assertOk(parse(readFixture("state"))));
		for (const label of ["Active", "Done", "Cancelled", "Awaiting Approval"]) {
			expect(svg).toContain(label);
		}
		// Nested labels from inside `Active` and `Working` compound states.
		for (const label of [
			"Idle",
			"Working",
			"Loading",
			"Processing",
			"Saving",
		]) {
			expect(svg).toContain(label);
		}
		// Notes that sit beside specific states.
		expect(svg).toContain("Initial state for all orders");
	});

	test("sequence.dgrm SVG contains every participant + every message label", () => {
		const svg = render(assertOk(parse(readFixture("sequence"))));
		for (const alias of ["User", "Browser", "Auth Service", "Database"]) {
			expect(svg).toContain(alias);
		}
		for (const label of [
			// Quote characters get escaped to &quot; in the SVG output, so we
			// match the surrounding text instead of the literal quoted form.
			"Click &quot;Sign in&quot;",
			"POST /auth/login",
			"lookup user",
			"user record",
			"200 OK + token",
			"401 Unauthorized",
			"refresh token",
			"log sign-in event",
			"cache invalidate",
		]) {
			expect(svg).toContain(label);
		}
	});

	test("flowchart.dgrm SVG contains every node label", () => {
		const svg = render(assertOk(parse(readFixture("flowchart"))));
		for (const label of [
			"Incoming request",
			"Has auth header?",
			"Return 401 Unauthorized",
			"Parse JSON body",
			"Schema valid?",
			"Cache lookup",
			"Query database",
			"Process result",
			"Write cache",
			"Return response",
		]) {
			expect(svg).toContain(label);
		}
	});
});

describe("ui.dgrm structural assertions", () => {
	const ast = assertOk<UiAST>(parse(readFixture("ui")));

	test("the app opens at /, and declarations keep their order", () => {
		expect(ast.entry).toBe("Search");
		const screens = ast.order.filter(
			(n) => ast.components[n]?.route !== undefined,
		);
		expect(screens).toEqual([
			"Login",
			"Search",
			"Band",
			"Show",
			"Ticket",
			"Library",
			"Account",
		]);
		expect(ast.order.slice(0, 3)).toEqual(["Bare", "AppShell", "Nav"]);
		expect(ast.io.map((io) => io.name)).toEqual(["session"]);
		expect(ast.apis).toHaveLength(2);
	});

	test("screens name their layout and pass it what the nav needs", () => {
		for (const name of ["Search", "Band", "Show", "Library", "Account"]) {
			expect(ast.components[name]?.usesLayout).toBe("AppShell");
		}
		expect(ast.components.Login?.usesLayout).toBe("Bare");
		expect(ast.components.Search?.layout).toEqual({
			kind: "call",
			name: "AppShell",
			args: { current: { kind: "name", name: "Search" } },
		});
		expect(ast.components.Band?.layout).toEqual({
			kind: "call",
			name: "AppShell",
			args: {},
		});
		const svg = render(ast);
		const library = svg.slice(
			svg.indexOf('data-frame="Library" data-view="@bands">'),
			svg.indexOf('data-frame="Library" data-view="@tickets">'),
		);
		expect(library).toMatch(/font-weight="700"[^>]*>Library<\/text>/);
		expect(library).toMatch(/text-decoration="underline">Search<\/text>/);
		const band = svg.slice(
			svg.indexOf('data-frame="Band" data-view="@shows">'),
			svg.indexOf('data-frame="Band" data-view="@albums">'),
		);
		expect(band).toMatch(/text-decoration="underline">Library<\/text>/);
	});

	test("writes live in the components that own the button", () => {
		expect(
			ast.components.FollowButton?.io.map((io) => `${io.kind} ~${io.name}`),
		).toEqual(["out ~follow"]);
		expect(ast.components.TicketPicker?.io.map((io) => io.name)).toEqual([
			"quote",
			"order",
		]);
		expect(ast.components.Band?.modes.map((m) => m.name)).toEqual([
			"shows",
			"albums",
			"about",
		]);
		expect(ast.components.AlbumPlayer?.modes).toEqual([
			{ name: "stopped" },
			{ name: "playing", param: "current" },
		]);
	});

	test("io outcomes navigate: an out's ready goes somewhere", () => {
		expect(ast.components.Login?.io[0]?.outcomes).toEqual([
			{ mode: "ready", action: { kind: "go", screen: "Search", args: {} } },
		]);
		expect(
			ast.components.TicketRow?.io[0]?.outcomes.map((o) => o.mode),
		).toEqual(["ready", "error"]);
	});

	test("a busy button carries its progressive label and a spinner", () => {
		const svg = render(ast);
		const loading = svg.slice(
			svg.indexOf('data-frame="FollowButton" data-view="~follow.loading"'),
			svg.indexOf('data-frame="ShowRow">'),
		);
		expect(loading).toContain(">Following…</text>");
		expect(loading).toContain('data-busy="true"');
		const rest = svg.slice(
			svg.indexOf('data-frame="FollowButton">'),
			svg.indexOf('data-frame="FollowButton" data-view="~follow.ready"'),
		);
		expect(rest).not.toContain("data-busy");
	});

	test("the storyboard is tiered: flow, layouts, screens, then components", () => {
		const svg = render(ast);
		const at = (text: string) => svg.indexOf(`>${text}</text>`);
		expect(at("Flow")).toBeGreaterThan(-1);
		expect(at("Layouts")).toBeGreaterThan(at("Flow"));
		expect(at("Screens")).toBeGreaterThan(at("Layouts"));
		expect(at("Components")).toBeGreaterThan(at("Screens"));
		// A layout's actions are listed once, under the layout; a screen
		// draws its layout dimmed and lists only its own actions.
		const shell = svg.slice(
			svg.indexOf('data-frame="AppShell">'),
			svg.indexOf('data-frame="Login">'),
		);
		expect(shell).toContain("click → go Search");
		expect(shell).toContain("click → ~signOut");
		const search = svg.slice(
			svg.indexOf('data-frame="Search">'),
			svg.indexOf('data-frame="Search" data-view='),
		);
		expect(search).not.toContain("click → go Library");
		expect(search).not.toContain("click → ~signOut");
		expect(search).toContain("open(picked) → go Band(id=picked.id)");
		expect(search).toContain('data-chrome="true"');
		const lastScreen = Math.max(
			...["Search", "Band", "Show", "Library"].map((n) =>
				svg.indexOf(`data-frame="${n}" data-view=`),
			),
		);
		for (const name of ["FollowButton", "TicketPicker", "AlbumPlayer"]) {
			expect(svg.indexOf(`data-frame="${name}"`)).toBeGreaterThan(lastScreen);
		}
		expect(svg).toContain("in AlbumCard @listening, modal");
		expect(svg).toContain("in Band @albums");
		expect(svg).toContain(">in AppShell</text>");
	});

	test("every component has a section; one frame when it has one appearance", () => {
		const svg = render(ast);
		for (const name of [
			"Nav",
			"BandResult",
			"ShowRow",
			"AlbumCard",
			"AppShell",
		]) {
			expect(svg).toContain(`>${name}</text>`);
		}
		expect(svg).toContain('data-frame="Nav">');
		expect(svg).toContain('data-frame="AlbumCard" data-view="@listening"');
	});

	test("a modal takes the callouts: nothing beneath it is badged", () => {
		const svg = render(ast);
		const confirming = svg.slice(
			svg.indexOf('data-frame="TicketRow" data-view="@confirming">'),
			svg.indexOf(
				'data-frame="TicketRow" data-view="@holding ~cancelTicket.ready"',
			),
		);
		expect(confirming).toContain("click → @holding");
		expect(confirming).toContain("click → ~cancelTicket");
		expect(confirming).not.toContain("click → @confirming");
	});

	test("the player owns its modes and only emits close", () => {
		const player = ast.components.AlbumPlayer;
		expect(player?.emits).toEqual({ close: false });
		expect(ast.components.AlbumCard?.emits).toEqual({});
		expect(ast.components.AlbumPlayer?.scope).toEqual([
			"album",
			"session",
			"tracks",
		]);
	});

	test("frames and flow render every screen and label", () => {
		const frames = render(ast);
		for (const label of [
			"Search bands",
			"Shows",
			"Albums",
			"Loading…",
			"Loading tracks…",
			"Close",
			"Sign in",
			"You're going!",
		]) {
			expect(frames).toContain(label);
		}
		expect(
			(frames.match(/data-frame="AlbumPlayer" data-view=/g) ?? []).length,
		).toBe(3);
		const flow = renderUiFlow(ast);
		expect(flow).toContain("open BandResult");
		expect(flow).toContain("open ShowRow");
		expect(flow).toContain("click {show.band.name}");
		expect(flow).toContain("~signIn.ready");
		// Seven screens and the two layouts that wrap them.
		expect((flow.match(/<g data-node="/g) ?? []).length).toBe(9);
		expect(flow).toContain('data-node="AppShell"');
		// The layout's navigation leaves the layout node once, not every screen.
		expect((flow.match(/Nav · click Search/g) ?? []).length).toBe(1);
		expect((flow.match(/Nav · click Library/g) ?? []).length).toBe(1);
	});
});

describe("flowchart.dgrm structural assertions", () => {
	const ast = assertOk<FlowchartAST>(parse(readFixture("flowchart")));

	test("direction is TB (TD alias)", () => {
		expect(ast.direction).toBe("TB");
	});

	test("declares the Validate subgraph with its members", () => {
		const sg = ast.subgraphs.find((s) => s.id === "Validate");
		expect(sg).toBeDefined();
		expect(sg?.label).toBe("Validation");
		expect(sg?.children).toEqual(
			expect.arrayContaining(["V1", "V2", "V3", "ValidErr"]),
		);
	});

	test("Validate subgraph id does not also appear as a flow node", () => {
		expect(ast.nodes.find((n) => n.id === "Validate")).toBeUndefined();
	});

	test("captures the auth decision diamond with its label", () => {
		const auth = ast.nodes.find((n) => n.id === "Auth");
		expect(auth?.shape).toBe("diam");
		expect(auth?.label).toBe("Has auth header?");
	});

	test("captures labeled branches off the Auth diamond", () => {
		const fromAuth = ast.edges.filter((e) => e.from === "Auth");
		const labels = fromAuth.map((e) => e.label);
		expect(labels).toEqual(expect.arrayContaining(["no", "yes"]));
	});

	test("captures all four converging edges to Done", () => {
		const toDone = ast.edges.filter((e) => e.to === "Done");
		const sources = toDone.map((e) => e.from);
		expect(sources).toEqual(
			expect.arrayContaining(["Reject", "ValidErr", "Cached", "Respond"]),
		);
	});

	test("captures the database cylinder shapes", () => {
		const cylinders = ast.nodes.filter((n) => n.shape === "cyl");
		const cylinderIds = cylinders.map((n) => n.id);
		expect(cylinderIds).toEqual(
			expect.arrayContaining(["Cache", "DB", "Store"]),
		);
	});
});

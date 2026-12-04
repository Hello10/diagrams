/**
 * What the StoryParser reads, field by field, and what it reports for
 * source that is not a story.
 */

import { StoryParser } from "./StoryParser.ts";
import { type StoryAST, type StoryExpr, storyRuns } from "./storyTypes.ts";

const HEAD = ["story", "persona: Author", "action: write", "benefit: ship"];

/** A story with one scenario holding `steps`. */
function story(...steps: string[]): string {
	return [...HEAD, "", "scenario: Example", ...steps.map((s) => `  ${s}`)].join(
		"\n",
	);
}

function astOf(src: string): StoryAST {
	const result = new StoryParser(src).parse();
	if (!result.ok) {
		throw new Error(
			`Parse failed: ${result.errors.map((e) => e.message).join("; ")}`,
		);
	}
	return result.ast;
}

/** The errors of a source that does not parse, as `line:col message`. */
function errorsOf(src: string): string[] {
	const result = new StoryParser(src).parse();
	if (result.ok) throw new Error("Expected the parse to fail.");
	return result.errors.map((e) => `${e.line}:${e.col} ${e.message}`);
}

/** A step's expression written out with every group in brackets, so a
 * test shows how it was grouped. */
function shape(expr: StoryExpr): string {
	if (expr.kind !== "condition") {
		return `${expr.kind}[${expr.items.map(shape).join(" | ")}]`;
	}
	return expr.parts
		.map((part) => {
			if (part.kind === "text") return part.text;
			if (part.kind === "not") return "!";
			if (part.kind === "group") return `{${shape(part.expr)}}`;
			if (part.kind === "element") return `<${part.interface}:${part.element}>`;
			return `<${part.type}=${part.id}>`;
		})
		.join(" ");
}

const given = (text: string) =>
	shape(
		astOf(story(`given: ${text}`, "when: it runs", "then: it works"))
			.scenarios[0]?.given as StoryExpr,
	);

describe("a story", () => {
	test("has a persona, an action, a benefit, and scenarios", () => {
		const ast = astOf(story("given: a", "when: b", "then: c"));
		expect(ast.type).toBe("story");
		expect(ast.persona).toEqual([{ kind: "text", text: "Author" }]);
		expect(ast.action).toEqual([{ kind: "text", text: "write" }]);
		expect(ast.benefit).toEqual([{ kind: "text", text: "ship" }]);
		expect(ast.scenarios).toHaveLength(1);
		expect(ast.scenarios[0]?.name).toBe("Example");
	});

	test("a persona can be a reference", () => {
		const ast = astOf(
			["story", "persona: &persona(visitor)", "action: a", "benefit: b"].join(
				"\n",
			),
		);
		expect(ast.persona).toEqual([
			{ kind: "reference", type: "persona", id: "visitor" },
		]);
	});

	test("needs all three lines", () => {
		expect(errorsOf("story\npersona: Author\naction: write")).toEqual([
			"2:1 A story needs persona:, action:, and benefit:. Missing: benefit.",
		]);
	});

	test("starts with story, alone on its line", () => {
		expect(errorsOf(HEAD.slice(1).join("\n"))).toEqual([
			"1:1 A story starts with story.",
		]);
		expect(
			errorsOf(["story persona: Author", ...HEAD.slice(2)].join("\n"))[0],
		).toBe(
			'1:7 Unexpected "persona:" after story: the fields start on the next line.',
		);
	});

	test("each of the three is written once, before the scenarios", () => {
		expect(errorsOf([...HEAD, "persona: Again"].join("\n"))).toEqual([
			"5:1 persona: is written once.",
		]);
		expect(
			errorsOf(
				[
					"story",
					"persona: Author",
					"action: write",
					"scenario: One",
					"  given: a",
					"  when: b",
					"  then: c",
					"benefit: late",
				].join("\n"),
			),
		).toEqual([
			"8:1 benefit: comes before the scenarios.",
			"2:1 A story needs persona:, action:, and benefit:. Missing: benefit.",
		]);
	});

	test("a line with no keyword carries on the field before it", () => {
		const ast = astOf(
			story("given: a person", "  who has an account", "when: b", "then: c"),
		);
		expect(shape(ast.scenarios[0]?.given as StoryExpr)).toBe(
			"a person who has an account",
		);
	});

	test("a line with no keyword and no field before it is an error", () => {
		expect(
			errorsOf(["story", "hello there", ...HEAD.slice(1)].join("\n"))[0],
		).toMatch(/^2:1 Unexpected "hello": a line starts with persona:, /);
	});
});

describe("a scenario", () => {
	test("is automated unless tagged manual", () => {
		const ast = astOf(
			[
				...HEAD,
				"scenario: One",
				"  given: a",
				"  when: b",
				"  then: c",
				"scenario: @manual Two",
				"  given: a",
				"  when: b",
				"  then: c",
				"scenario: @automated Three",
				"  given: a",
				"  when: b",
				"  then: c",
			].join("\n"),
		);
		expect(ast.scenarios.map((s) => `${s.name}=${s.verification}`)).toEqual([
			"One=automated",
			"Two=manual",
			"Three=automated",
		]);
	});

	test("takes several acts, each a when and its then", () => {
		const ast = astOf(
			story(
				"given: a",
				"when: b",
				"then: c",
				"emits: one.happened(id)",
				"when: d",
				"then: e",
				"emits: two.happened(id, at)",
				"emits: three.happened",
			),
		);
		const acts = ast.scenarios[0]?.acts ?? [];
		expect(acts.map((act) => [shape(act.when), shape(act.then)])).toEqual([
			["b", "c"],
			["d", "e"],
		]);
		expect(acts.map((act) => act.emits)).toEqual([
			[{ name: "one.happened", fields: ["id"] }],
			[
				{ name: "two.happened", fields: ["id", "at"] },
				{ name: "three.happened", fields: [] },
			],
		]);
	});

	test("steps are given, then when and then in pairs", () => {
		const message =
			"Scenario Example: steps must be given, then when and then in pairs.";
		expect(errorsOf(story("when: b", "given: a", "then: c"))).toEqual([
			`7:3 ${message}`,
		]);
		expect(errorsOf(story("given: a", "when: b"))).toEqual([`6:1 ${message}`]);
		expect(
			errorsOf(story("given: a", "when: b", "then: c", "then: d")),
		).toEqual([`10:3 ${message}`]);
		expect(errorsOf(story())).toEqual([`6:1 ${message}`]);
	});

	test("names are unique, and a name is needed", () => {
		const twice = [
			...HEAD,
			"scenario: Same",
			"  given: a",
			"  when: b",
			"  then: c",
			"scenario: Same",
			"  given: a",
			"  when: b",
			"  then: c",
		].join("\n");
		expect(errorsOf(twice)).toEqual(["9:1 Two scenarios are named Same."]);
		expect(errorsOf([...HEAD, "scenario:"].join("\n"))).toEqual([
			"5:1 Expected a scenario name.",
		]);
	});

	test("an unknown tag is an error", () => {
		expect(
			errorsOf([...HEAD, "scenario: @later One", "  given: a"].join("\n"))[0],
		).toBe('5:11 "@later" is not a verification: write @automated or @manual.');
	});

	test("emits follows a then, and is name(field, field)", () => {
		expect(
			errorsOf(story("given: a", "emits: x.y(a)", "when: b", "then: c")),
		).toEqual(["8:3 emits: follows the then: it happens at."]);
		expect(
			errorsOf(story("given: a", "when: b", "then: c", "emits: not an event")),
		).toEqual(["10:10 Expected an event as name(field, field)."]);
	});

	test("a step outside a scenario is an error", () => {
		expect(errorsOf([...HEAD, "given: a"].join("\n"))).toEqual([
			"5:1 given: belongs to a scenario.",
		]);
	});
});

describe("a step", () => {
	test("AND binds tighter than OR", () => {
		expect(given("a AND b OR c AND d")).toBe("or[and[a | b] | and[c | d]]");
	});

	test("parens group", () => {
		expect(given("a AND (b OR c)")).toBe("and[a | {or[b | c]}]");
		expect(given("a person who is (an admin OR an owner)")).toBe(
			"a person who is {or[an admin | an owner]}",
		);
	});

	test("NOT stays where it is written", () => {
		expect(given("an account that is NOT confirmed")).toBe(
			"an account that is ! confirmed",
		);
		expect(given("a person who is NOT (an admin OR an owner)")).toBe(
			"a person who is ! {or[an admin | an owner]}",
		);
	});

	test("only capitals are operators", () => {
		expect(given("a persona and an action or not")).toBe(
			"a persona and an action or not",
		);
	});

	test("parens around plain text are text", () => {
		expect(given("a list (if any) of items")).toBe("a list (if any) of items");
	});

	test("text in quotes or a code span is text whatever it holds", () => {
		expect(given('a message "this AND (that" shown')).toBe(
			'a message "this AND (that" shown',
		);
		expect(given("a line `a OR b` in it")).toBe("a line `a OR b` in it");
	});

	test("reads references, with a qualifier", () => {
		const ast = astOf(
			story(
				"given: a person on &&app(Dashboard #new-project)",
				"when: they call &&api(Mutation.create(input))@next",
				"then: &feature(api.search)@2 runs.",
			),
		);
		const scenario = ast.scenarios[0];
		expect(scenario?.given).toEqual({
			kind: "condition",
			parts: [
				{ kind: "text", text: "a person on" },
				{
					kind: "element",
					interface: "app",
					element: "Dashboard #new-project",
				},
			],
		});
		expect(scenario?.acts[0]?.when).toEqual({
			kind: "condition",
			parts: [
				{ kind: "text", text: "they call" },
				{
					kind: "element",
					interface: "api",
					element: "Mutation.create(input)",
					qualifier: "next",
				},
			],
		});
		expect(scenario?.acts[0]?.then).toEqual({
			kind: "condition",
			parts: [
				{
					kind: "reference",
					type: "feature",
					id: "api.search",
					qualifier: "2",
				},
				{ kind: "text", text: "runs." },
			],
		});
	});

	test("a qualifier may have a full stop against it", () => {
		const ast = astOf(
			story("given: a", "when: b", "then: they are on &&app(Home)@next."),
		);
		expect(ast.scenarios[0]?.acts[0]?.then).toEqual({
			kind: "condition",
			parts: [
				{ kind: "text", text: "they are on" },
				{
					kind: "element",
					interface: "app",
					element: "Home",
					qualifier: "next",
				},
				{ kind: "text", text: "." },
			],
		});
	});

	test("warns when an operator has punctuation against it", () => {
		const result = new StoryParser(
			story("given: a OR, failing that, b", "when: c", "then: d"),
		).parse();
		expect(result.ok && result.warnings?.map((w) => w.message)).toEqual([
			'"OR," is read as text: an operator stands on its own.',
		]);
	});

	test("reports what is missing", () => {
		const errors = (text: string) =>
			errorsOf(story(`given: ${text}`, "when: b", "then: c")).map((e) =>
				e.replace(/^\d+:\d+ /, ""),
			);
		expect(errors("")).toEqual(["Expected text after given:."]);
		expect(errors("AND b")).toEqual(["Expected a condition before AND."]);
		expect(errors("a OR")).toEqual(["Expected a condition."]);
		expect(errors("a AND NOT")).toEqual(["Expected a condition after NOT."]);
		expect(errors("a (b OR c")).toEqual(['"(" is never closed.']);
		expect(errors("a OR b) c")).toEqual(['Unexpected ")".']);
	});
});

describe("how many times a scenario's test runs", () => {
	const runs = (...steps: string[]) =>
		storyRuns(astOf(story(...steps)).scenarios[0] as never);

	test("once with no OR", () => {
		expect(runs("given: a AND b", "when: c", "then: d")).toBe(1);
	});

	test("once per combination of alternatives in given and when", () => {
		expect(
			runs(
				"given: a person who is (an admin OR an owner)",
				"when: press Delete OR click Archive",
				"then: d",
			),
		).toBe(4);
		expect(
			runs(
				"given: a",
				"when: b OR c",
				"then: d",
				"when: e OR f OR g",
				"then: h",
			),
		).toBe(6);
	});

	test("an OR in then, or under NOT, is not a branch", () => {
		expect(runs("given: a", "when: b", "then: c OR d")).toBe(1);
		expect(
			runs(
				"given: a person who is NOT (an admin OR an owner)",
				"when: b",
				"then: c",
			),
		).toBe(1);
	});
});

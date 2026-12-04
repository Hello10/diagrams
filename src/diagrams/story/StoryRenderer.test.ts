/**
 * What the StoryRenderer draws, and the source it writes back.
 */

import { parse, render, toPlaintext } from "../../api.ts";
import { highlightSpans } from "../../highlight.ts";
import { assertOk } from "../../testUtils.ts";
import { StoryDiagram } from "./StoryDiagram.ts";
import type { StoryAST } from "./storyTypes.ts";

const SOURCE = [
	"story",
	"persona: &persona(visitor)",
	"action: sign up",
	"benefit: start within a minute",
	"",
	"scenario: Sign up",
	"  given: a person who is NOT (an admin OR an owner)",
	"  when: they press Enter OR click &&app(SignUp #submit)",
	"  then: an account exists AND they are on &&app(Dashboard)@next",
	"  emits: account.created(account)",
	"  when: they open the link",
	"  then: the account is confirmed",
	"",
	"scenario: @manual Reads well",
	"  given: an account",
	"  when: the email arrives",
	'  then: it says "Welcome (and hello)."',
].join("\n");

const ast = () => assertOk<StoryAST>(parse(SOURCE));

describe("story rendering", () => {
	test("is detected by its first line", () => {
		expect(ast().type).toBe("story");
	});

	test("draws a box for the given and for each when and then", () => {
		const svg = render(ast());
		expect(svg.match(/>GIVEN</g)).toHaveLength(2);
		expect(svg.match(/>WHEN</g)).toHaveLength(3);
		expect(svg.match(/>THEN</g)).toHaveLength(3);
	});

	test("names each scenario, with how it is verified and how often it runs", () => {
		const svg = render(ast());
		expect(svg).toContain('data-scenario="Sign up"');
		expect(svg).toContain(">automated · 2 runs<");
		expect(svg).toContain(">manual<");
	});

	test("draws AND, OR, and NOT", () => {
		const svg = render(ast());
		expect(svg.match(/>AND</g)).toHaveLength(1);
		expect(svg.match(/>OR</g)).toHaveLength(2);
		expect(svg.match(/>NOT</g)).toHaveLength(1);
	});

	test("frames a group, and an alternative that is several conditions", () => {
		const frames = (step: string) => {
			const source = [
				"story",
				"persona: a",
				"action: b",
				"benefit: c",
				"scenario: One",
				`  given: ${step}`,
				"  when: d",
				"  then: e",
			].join("\n");
			const svg = render(assertOk(parse(source)));
			// A frame is filled and has a stroke; the story's band has none.
			return (svg.match(/<rect [^>]*fill="#f3f4f6" stroke=/g) ?? []).length;
		};
		expect(frames("a AND b")).toBe(0);
		expect(frames("a OR b")).toBe(0);
		expect(frames("a AND (b OR c)")).toBe(1);
		expect(frames("a AND b OR c AND d")).toBe(2);
		expect(frames("a AND b OR c")).toBe(1);
	});

	test("marks what it draws with what it is", () => {
		const svg = render(ast());
		expect(svg).toContain('data-element="app · SignUp #submit"');
		expect(svg).toContain('data-element="app · Dashboard @next"');
		expect(svg).toContain('data-reference="persona · visitor"');
		expect(svg).toContain('data-event="account.created"');
	});

	test("links nothing unless told where things are", () => {
		expect(render(ast())).not.toContain("<a ");
	});

	test("wraps a drawn thing in the link its identity is given", () => {
		const seen: string[] = [];
		const svg = render(ast(), {
			link: (identity) => {
				seen.push(
					Object.values(identity)
						.filter((value) => value !== undefined)
						.join("/"),
				);
				if (identity.kind === "element") {
					return {
						href: `/screens/${identity.interface}?at=${identity.element}`,
						title: "Open the screen",
					};
				}
				return identity.kind === "scenario" ? "/scenarios" : undefined;
			},
		});
		expect(seen).toEqual([
			"reference/persona/visitor",
			"scenario/Sign up",
			"element/app/SignUp #submit",
			"element/app/Dashboard/next",
			"event/account.created",
			"scenario/Reads well",
		]);
		expect(svg).toContain(
			'<a href="/screens/app?at=SignUp #submit"><title>Open the screen</title>',
		);
		expect(svg.match(/<a href="\/scenarios">/g)).toHaveLength(2);
		expect(svg.match(/<a /g)).toHaveLength(4);
	});

	test("a column widens to fit a reference that cannot wrap", () => {
		const wide = SOURCE.replace(
			"&&app(SignUp #submit)",
			"&&app(SignUpWithAVeryLongScreenNameIndeed #submit-the-form)",
		);
		const width = (svg: string) => Number(/width="(\d+)"/.exec(svg)?.[1]);
		expect(width(render(assertOk(parse(wide))))).toBeGreaterThan(
			width(render(ast())),
		);
	});

	test("writes the source back, and reads it the same again", () => {
		const text = toPlaintext(ast());
		expect(text).toBe(SOURCE);
		expect(assertOk(parse(text))).toEqual(ast());
	});
});

describe("story highlighting", () => {
	test("says what each stretch of a scenario is", () => {
		const text = SOURCE.split("\n").slice(0, 10).join("\n");
		const spans = highlightSpans(text, new StoryDiagram().highlight(text));
		const line = (n: number) =>
			spans
				.filter((s) => s.line === n)
				.map((s) => `${s.kind}:${text.slice(s.from, s.to)}`);
		expect(line(1)).toEqual(["keyword:story"]);
		expect(line(2)).toEqual(["keyword:persona", "type:&persona(visitor)"]);
		expect(line(6)).toEqual(["keyword:scenario", "type:Sign up"]);
		expect(line(7)).toEqual([
			"keyword:given",
			"label:a",
			"label:person",
			"label:who",
			"label:is",
			"operator:NOT",
			"operator:(",
			"label:an",
			"label:admin",
			"operator:OR",
			"label:an",
			"label:owner",
			"operator:)",
		]);
		expect(line(8).slice(-2)).toEqual([
			"label:click",
			"handle:&&app(SignUp #submit)",
		]);
		expect(line(10)).toEqual([
			"keyword:emits",
			"event:account.created",
			"property:(account)",
		]);
	});
});

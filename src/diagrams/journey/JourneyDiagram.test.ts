/**
 * The journey diagram through the public API: detection, front matter,
 * the round trip through `toPlaintext`, and every example in Mermaid's
 * user journey documentation.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { highlight, parse, render, toPlaintext } from "../../api.ts";
import { registerDiagram } from "../../registry.ts";
import { assertOk } from "../../testUtils.ts";
import { JourneyDiagram } from "./JourneyDiagram.ts";
import type { JourneyDiagramAST } from "./journeyTypes.ts";

const journey = new JourneyDiagram();

beforeAll(() => {
	registerDiagram(journey);
});

const here = dirname(fileURLToPath(import.meta.url));

/** `source`, written back out and read again. */
function roundTrip(source: string): {
	ast: JourneyDiagramAST;
	text: string;
	again: JourneyDiagramAST;
} {
	const ast = assertOk<JourneyDiagramAST>(parse(source));
	const text = toPlaintext(ast);
	return { ast, text, again: assertOk<JourneyDiagramAST>(parse(text)) };
}

describe("journey detect()", () => {
	test('detects "journey"', () => {
		expect(journey.detect("journey")).toBe(true);
		expect(journey.detect("    journey")).toBe(true);
		expect(journey.detect("journey title My day")).toBe(true);
	});

	test("reads the header in its own case, whole", () => {
		expect(journey.detect("Journey")).toBe(false);
		expect(journey.detect("journeys")).toBe(false);
		expect(journey.detect("sequenceDiagram")).toBe(false);
	});
});

describe("journey through the API", () => {
	test("parse finds the diagram by its header", () => {
		const ast = assertOk<JourneyDiagramAST>(
			parse("journey\n  Make tea: 5: Me"),
		);
		expect(ast.type).toBe("journey");
		expect(render(ast)).toContain("Make tea");
	});

	test("a front matter title names the journey unless it names itself", () => {
		const front = "---\ntitle: From the front\n---\njourney\n  Make tea: 5";
		expect(assertOk(parse(front)).title).toBe("From the front");
		expect(assertOk(parse(`${front}\n  title Its own`)).title).toBe("Its own");
	});

	test("an error under front matter keeps its line in the document", () => {
		const result = parse("---\ntitle: T\n---\njourney\n  Make tea");
		expect(result.ok).toBe(false);
		if (!result.ok)
			expect(result.errors[0]).toMatchObject({ line: 5, col: 11 });
	});
});

describe("journey toPlaintext()", () => {
	test("writes the canonical form", () => {
		const { text } = roundTrip(
			[
				"journey",
				"title My working day",
				"accTitle: A day",
				"Wake up:2",
				"section Go to work",
				"Make tea : 5 : Me",
				"Do work:1:Me,Cat   # hard",
				"section Go home",
			].join("\n"),
		);
		expect(text).toBe(
			[
				"journey",
				"  title My working day",
				"  accTitle: A day",
				"  Wake up: 2",
				"  section Go to work",
				"    Make tea: 5: Me",
				"    Do work: 1: Me, Cat",
				"  section Go home",
			].join("\n"),
		);
	});

	test("what it writes reads back as the same journey", () => {
		for (const source of [
			"journey",
			"journey\n  title Only a title",
			"journey\n  accDescr {\n    Two\n    lines\n  }\n  A: 3",
			"journey\n  A: 1.5\n  B: 5:\n  section S\n  section T\n    C: 2: x, y",
		]) {
			const { ast, again } = roundTrip(source);
			expect(again).toEqual(ast);
		}
	});

	test("text that would end early or mean something else is written as entity codes", () => {
		const source = [
			"journey",
			"  title 50#37; #35;1 #lt;br> a#59;b: c, d",
			"  section A#58; B<br>C #35;2",
			"    Tea#58; milk#44; sugar<br/>#lt;br/>: 3: Smith#44; J, R#58;D, #35;7",
		].join("\n");
		const { ast, text, again } = roundTrip(source);
		expect(ast.title).toBe("50% #1 <br> a;b: c, d");
		expect(ast.sections[0]?.name).toBe("A: B\nC #2");
		expect(ast.sections[0]?.tasks[0]).toEqual({
			name: "Tea: milk, sugar\n<br/>",
			score: 3,
			actors: ["Smith, J", "R:D", "#7"],
		});
		expect(text).toBe(
			[
				"journey",
				"  title 50% #35;1 #lt;br> a#59;b: c, d",
				"  section A#58; B<br/>C #35;2",
				"    Tea#58; milk, sugar<br/>#lt;br/>: 3: Smith#44; J, R#58;D, #35;7",
			].join("\n"),
		);
		expect(again).toEqual(ast);
	});

	test("a task whose name would read as another statement keeps its name", () => {
		const source = [
			"journey",
			"  #116;itle fight: 5",
			"  #83;ection eight: 4",
			"  #74;ourney home: 3",
			"  #97;ccDescr { x: 2",
			"  #37;% off: 1",
			"  title: 5",
			"  section: 4",
		].join("\n");
		const { ast, text, again } = roundTrip(source);
		expect(ast.title).toBeUndefined();
		expect(ast.sections).toHaveLength(1);
		expect(ast.sections[0]?.tasks.map((task) => task.name)).toEqual([
			"title fight",
			"Section eight",
			"Journey home",
			"accDescr { x",
			"%% off",
			"title",
			"section",
		]);
		expect(text.split("\n").slice(1, 6)).toEqual([
			"  #116;itle fight: 5",
			"  #83;ection eight: 4",
			"  #74;ourney home: 3",
			"  #97;ccDescr { x: 2",
			"  #37;% off: 1",
		]);
		expect(again).toEqual(ast);
	});
});

describe("Mermaid's user journey documentation", () => {
	const doc = readFileSync(resolve(here, "fixtures/userJourney.md"), "utf8");
	const examples = [...doc.matchAll(/```mermaid-example\n([\s\S]*?)```/g)].map(
		(m) => m[1] ?? "",
	);

	test("has the examples this was written against", () => {
		expect(examples).toHaveLength(1);
	});

	test.each(examples.map((source, i) => [i + 1, source] as const))(
		"example %i parses, renders, highlights, and writes back",
		(_, source) => {
			const { ast, again } = roundTrip(source);
			expect(again).toEqual(ast);
			expect(render(ast)).toContain("</svg>");
			// Everything in it but space is highlighted as something.
			const painted = new Set(
				highlight(source).flatMap((span) =>
					Array.from({ length: span.to - span.from }, (_, i) => span.from + i),
				),
			);
			const bare = [...source.matchAll(/\S/g)].filter(
				(m) => !painted.has(m.index),
			);
			expect(bare).toEqual([]);
		},
	);

	test("the first example is read as written", () => {
		expect(assertOk<JourneyDiagramAST>(parse(examples[0] ?? ""))).toEqual({
			type: "journey",
			title: "My working day",
			accTitle: undefined,
			accDescr: undefined,
			sections: [
				{
					name: "Go to work",
					tasks: [
						{ name: "Make tea", score: 5, actors: ["Me"] },
						{ name: "Go upstairs", score: 3, actors: ["Me"] },
						{ name: "Do work", score: 1, actors: ["Me", "Cat"] },
					],
				},
				{
					name: "Go home",
					tasks: [
						{ name: "Go downstairs", score: 5, actors: ["Me"] },
						{ name: "Sit down", score: 5, actors: ["Me"] },
					],
				},
			],
		});
	});
});

describe("examples/diagrams/journey.dgrm", () => {
	const source = readFileSync(
		resolve(here, "../../../examples/diagrams/journey.dgrm"),
		"utf8",
	);

	test("uses the whole syntax", () => {
		const { ast } = roundTrip(source);
		expect(ast.title).toBeDefined();
		expect(ast.accTitle).toBeDefined();
		expect(ast.accDescr).toContain("\n");
		const tasks = ast.sections.flatMap((section) => section.tasks);
		// A task before any section, one that names nobody, one of two
		// lines, a score between two points, and every whole score.
		expect(ast.sections[0]?.name).toBeUndefined();
		expect(tasks.some((task) => task.actors.length === 0)).toBe(true);
		expect(tasks.some((task) => task.name.includes("\n"))).toBe(true);
		expect(tasks.some((task) => !Number.isInteger(task.score))).toBe(true);
		for (const score of [1, 2, 3, 4, 5]) {
			expect(tasks.map((task) => task.score)).toContain(score);
		}
		// Entity codes, and comments of both kinds.
		expect(source).toMatch(/#\d+;/);
		expect(source).toMatch(/^\s*%%/m);
		expect(source).toMatch(/\S\s+# /);
		expect(highlight(source).some((span) => span.kind === "comment")).toBe(
			true,
		);
	});

	test("writes back to the same journey, and renders", () => {
		const { ast, again } = roundTrip(source);
		expect(again).toEqual(ast);
		expect(render(ast)).toContain("</svg>");
	});
});

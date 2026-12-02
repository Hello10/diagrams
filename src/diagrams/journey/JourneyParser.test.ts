/**
 * What the JourneyParser reads, statement by statement, and what it
 * reports for source that is not a journey.
 */

import { JourneyParser } from "./JourneyParser.ts";
import type { JourneyDiagramAST } from "./journeyTypes.ts";

/** Statements under `journey`, one per line. */
function d(...lines: string[]): string {
	return ["journey", ...lines.map((line) => `  ${line}`)].join("\n");
}

function astOf(src: string): JourneyDiagramAST {
	const result = new JourneyParser(src).parse();
	if (!result.ok) {
		throw new Error(
			`Parse failed: ${result.errors.map((e) => e.message).join("; ")}`,
		);
	}
	return result.ast;
}

/** The errors of a source that does not parse, as `line:col message`. */
function errorsOf(src: string): string[] {
	const result = new JourneyParser(src).parse();
	if (result.ok) throw new Error("Expected the parse to fail.");
	return result.errors.map((e) => `${e.line}:${e.col} ${e.message}`);
}

describe("header", () => {
	test("a journey of nothing but its header", () => {
		expect(astOf("journey")).toEqual({ type: "journey", sections: [] });
	});

	test("a statement may share the header's line", () => {
		expect(astOf("journey title My day").title).toBe("My day");
	});

	test("anything else in its place is an error, and its line is left unread", () => {
		expect(errorsOf("trip\n  Make tea: 5: Me")).toEqual([
			"1:1 A user journey starts with journey.",
		]);
		expect(errorsOf("JOURNEY")).toEqual([
			"1:1 A user journey starts with journey.",
		]);
	});

	test("the header word cannot start a statement, in any case", () => {
		expect(errorsOf(d("Journey home: 5: Me"))).toEqual([
			'2:3 "Journey" starts the diagram, and cannot start a statement or a task name.',
		]);
		expect(astOf(d("journeys: 5: Me")).sections[0]?.tasks[0]?.name).toBe(
			"journeys",
		);
	});
});

describe("title and accessibility", () => {
	test("title takes the rest of its line, colons included", () => {
		expect(astOf(d("title My working day: part 1")).title).toBe(
			"My working day: part 1",
		);
	});

	test("keywords are read in any case", () => {
		const ast = astOf(d("TITLE Loud", "Section One", "AccTitle: Named"));
		expect(ast.title).toBe("Loud");
		expect(ast.accTitle).toBe("Named");
		expect(ast.sections[0]?.name).toBe("One");
	});

	test("accTitle, accDescr on a line, and accDescr as a block", () => {
		expect(
			astOf(d("accTitle: A day", "accDescr: From tea to sofa")),
		).toMatchObject({ accTitle: "A day", accDescr: "From tea to sofa" });
		expect(
			astOf(d("accDescr {", "  A user journey for", "  family shopping", "}"))
				.accDescr,
		).toBe("A user journey for\nfamily shopping");
	});

	test("a statement may follow the block's closing brace", () => {
		const ast = astOf("journey\naccDescr {\n  Shopping\n}title The shops");
		expect(ast).toMatchObject({ accDescr: "Shopping", title: "The shops" });
	});

	test("a block that never closes is an error", () => {
		expect(errorsOf(d("accDescr {", "  Shopping"))).toEqual([
			"2:3 accDescr { has no closing }.",
		]);
	});

	test("title and section with nothing after them are errors", () => {
		expect(errorsOf(d("title"))).toEqual(["2:8 Expected text after title."]);
		expect(errorsOf(d("section"))).toEqual([
			"2:10 Expected text after section.",
		]);
	});
});

describe("sections and tasks", () => {
	test("tasks go into the section above them", () => {
		expect(
			astOf(
				d(
					"section Go to work",
					"  Make tea: 5: Me",
					"  Do work: 1: Me, Cat",
					"section Go home",
					"  Sit down: 5: Me",
				),
			).sections,
		).toEqual([
			{
				name: "Go to work",
				tasks: [
					{ name: "Make tea", score: 5, actors: ["Me"] },
					{ name: "Do work", score: 1, actors: ["Me", "Cat"] },
				],
			},
			{
				name: "Go home",
				tasks: [{ name: "Sit down", score: 5, actors: ["Me"] }],
			},
		]);
	});

	test("tasks before the first section are in a section with no name", () => {
		expect(astOf(d("Wake up: 2: Me", "section Morning")).sections).toEqual([
			{ tasks: [{ name: "Wake up", score: 2, actors: ["Me"] }] },
			{ name: "Morning", tasks: [] },
		]);
	});

	test("a task may name nobody, with the second colon or without it", () => {
		const [section] = astOf(d("C task: 5", "E task: 5:")).sections;
		expect(section?.tasks).toEqual([
			{ name: "C task", score: 5, actors: [] },
			{ name: "E task", score: 5, actors: [] },
		]);
	});

	test("spaces around the colons and commas are no part of what they divide", () => {
		expect(astOf(d("B task:3:Bob ,  Charlie")).sections[0]?.tasks).toEqual([
			{ name: "B task", score: 3, actors: ["Bob", "Charlie"] },
		]);
	});

	test("a score is a number from 1 to 5, whole or not", () => {
		expect(astOf(d("Wait: 2.5: Me")).sections[0]?.tasks[0]?.score).toBe(2.5);
		expect(errorsOf(d("Wait: 0: Me"))).toEqual([
			"2:9 Score 0 is outside 1 to 5.",
		]);
		expect(errorsOf(d("Wait: 5.5: Me"))).toEqual([
			"2:9 Score 5.5 is outside 1 to 5.",
		]);
		expect(errorsOf(d("Wait: good: Me"))).toEqual([
			'2:9 "good" is not a score: a score is a number from 1 to 5.',
		]);
		expect(errorsOf(d("Wait: -1"))).toEqual([
			'2:9 "-1" is not a score: a score is a number from 1 to 5.',
		]);
		expect(errorsOf(d("Wait:"))).toEqual([
			"2:8 Expected a score, a number from 1 to 5.",
		]);
		expect(errorsOf(d("Wait: : Me"))).toEqual([
			"2:9 Expected a score, a number from 1 to 5.",
		]);
	});

	test("a line that is no statement is an error where the colon should be", () => {
		expect(errorsOf(d("Make tea"))).toEqual([
			'2:11 Expected ":" and a score after "Make tea": a task is written name: score: actors.',
		]);
		expect(errorsOf(d(": 5: Me"))).toEqual([
			'2:3 Expected a task name before ":".',
		]);
	});

	test("an empty actor name is an error", () => {
		expect(errorsOf(d("Wait: 3: Me,"))).toEqual([
			"2:15 Expected an actor name.",
		]);
		expect(errorsOf(d("Wait: 3: , Me"))).toEqual([
			"2:12 Expected an actor name.",
		]);
	});

	test("a third colon is an error, not text left out", () => {
		expect(errorsOf(d("Wait: 3: Me: You"))).toEqual([
			'2:14 Unexpected ":": a task is a name, a score, and actors. In a name it is written #58;.',
		]);
		expect(errorsOf(d("section Work: late"))).toEqual([
			'2:15 A section name cannot hold ":": write it #58;.',
		]);
	});

	test("a semicolon ends nothing: it is an error wherever it stands", () => {
		expect(errorsOf("journey;")).toEqual(['1:8 Unexpected ";".']);
		expect(errorsOf(d("Wait: 3; Go: 4"))).toEqual(['2:10 Unexpected ";".']);
		expect(errorsOf(d("title A; B"))).toEqual(['2:10 Unexpected ";".']);
	});

	test("every bad line is reported, and the good ones are still read", () => {
		const result = new JourneyParser(
			d("Make tea", "Go upstairs: 3: Me", "Do work: 9"),
		).parse();
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.map((e) => e.line)).toEqual([2, 4]);
		expect(result.partialAst?.sections[0]?.tasks).toEqual([
			{ name: "Go upstairs", score: 3, actors: ["Me"] },
		]);
	});
});

describe("text", () => {
	test("<br> in any spelling breaks a line in a task's or a section's name", () => {
		const ast = astOf(
			d("section Line1<br>Line2<br/>Line3<BR />Line4", "A<br>B: 3"),
		);
		expect(ast.sections[0]?.name).toBe("Line1\nLine2\nLine3\nLine4");
		expect(ast.sections[0]?.tasks[0]?.name).toBe("A\nB");
	});

	test("a title and an actor's name stay on one line", () => {
		const ast = astOf(d("title One<br>two", "Wait: 3: Big<br/>Bird"));
		expect(ast.title).toBe("One two");
		expect(ast.sections[0]?.tasks[0]?.actors).toEqual(["Big Bird"]);
	});

	test("entity codes are their characters, and can spell what would divide a statement", () => {
		const ast = astOf(
			d(
				"title 100#37; #9829;",
				"section A#58; B",
				"Read #35;1#59;: 4: Smith#44; J",
			),
		);
		expect(ast.title).toBe("100% ♥");
		expect(ast.sections[0]).toEqual({
			name: "A: B",
			tasks: [{ name: "Read #1;", score: 4, actors: ["Smith, J"] }],
		});
	});

	test("a backslash-n is the two characters it is", () => {
		expect(astOf(d("A\\nB: 3")).sections[0]?.tasks[0]?.name).toBe("A\\nB");
	});

	test("an entity code that names no character stays as written, and nothing throws", () => {
		expect(
			astOf(d("#99999999999; #nope;: 3")).sections[0]?.tasks[0]?.name,
		).toBe("#99999999999; #nope;");
	});

	test("a score is read as written: an entity code is not a digit", () => {
		expect(errorsOf(d("Wait: #53;"))).toEqual([
			'2:9 "#53;" is not a score: a score is a number from 1 to 5.',
		]);
	});
});

describe("comments", () => {
	test("a # that starts no entity code starts a comment", () => {
		const ast = astOf(
			d(
				"# a line of its own",
				"title My day # after a title",
				"section Work # after a section",
				"Do work: 1: Me, Cat # after a task",
				"Rest: 5 # after a score",
			),
		);
		expect(ast.title).toBe("My day");
		expect(ast.sections).toEqual([
			{
				name: "Work",
				tasks: [
					{ name: "Do work", score: 1, actors: ["Me", "Cat"] },
					{ name: "Rest", score: 5, actors: [] },
				],
			},
		]);
	});

	test("a comment before the first colon leaves no task", () => {
		expect(errorsOf(d("Task #1: 5: Me"))).toEqual([
			'2:8 Expected ":" and a score after "Task": a task is written name: score: actors.',
		]);
	});

	test("%% comments and directives are no part of the journey", () => {
		const ast = astOf(
			[
				"%%{init: {'theme': 'forest'}}%%",
				"journey %% beside the header",
				"  %% between statements",
				"  Make tea: 5: Me",
			].join("\n"),
		);
		expect(ast.sections[0]?.tasks).toHaveLength(1);
	});

	test("%% after a statement's text is text, as Mermaid reads it", () => {
		expect(
			astOf(d("Wait: 3: Me %% you")).sections[0]?.tasks[0]?.actors,
		).toEqual(["Me %% you"]);
	});

	test("Windows line endings read as ordinary ones", () => {
		expect(astOf("journey\r\n  title T\r\n  A: 5: Me\r\n")).toMatchObject({
			title: "T",
			sections: [{ tasks: [{ name: "A", score: 5, actors: ["Me"] }] }],
		});
	});
});

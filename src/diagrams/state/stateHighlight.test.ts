import { highlight } from "../../api.ts";

/** The spans on the line holding `needle`, as `kind:text`. */
function line(body: string, needle: string): string[] {
	const source = `stateDiagram-v2\n${body}`;
	const lines = source.split("\n");
	const index = lines.findIndex((l) => l.includes(needle));
	const text = lines[index] ?? "";
	return highlight(source)
		.filter((s) => s.line === index + 1)
		.map((s) => `${s.kind}:${text.slice(s.col - 1, s.endCol - 1)}`);
}

describe("state diagram highlighting", () => {
	test("the header is one keyword, with or without -v2", () => {
		expect(highlight("stateDiagram\n  a").map((s) => s.kind)).toEqual([
			"keyword",
			"type",
		]);
		expect(line("  a", "stateDiagram-v2")).toEqual(["keyword:stateDiagram-v2"]);
	});

	test("a description is a label after the state's id", () => {
		expect(line("  s2 : This is a state description", "s2")).toEqual([
			"type:s2",
			"label:This is a state description",
		]);
	});

	test("title is a state like any other", () => {
		expect(line("  title --> Editing", "title")).toEqual([
			"type:title",
			"operator:-->",
			"type:Editing",
		]);
	});

	test("choice, fork, and join markers are keywords", () => {
		expect(line("  state if_state <<choice>>", "if_state")).toEqual([
			"keyword:state",
			"type:if_state",
			"keyword:<<choice>>",
		]);
		expect(line("  state f1 [[fork]]", "f1")).toEqual([
			"keyword:state",
			"type:f1",
			"keyword:[[fork]]",
		]);
	});

	test("::: and the class it gives", () => {
		expect(line("  [*] --> Still:::notMoving", "Still")).toEqual([
			"keyword:[*]",
			"operator:-->",
			"type:Still",
			"operator::::",
			"property:notMoving",
		]);
		expect(line("  Crash:::bad --> [*] : boom", "Crash")).toEqual([
			"type:Crash",
			"operator::::",
			"property:bad",
			"operator:-->",
			"keyword:[*]",
			"label:boom",
		]);
	});

	test("direction, classDef, class, style, and click", () => {
		expect(line("  direction LR", "direction")).toEqual([
			"keyword:direction",
			"keyword:LR",
		]);
		expect(line("  classDef movement font-style:italic;", "classDef")).toEqual([
			"keyword:classDef",
			"property:movement",
			"label:font-style:italic;",
		]);
		expect(line("  class Moving, Crash movement", "class")).toEqual([
			"keyword:class",
			"type:Moving",
			"type:Crash",
			"property:movement",
		]);
		expect(line("  style id1,id2 fill:#bbb", "style")).toEqual([
			"keyword:style",
			"type:id1",
			"type:id2",
			"label:fill:#bbb",
		]);
		expect(line('  click S1 href "https://example.com"', "click")).toEqual([
			"keyword:click",
			"type:S1",
			"keyword:href",
			'string:"https://example.com"',
		]);
	});

	test("a state may be called direction", () => {
		expect(line("  direction --> x", "direction")).toEqual([
			"type:direction",
			"operator:-->",
			"type:x",
		]);
	});

	test("hide empty description and scale", () => {
		expect(line("  hide empty description", "hide")).toEqual([
			"keyword:hide",
			"keyword:empty",
			"keyword:description",
		]);
		expect(line("  scale 350 width", "scale")).toEqual([
			"keyword:scale",
			"data:350",
			"keyword:width",
		]);
	});

	test("a trailing comment is a comment, not text or states", () => {
		expect(line("  A --> B : go %% why", "go")).toEqual([
			"type:A",
			"operator:-->",
			"type:B",
			"label:go",
			"comment:%% why",
		]);
		expect(line("  Moving --> Still %% another comment", "Moving")).toEqual([
			"type:Moving",
			"operator:-->",
			"type:Still",
			"comment:%% another comment",
		]);
	});

	test("keywords in any case, and a state named as", () => {
		expect(line('  State "as" AS as', "State")).toEqual([
			"keyword:State",
			'string:"as"',
			"keyword:AS",
			"type:as",
		]);
		expect(line("  NOTE RIGHT OF s1 : shout", "NOTE")).toEqual([
			"keyword:NOTE",
			"keyword:RIGHT",
			"keyword:OF",
			"type:s1",
			"label:shout",
		]);
	});

	test("the body of a note and of accDescr is text", () => {
		const body = `  note left of s1
    end of the shift
  end note
  accDescr {
    a description
  }
  a --> b`;
		expect(line(body, "end of the shift")).toEqual(["label:end of the shift"]);
		expect(line(body, "end note")).toEqual(["keyword:end note"]);
		expect(line(body, "accDescr")).toEqual(["keyword:accDescr"]);
		expect(line(body, "a description")).toEqual(["label:a description"]);
		expect(line(body, "a --> b")).toEqual(["type:a", "operator:-->", "type:b"]);
	});

	test("a divider between regions is an operator", () => {
		expect(line("  state A {\n    x\n    --\n    y\n  }", "--")).toEqual([
			"operator:--",
		]);
	});
});

import { diagramFence, fencedDiagrams, highlight, parse } from "./index.ts";

describe("diagramFence()", () => {
	test("a dgrm fence holds a diagram its first line picks", () => {
		expect(diagramFence("dgrm")).toEqual({});
		expect(diagramFence(" dgrm flow ")).toEqual({ name: "flow" });
	});

	test("a story fence holds a story", () => {
		expect(diagramFence("story")).toEqual({ type: "story" });
		expect(diagramFence("story checkout")).toEqual({
			type: "story",
			name: "checkout",
		});
	});

	test("any other fence holds no diagram", () => {
		expect(diagramFence("")).toBeUndefined();
		expect(diagramFence("ts")).toBeUndefined();
		expect(diagramFence("mermaid")).toBeUndefined();
		expect(diagramFence("dgrmx")).toBeUndefined();
	});
});

describe("fencedDiagrams()", () => {
	test("finds each diagram with its name and where it starts", () => {
		const markdown = [
			"# Checkout",
			"",
			"```dgrm flow",
			"flowchart TD",
			"  A --> B",
			"```",
			"",
			"```story",
			"persona: Author",
			"```",
		].join("\n");
		expect(fencedDiagrams(markdown)).toEqual([
			{
				name: "flow",
				source: "flowchart TD\n  A --> B",
				line: 4,
				indents: [0, 0],
			},
			{ type: "story", source: "persona: Author", line: 9, indents: [0] },
		]);
	});

	test("passes over other code blocks, and fences written inside one", () => {
		const markdown = [
			"```ts",
			"const a = 1;",
			"```",
			"````md",
			"```dgrm inner",
			"flowchart TD",
			"```",
			"````",
			"Inline ```dgrm not a fence``` here.",
		].join("\n");
		expect(fencedDiagrams(markdown)).toEqual([]);
	});

	test("a tilde fence closes only at tildes", () => {
		const [diagram] = fencedDiagrams("~~~dgrm\nflowchart TD\n```\n~~~\nafter");
		expect(diagram?.source).toBe("flowchart TD\n```");
	});

	test("an indented fence loses its indentation, line by line", () => {
		const markdown = [
			"- A step:",
			"",
			"  ```dgrm",
			"  flowchart TD",
			"    A --> B",
			"",
			" C",
			"  ```",
		].join("\n");
		expect(fencedDiagrams(markdown)).toEqual([
			{
				source: "flowchart TD\n  A --> B\n\nC",
				line: 4,
				indents: [2, 2, 0, 1],
			},
		]);
	});

	test("a block still being typed runs to the end of the document", () => {
		expect(fencedDiagrams("```dgrm\nflowchart TD\n  A --")).toEqual([
			{ source: "flowchart TD\n  A --", line: 2, indents: [0, 0] },
		]);
	});

	test("reads a document with carriage returns", () => {
		const [diagram] = fencedDiagrams("```dgrm flow\r\nflowchart TD\r\n```\r\n");
		expect(diagram).toMatchObject({ name: "flow", line: 2 });
		expect(parse(diagram?.source ?? "").ok).toBe(true);
	});
});

describe("a source whose type is given", () => {
	const story = [
		"persona: Author",
		"action: save a spec",
		"benefit: keep it",
	].join("\n");

	test("is parsed as that type", () => {
		expect(parse(story, "story")).toMatchObject({
			ok: true,
			ast: { type: "story" },
		});
	});

	test("answers in that type's own words when its first line is wrong", () => {
		const loose = parse(story.replace("persona", "persna"));
		const held = parse(story.replace("persona", "persna"), "story");
		expect(loose).toMatchObject({
			ok: false,
			errors: [{ message: expect.stringContaining("Unknown diagram type") }],
		});
		expect(held.ok).toBe(false);
		expect(JSON.stringify(held)).not.toContain("Unknown diagram type");
	});

	test("is highlighted as that type", () => {
		const source = story.replace("persona", "persna");
		expect(highlight(source)).toEqual([]);
		expect(highlight(source, "story").length).toBeGreaterThan(0);
	});

	test("a type no diagram has is an error", () => {
		expect(parse("anything", "memo")).toEqual({
			ok: false,
			errors: [
				{
					message: 'Unknown diagram type "memo"',
					line: 1,
					col: 1,
					severity: "error",
				},
			],
		});
		expect(highlight("anything", "memo")).toEqual([]);
	});
});

import { diagramFence, fencedDiagrams, parse } from "./index.ts";

describe("diagramFence()", () => {
	test("a dgrm fence holds a diagram its first line picks", () => {
		expect(diagramFence("dgrm")).toEqual({});
		expect(diagramFence(" dgrm flow ")).toEqual({ name: "flow" });
	});

	test("any other fence holds no diagram", () => {
		expect(diagramFence("")).toBeUndefined();
		expect(diagramFence("ts")).toBeUndefined();
		expect(diagramFence("mermaid")).toBeUndefined();
		expect(diagramFence("story")).toBeUndefined();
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
			"```dgrm",
			"story",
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
			{ source: "story\npersona: Author", line: 9, indents: [0, 0] },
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

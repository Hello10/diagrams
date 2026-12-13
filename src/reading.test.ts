import { readFileSync } from "node:fs";

import { diagram, read } from "./reading.ts";

describe("read()", () => {
	test("a sound diagram gives its drawing and no problems", () => {
		const reading = read("flowchart TD\n  A --> B");
		expect(reading.svg).toMatch(/^<svg/);
		expect(reading).toMatchObject({ problems: [], failed: false });
	});

	test("a broken diagram gives its errors and what could be drawn", () => {
		const reading = read("flowchart TD\n  A --> B\n  subgraph S");
		expect(reading.failed).toBe(true);
		expect(reading.problems).toEqual([
			expect.objectContaining({ line: 3, severity: "error" }),
		]);
		expect(reading.svg).toContain(">A<");
	});

	test("warnings ride along with the drawing", () => {
		// A ui document that imports one the reading cannot see.
		const source = readFileSync(
			new URL("../examples/diagrams/ui/account.dgrm", import.meta.url),
			"utf8",
		);
		const reading = read(source);
		expect(reading.failed).toBe(false);
		expect(reading.svg).toMatch(/^<svg/);
		expect(reading.problems).toEqual([
			expect.objectContaining({ line: 3, severity: "warning" }),
		]);
	});

	test("source of no known type gives an error and no drawing", () => {
		expect(read("nonsense")).toEqual({
			problems: [expect.objectContaining({ line: 1, col: 1 })],
			failed: true,
		});
	});
});

describe("diagram()", () => {
	test("a sound diagram is its drawing on its paper", () => {
		expect(diagram("flowchart TD\n  A --> B")).toMatch(
			/^<figure class="dgrm" style="[^"]*background:#ffffff"><svg style="[^"]*max-width:100%[^"]*" [\s\S]*<\/svg><\/figure>$/,
		);
	});

	test("as an example it is its source beside its drawing", () => {
		const example = diagram('flowchart TD\n  A --> B["a & b"]', "example");
		expect(example).toMatch(
			/^<dgrm-example><figure class="example">[\s\S]*<\/figure><\/dgrm-example>$/,
		);
		expect(example).toContain(
			'aria-label="Diagram source">flowchart TD\n  A --&gt; B[&quot;a &amp; b&quot;]</div>',
		);
		expect(example).toContain(
			'href="https://diagrams.hello10.com/playground#source=flowchart%20TD',
		);
		expect(example).toMatch(/<div class="drawing"><svg [\s\S]*<\/svg><\/div>/);
	});

	test("a broken diagram throws its errors, each with its line", () => {
		expect(() => diagram("flowchart TD\n  A --> B\n  subgraph S")).toThrow(
			/^diagrams: the source does not draw\n3: /,
		);
	});
});

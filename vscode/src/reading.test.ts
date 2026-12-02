import { readFileSync } from "node:fs";

import { diagramExtensions } from "../../src/index.ts";
import { read } from "./reading.ts";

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
			new URL("../../examples/diagrams/ui/account.dgrm", import.meta.url),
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

describe("the extension manifest", () => {
	test("claims the file extensions the library names", () => {
		const manifest = JSON.parse(
			readFileSync(new URL("../package.json", import.meta.url), "utf8"),
		);
		expect(manifest.contributes.languages[0].extensions).toEqual([
			...diagramExtensions,
		]);
	});
});

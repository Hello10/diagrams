import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The sources the Sankey tests share. */

const here = dirname(fileURLToPath(import.meta.url));

/** Every `mermaid-example` block of Mermaid's Sankey documentation, as
 * copied into `fixtures/`. */
export const docExamples: string[] = [
	...readFileSync(resolve(here, "fixtures/mermaid-sankey.md"), "utf8").matchAll(
		/```mermaid-example\n([\s\S]*?)```/g,
	),
].map((block) => block[1] ?? "");

/** The first of them: the energy flows of a country, 48 nodes and 68
 * links over eight columns. */
export const energy = docExamples[0] ?? "";

/** The worked example the examples viewer shows. */
export const example = readFileSync(
	resolve(here, "../../../examples/diagrams/sankey.dgrm"),
	"utf8",
);

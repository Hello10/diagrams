# Markdown and files

A diagram lives in a file of its own, or in a fenced block of a Markdown document. Either way its first line says what type it is.

## Files

A diagram's file has the extension `.dgrm`. One extension covers every type. `.dgrm.txt` is the same format under a second name, for places that take only `.txt`, such as an upload form or an email attachment.

```ts
import { diagramExtensions, isDiagramPath } from "@hello10/diagrams";

diagramExtensions;                    // [".dgrm", ".dgrm.txt"]
isDiagramPath("flows/sign-in.dgrm");  // true
isDiagramPath("notes.txt");           // false
```

`isDiagramPath` ignores case. The library itself reads strings and never opens a file, so these two are for the host that does.

## Fenced blocks

In Markdown, a diagram is a fenced code block whose fence says `dgrm`.

````md
```dgrm
flowchart TD
  Cart --> Pay
```
````

A second word on the fence line names the diagram, for a host that refers to diagrams by name:

````md
```dgrm checkout
flowchart TD
  Cart --> Pay
```
````

The fence is three or more backticks or tildes. It may be indented, as it is inside a list item, and the indentation is taken off each line of the source.

## Finding the diagrams

`fencedDiagrams` finds every diagram in a Markdown document, in order.

```ts
import { fencedDiagrams, parse } from "@hello10/diagrams";

for (const diagram of fencedDiagrams(markdown)) {
  const result = parse(diagram.source);
}
```

````md
# Checkout

```dgrm flow
flowchart TD
  Cart --> Pay
```
````

```ts
fencedDiagrams(markdown);
// [{ name: "flow", source: "flowchart TD\n  Cart --> Pay", line: 4, indents: [0, 0] }]
```

| Field | What it is |
|-------|------------|
| `source` | The diagram's source, with the fence's indentation taken off |
| `name` | The word after `dgrm`, when there is one |
| `line` | The line of the document the source starts on, from 1 |
| `indents` | How many columns of indentation were taken off each line of the source |

`line` and `indents` place an error or a highlight in the document. An error at `line` and `col` of the source is at line `diagram.line + line - 1` of the document, and at column `col + diagram.indents[line - 1]`.

A block still being typed, with no closing fence yet, runs to the end of the document and is found too. A fence inside another code block is that block's text and is passed over.

## On a docs site

`diagram` turns a diagram's source into what a page shows: its drawing, on its own paper so it reads the same on a light page and a dark one. A source with errors throws, naming each with its line, so the build that draws it fails.

```ts
import { diagram } from "@hello10/diagrams";

diagram("flowchart TD\n  Cart --> Pay"); // '<figure class="dgrm" …><svg …'
```

A page about the source itself shows the source beside the drawing: give `example` as the second argument. The page lays that out with the library's stylesheet, and with `defineExample` the source is an editor in the page, the drawing follows what is typed, and the divider between them is dragged to give either more room. The drawing starts fitted to its pane; the buttons in the pane's corner, or ⌘ or Ctrl with a scroll, zoom it, and a drawing larger than its pane is dragged to move over it.

```ts
import "@hello10/diagrams/example.css";
import { defineExample } from "@hello10/diagrams/example";

defineExample();
```

A site built with [`@diso.io/doc`](https://diso.io/doc) draws every `dgrm` block by giving `diagram` as the block's function:

```ts
import docs from "@diso.io/doc/vite";
import { diagram } from "@hello10/diagrams";

docs({ site: "src/site.ts", blocks: { dgrm: diagram } });
```

A block that opens with `dgrm example` is drawn with its source beside it.

## With a Markdown parser of your own

A host that already parses Markdown has each fence's info string, the text after the backticks. `diagramFence` reads it.

```ts
import { diagramFence } from "@hello10/diagrams";

diagramFence("dgrm");       // {}
diagramFence("dgrm flow");  // { name: "flow" }
diagramFence("ts");         // undefined: the block holds something else
```

With markdown-it, that is a fence rule that draws the block where `diagramFence` returns something and leaves it to the default rule where it does not.

```ts
import { diagramFence, parse, render } from "@hello10/diagrams";

const fence = md.renderer.rules.fence;
md.renderer.rules.fence = (tokens, index, options, env, self) => {
  const token = tokens[index];
  if (!diagramFence(token.info)) return fence(tokens, index, options, env, self);
  const result = parse(token.content);
  const ast = result.ok ? result.ast : result.partialAst;
  return ast ? render(ast) : fence(tokens, index, options, env, self);
};
```

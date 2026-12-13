# Introduction

`@hello10/diagrams` draws diagrams written as text. A diagram is a few lines of plain text. The library reads it into a typed AST, draws the AST as SVG, and writes the AST back as text. It has no runtime dependencies and needs no browser, so it runs in Node, in a Worker, and on a page.

```dgrm
state
  [*] --> Draft
  Draft --> Review: submit
  Review --> Draft: changes requested
  Review --> Published: approve
  Published --> [*]
```

Every example in these pages is live. Edit the source and the drawing follows.

## Diagram types

Each type has one name, in lowercase, and the first line of a diagram is that name.

| Type | First line | Shows |
|------|------------|-------|
| [Class](diagrams/class.md) | `class` | types, their members, and how they relate |
| [File Tree](diagrams/filetree.md) | `filetree` | the files and directories of a project |
| [Flowchart](diagrams/flowchart.md) | `flowchart` | steps and the decisions between them, laid out for you or [placed by hand](diagrams/flowchart.md#placing-nodes) |
| [Git Graph](diagrams/gitgraph.md) | `gitgraph` | commits, branches, and merges |
| [Journey](diagrams/journey.md) | `journey` | the tasks of a journey and how each goes |
| [Sankey](diagrams/sankey.md) | `sankey` | where a quantity goes |
| [Sequence](diagrams/sequence.md) | `sequence` | messages between participants, in order |
| [State](diagrams/state.md) | `state` | the states of a thing and what moves it between them |
| [Story](diagrams/story.md) | `story` | a user story and its scenarios |
| [UI](diagrams/ui.md) | `ui` | an app's screens, what they show, and what a person can do in them |
| [XY Chart](diagrams/xychart.md) | `xychart` | values as bars and lines |

[Overview](guide/overview.md) shows one small diagram of each.

Eight of these are also Mermaid diagram types. The library reads Mermaid's syntax for them, Mermaid's first lines included, so a diagram written for Mermaid is read as it stands. [Mermaid compatibility](guide/mermaid.md) says what is shared and what differs.

## Why it exists

The library was written for a project that needed two kinds of diagram Mermaid does not have: [`ui`](diagrams/ui.md), for an app's screens, and [`story`](diagrams/story.md), for a user story and its scenarios. Adding a diagram type to Mermaid means a grammar, a database, a renderer, detection, theming, configuration, tests and docs inside Mermaid's own repository, and waiting for it to be accepted. A small library that could change as fast as the project did was simpler.

It reads Mermaid's syntax for the types they share, so nothing written for Mermaid is lost. Beside the released Mermaid 12 it also gives:

- **A diagram as data.** `parse` returns a typed AST that a program can read, change and write back as text.
- **Every error, with its place.** Errors come back as a list with lines and columns, beside as much of the diagram as could be read, and `parse` never throws.
- **Drawing anywhere.** `render` returns an SVG string and needs no browser.
- **Nothing to install with it.** No runtime dependencies.

Mermaid 13, in beta as this is written, also draws without a browser and without third-party dependencies.

## Install

```sh
pnpm add @hello10/diagrams
```

## Read, draw, write

```ts
import { parse, render, toPlaintext } from "@hello10/diagrams";

const result = parse(`
state
  [*] --> Draft
  Draft --> Published: approve
`);

if (result.ok) {
  const svg = render(result.ast);        // an SVG string
  const text = toPlaintext(result.ast);  // the diagram, written out in full
} else {
  for (const e of result.errors) console.error(`L${e.line}:${e.col} ${e.message}`);
}
```

`parse` never throws. What it cannot read comes back as errors, each with a line and a column, beside as much of the diagram as it could read. [API](guide/api.md) covers each function, and [Theming](guide/theming.md) the fonts and colours a drawing takes.

## Where diagrams live

A diagram in a file of its own has the extension `.dgrm`. One extension covers every type, because the first line picks the type.

A diagram in a Markdown document is a fenced block. A `dgrm` fence holds a diagram of any type, and a word after it names the diagram.

````md
```dgrm checkout
flowchart TD
  Cart --> Pay
```
````

[Markdown and files](guide/markdown.md) covers finding the diagrams in a document, and [VS Code](guide/vscode.md) the editor extension that colours, checks, and previews them.

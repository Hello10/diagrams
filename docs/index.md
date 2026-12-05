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
| [Class](class.md) | `class` | types, their members, and how they relate |
| [File Tree](filetree.md) | `filetree` | the files and directories of a project |
| [Flowchart](flowchart.md) | `flowchart` | steps and the decisions between them |
| [Git Graph](gitgraph.md) | `gitgraph` | commits, branches, and merges |
| [Journey](journey.md) | `journey` | the tasks of a journey and how each goes |
| [Sankey](sankey.md) | `sankey` | where a quantity goes |
| [Sequence](sequence.md) | `sequence` | messages between participants, in order |
| [State](state.md) | `state` | the states of a thing and what moves it between them |
| [Story](story.md) | `story` | a user story and its scenarios |
| [UI](ui.md) | `ui` | an app's screens, what they show, and what a person can do in them |
| [XY Chart](xychart.md) | `xychart` | values as bars and lines |

[Overview](overview.md) shows one small diagram of each.

Eight of these are also Mermaid diagram types. The library reads Mermaid's syntax for them, Mermaid's first lines included, so a diagram written for Mermaid is read as it stands. [Mermaid compatibility](mermaid.md) says what is shared and what differs.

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

`parse` never throws. What it cannot read comes back as errors, each with a line and a column, beside as much of the diagram as it could read. [API](api.md) covers each function, and [Theming](theming.md) the fonts and colours a drawing takes.

## Where diagrams live

A diagram in a file of its own has the extension `.dgrm`. One extension covers every type, because the first line picks the type.

A diagram in a Markdown document is a fenced block. A `dgrm` fence holds a diagram of any type, and a word after it names the diagram.

````md
```dgrm checkout
flowchart TD
  Cart --> Pay
```
````

[Markdown and files](markdown.md) covers finding the diagrams in a document, and [VS Code](vscode.md) the editor extension that colours, checks, and previews them.

# Mermaid compatibility

Eight of the library's diagram types are also Mermaid diagram types. For those, the library reads the syntax Mermaid 12.4.0 documents and means the same by it, so a diagram written for Mermaid is read as it stands.

```dgrm
sequenceDiagram
  participant A as Alice
  participant B as Bob
  A->>B: Hello
  B-->>A: Hi
```

The other three, [`filetree`](../diagrams/filetree.md), `ui`, and `story`, are the library's own.

## First lines

Each type has one name, and that name is its first line. Mermaid's first line for the type is read as well.

| Type | First line | Mermaid's, also read |
|------|------------|----------------------|
| Class | `class` | `classDiagram`, `classDiagram-v2` |
| Flowchart | `flowchart` | `graph`, `flowchart-elk` |
| Git Graph | `gitgraph` | `gitGraph` |
| Journey | `journey` | |
| Sankey | `sankey` | `sankey-beta` |
| Sequence | `sequence` | `sequenceDiagram` |
| State | `state` | `stateDiagram-v2`, `stateDiagram` |
| XY Chart | `xychart` | `xychart-beta` |

`toPlaintext` writes the library's name. Mermaid reads only its own, so a `class`, `gitgraph`, `sequence`, or `state` diagram on its way to Mermaid takes Mermaid's first line.

## What is read as Mermaid reads it

- **Comments.** `%%` to the end of the line.
- **Front matter.** A block between two `---` lines before the first line. Its `title` is the diagram's title, and its `config.themeVariables` are the colours and fonts the diagram is drawn in. The rest of its `config` is passed over.
- **Directives.** The `themeVariables` of an `%%{init: …}%%` directive are laid over the front matter's. A [sequence](../diagrams/sequence.md#wrapping) diagram also reads its `wrap` and `mirrorActors` settings. Any other setting configures Mermaid's own renderer and changes nothing here.
- **Accessibility.** `accTitle` and `accDescr`.
- **Styling and links.** `classDef`, `class`, `:::`, `style`, `linkStyle`, and `click`, in the types Mermaid has them in.

## What differs in every type

- Anything that is not the diagram's syntax is an error with a line and a column, and every error is reported. Mermaid 12 stops at the first.
- A comma inside a style value stays with the value, as in `stroke-dasharray: 9,5`. Mermaid needs it written `\,`.
- `direction TD` is read as `TB` in state and class diagrams as well as flowcharts.
- The drawing is the library's own. Layout and the look of each shape are not Mermaid's, and Mermaid's named themes are not drawn.

## What the library adds

- **Placing nodes.** In a flowchart, [`at`](../diagrams/flowchart.md#placing-nodes) in a node's properties puts the node in a cell of a grid, with `width` and `height` the cells it covers. Mermaid has no way to place a node and rejects a flowchart that uses it.
- **Names for a size.** `width` and `height` are the library's names where Mermaid writes `w` and `h`, which are read as the same two. `toPlaintext` writes the library's, so a flowchart with a sized image on its way to Mermaid takes `w` and `h`.

Each type's page ends with what differs for that type.

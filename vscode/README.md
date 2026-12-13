# Diagrams

Colours, problems, and a live preview for diagrams written as text, in `.dgrm` files and in Markdown.

A diagram is a few lines of text, and its first line names its type:

```
sequence
  Web->>API: POST /orders
  API->>Store: save the order
  API-->>Web: 201 Created
```

The extension reads diagrams with [`@hello10/diagrams`](https://github.com/Hello10/diagrams), so what the editor says about a diagram is what the library says.

## In a diagram file

A diagram file ends in `.dgrm` or `.dgrm.txt`.

- **Colours.** The source is coloured as you type.
- **Problems.** Every error and warning is underlined at its line and column and listed in the Problems panel.
- **Preview.** A drawing beside the editor follows the source, including changes made to the file on disk. Open it with the button in the editor's title bar, with `Cmd+K V` (`Ctrl+K V` on Windows and Linux), or with **Diagrams: Open Preview to the Side** in the command palette. Click a drawing wider than its pane to see it at full size.

## In Markdown

A diagram in a Markdown file is a fenced block whose first word is `dgrm`.

- The source is coloured and its problems are underlined in place, as in a diagram file.
- VS Code's own Markdown preview draws the diagram in place of its source, with any problems listed above it.

## Diagram types

| Type | First line | Shows |
|------|------------|-------|
| Class | `class` | types, their members, and how they relate |
| File Tree | `filetree` | the files and directories of a project |
| Flowchart | `flowchart` | steps and the decisions between them, laid out for you or placed by hand |
| Git Graph | `gitgraph` | commits, branches, and merges |
| Journey | `journey` | the tasks of a journey and how each goes |
| Sankey | `sankey` | where a quantity goes |
| Sequence | `sequence` | messages between participants, in order |
| State | `state` | the states of a thing and what moves it between them |
| Story | `story` | a user story and its scenarios |
| UI | `ui` | an app's screens, what they show, and what a person can do in them |
| XY Chart | `xychart` | values as bars and lines |

Diagrams written for Mermaid are read as they stand for the eight types Mermaid shares. The [documentation](https://github.com/Hello10/diagrams/tree/main/docs) covers every type.

## License

[MIT](LICENSE). Copyright (c) 2026 Hello10 Inc.

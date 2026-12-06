# VS Code

The repository holds a VS Code extension for diagram files and for diagrams in Markdown. It uses the library for everything it shows, so what the editor says about a diagram is what `parse` says.

## What it does

In a `.dgrm` file, and a `.dgrm.txt` file:

- **Colours.** The source is coloured by `highlight`, as you type.
- **Problems.** Every error and warning from `parse` is underlined at its line and column and listed in the Problems panel.
- **Preview.** A drawing beside the editor follows the source, including changes made to the file on disk. Open it with the button in the editor's title bar, with `Cmd+K V` (`Ctrl+K V` on Windows and Linux), or with **Diagrams: Open Preview to the Side** in the command palette. Click a drawing wider than its pane to see it at full size.

In a Markdown file, for each [`dgrm` block](markdown.md#fenced-blocks):

- The source is coloured and its problems are underlined in place, as in a `.dgrm` file.
- VS Code's own Markdown preview draws the diagram in place of its source, with any problems listed above it.

A ui document is read on its own. What it imports from another ui document draws as placeholders.

## Install

The extension is not on the VS Code Marketplace yet. Until it is, it is built from the repository and linked into VS Code's extensions folder. These steps are temporary and go when the extension is published.

```sh
git clone https://github.com/Hello10/diagrams
cd diagrams
pnpm install
pnpm exec vp pack
ln -s "$PWD/vscode" ~/.vscode/extensions/hello10.diagrams-0.2.0
```

Reload the VS Code window after linking, and after each `vp pack`.

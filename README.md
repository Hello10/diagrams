# @hello10/diagrams

Plaintext diagram grammar, parser, and SVG renderer. Parse Mermaid-flavored text into a typed AST, render the AST to SVG, round-trip the AST back to canonical plaintext.

- ESM-only, fully typed (TypeScript)
- Zero runtime dependencies — no DOM, no canvas, runs in Node, Workers, and the browser
- Eleven diagram types: class, filetree, flowchart, gitgraph, journey, sankey, sequence, state, story, ui, and xychart
- Errors are data, not exceptions; partial ASTs on failure
- Extensible: register new diagram types against the `Diagram` contract

## Install

```sh
pnpm add @hello10/diagrams
```

## Quick start

```ts
import { parse, render, toPlaintext } from "@hello10/diagrams";

const result = parse(`
sequence
  participant A as Alice
  participant B as Bob
  A->>B: Hello
  B-->>A: Hi
`);

if (result.ok) {
  const svg = render(result.ast);        // SVG string
  const text = toPlaintext(result.ast);  // canonical source
} else {
  for (const e of result.errors) console.error(`L${e.line}:${e.col} ${e.message}`);
}
```

Every diagram type draws in the same theme variables, named as Mermaid names them where it has a name. `render` takes the ones to change and keeps the rest of `DEFAULT_THEME_VARIABLES`:

```ts
render(result.ast, {
  themeVariables: { background: "#0d1117", textColor: "#e6edf3", lineColor: "#8b949e", mainBkg: "#161b22" },
});
```

A document may carry its own, in Mermaid's front matter. They are laid over the ones it is drawn with:

```
---
config:
  themeVariables:
    primaryColor: "#002676"
    lineColor: "#FDB515"
---
sequence
  A->>B: Hello
```

Variables are taken by name. None is derived from another, and Mermaid's named themes are not drawn.

## Diagram types

Each type has one name, in lowercase, and the first line of a diagram is that name. Mermaid's first line for the type is read as well.

| Type | First line | Mermaid's, also read |
|------|------------|----------------------|
| Class | `class` | `classDiagram`, `classDiagram-v2` |
| File Tree | `filetree` | — |
| Flowchart | `flowchart` | `graph`, `flowchart-elk` |
| Git Graph | `gitgraph` | `gitGraph` |
| Journey | `journey` | — |
| Sankey | `sankey` | `sankey-beta` |
| Sequence | `sequence` | `sequenceDiagram` |
| State | `state` | `stateDiagram-v2`, `stateDiagram` |
| Story | `story` | — |
| UI | `ui` | — |
| XY Chart | `xychart` | `xychart-beta` |

A flowchart is laid out for you, or its nodes are placed by hand: `Id@{ at: column,row }` puts a node in a cell of a grid, and then every node says where it is.

Every type but file tree, story, and UI reads the Mermaid 12.4.0 grammar. Anything a diagram does not recognise is an error with a line and column. A Mermaid front matter block (`---` … `---`) before the keyword gives the diagram its `title`; its `config` is ignored.

The UI diagram has no Mermaid analog. It describes an app's interface as screens, layouts, and components: what each is made of, what it shows, what data it reads and writes, what a person can do in it, and how it looks in each of its modes. One document renders as a storyboard: the flow of screens, then each layout with its actions, each screen inside its layout, and each component in every view, with numbered callouts for what a person can do. The flow and a text rendering are also available on their own. See [docs/diagrams/ui.md](docs/diagrams/ui.md) for the language and the standard library, and [examples/diagrams/ui.dgrm](examples/diagrams/ui.dgrm) for a worked example. The `uiInk` and `uiAccent` theme variables set the interface color and the callout color; the defaults are neutral.

```
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Input, Button
  api "@gigs/api" results, band

  screen Search route=/
    in ~results(query=#query.value)

    Stack
      Input #query placeholder="Search bands"
      list results as band
        BandResult(band) $open(picked) => go Band(id=picked.id)
      end
      when ~results
        empty { Text "No bands match." }
      end
    end
  end

  screen Band route=/bands/:id
    in ~band(id)

    Stack
      when ~band
        loading { Text "Loading…" }
        error   { Text "Could not load this band." }
      end
      Heading "{band.name}"
    end
  end

  component BandResult(band)
    Stack direction=row
      Heading "{band.name}"
      Button "View" $click => $open(band)
    end
  end
end
```

```ts
import { parse, render, renderUiFlow, renderUiAscii, toPlaintext, type UiAST } from "@hello10/diagrams";

const result = parse<UiAST>(source);
if (result.ok) {
  const storyboard = render(result.ast);   // flow, layouts, screens, components
  const flow = renderUiFlow(result.ast);   // the flow alone
  const text = renderUiAscii(result.ast);  // the expanded trees as text, for a quick look at a frame
  const source = toPlaintext(result.ast);  // canonical source: what an agent reads
}
```

An app can be kept as several documents that import each other's screens, layouts, and components with the same `use` line (`use "tickets::ui" Show, TicketRow`; the module string is the host's to interpret). Parse and render them as a set:

```ts
import { parseUiApp, renderUiApp } from "@hello10/diagrams";

const app = parseUiApp({ documents: { "shell::ui": shell, "tickets::ui": tickets } });
if (app.ok) {
  const storyboard = renderUiApp(app.ast);  // the flow across the set, then each document's frames
}
```

Documents may import each other in cycles. The set must have exactly one screen at `/`. A document parsed alone with `parse` still works: a `use` of a document it cannot see is a warning, and what it imports draws as placeholders. See [examples/diagrams/ui/](examples/diagrams/ui/) for the worked example split by capability.

## Syntax highlighting

`highlight(source)` returns spans of source text with a kind, for any diagram type. It ships no colors or editor code, so any editor can use it, and half-typed source highlights too.

```ts
import { highlight } from "@hello10/diagrams";

highlight('ui\n  use "@hello10/diagrams/ui" Text');
// { line: 1, col: 1, endCol: 3, from: 0, to: 2, kind: "keyword" }, …
```

See [docs/guide/api.md](docs/guide/api.md#highlight).

## File extension

Diagram sources use `.dgrm`, or `.dgrm.txt` where only `.txt` is accepted. One extension covers every type, because the first line of the source picks the type.

```ts
import { diagramExtensions, isDiagramPath } from "@hello10/diagrams";

diagramExtensions;                    // [".dgrm", ".dgrm.txt"]
isDiagramPath("flows/sign-in.dgrm");  // true
```

Use these instead of hard-coding either spelling. See [docs/guide/markdown.md](docs/guide/markdown.md).

## Docs

The docs are the Markdown pages in [docs/](docs/): one for each diagram type, and one each for the API, theming, Markdown and files, VS Code, and Mermaid compatibility. They ship in the package and are served, with every example live, at https://diagrams.hello10.com. Start at [docs/index.md](docs/index.md).

Example sources for every type are in [examples/diagrams/](examples/diagrams/).

```sh
vp run site         # serve the site; a page follows its Markdown as it changes
vp run site:build   # build it to site/dist
```

The site is built with [`@diso.io/doc`](https://github.com/Hello10/diso/tree/main/packages/doc). [site/src/site.ts](site/src/site.ts) lists its pages, and the build writes each one as HTML with its drawings in it, as Markdown, and into an `llms.txt` and a search index.

The site's playground is a live editor with the drawing beside it. Pick a diagram type from the dropdown; the URL hash tracks the selection.

## VS Code

[vscode/](vscode/) is an extension for `.dgrm` files. It colors the source with `highlight`, marks the errors and warnings of `parse` as you type, and draws a preview beside the editor that follows the source, including changes made on disk. Open the preview with the button in the editor's title bar, `Cmd+K V`, or **Diagrams: Open Preview to the Side**. Click a drawing wider than its pane to see it full size.

The extension is not on the VS Code Marketplace yet. Until it is, build it and link it into VS Code's extensions folder:

```sh
vp pack
ln -s "$PWD/vscode" ~/.vscode/extensions/hello10.diagrams-0.2.0
```

Reload the VS Code window after linking, and after each `vp pack`. A ui document is read alone, so what it imports draws as placeholders.

In a Markdown file the extension does the same for each diagram in a fenced block: a `dgrm` fence holds a diagram of any type, and a word after it names the diagram. The source is colored and its errors marked in the editor, and VS Code's own Markdown preview draws the diagram in place of its source, with any errors listed above it.

````md
```dgrm checkout
flowchart TD
  Cart --> Pay
```
````

`fencedDiagrams(markdown)` finds these blocks for any other host, and `parse(source, type)` reads one.

## Develop

```sh
curl -fsSL https://vite.plus | bash   # once per machine; then `vp env on`
vp install       # also installs the pre-commit hook (vp staged)
vp pack          # dist/ (ESM + .d.ts) and vscode/dist/ (the extension)
vp test
vp check         # format, lint, and type checks
vp check --fix
vp run verify    # build + check + test (the release gate)
```

Tests are colocated with source (`src/**/*.test.ts`, `vscode/src/**/*.test.ts`).

The toolchain is [Vite+](https://viteplus.dev/guide/); all of its configuration is in `vite.config.ts`. Node and pnpm are pinned in `devEngines` in `package.json` and managed by the global `vp` CLI ([docs](https://viteplus.dev/guide/env)).

## Release

```sh
vp run release patch   # or minor, major, or beta
```

One command builds, checks and tests, raises the version, and pushes the release commit and its tag. The tag starts the [Release workflow](.github/workflows/release.yml), which publishes the library to npm and the extension to the VS Code Marketplace. `beta` raises the version to the next beta and publishes it to npm only, under the `beta` tag. Until 1.0.0 every release is a beta, so the command then waits for it to reach npm and moves `latest` to it as well, asking for a sign-in in the browser: both tags name the newest version, and a plain `npm install @hello10/diagrams` gets it. `vp run tag:latest` does that step alone. From 1.0.0 on, take it out of the release script: a full release moves `latest`, and betas are then opt-in with `@beta`. The docs are published to https://diagrams.hello10.com by the [Site workflow](.github/workflows/site.yml) whenever `main` changes. Neither workflow holds tokens: npm, the Marketplace and GitHub Pages each trust them by their identity.

## License

[MIT](LICENSE). Copyright (c) 2026 Hello10 Inc.

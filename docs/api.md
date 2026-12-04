# API

The library is five functions over plain data. `parse` reads a source into an AST, `render` draws an AST as SVG, `toPlaintext` writes an AST back as source, and `toJSON` and `fromJSON` carry an AST as a string. Nothing touches a file, a DOM, or the network, so the same calls run in Node, in a Worker, and on a page.

```ts
import { parse, render, toPlaintext } from "@hello10/diagrams";

const result = parse(`
state
  [*] --> Draft
  Draft --> Published: approve
`);

if (result.ok) {
  const svg = render(result.ast);
  const text = toPlaintext(result.ast);
}
```

## parse

```ts
parse(source: string): ParseResult
```

`parse` reads the source's first line to find its type, then reads the rest as that type. It never throws. What it reads and what it cannot read both come back in the result.

```ts
type ParseResult<AST> =
  | { ok: true; ast: AST; warnings?: ParseError[] }
  | { ok: false; errors: ParseError[]; partialAst?: AST };

type ParseError = {
  message: string;
  line: number;   // from 1
  col: number;    // from 1
  severity: "error" | "warning";
  module?: string; // the document it is in, when several are read together
};
```

A source with an error is not thrown away. Each statement that cannot be read is reported and passed over, so one source can report several errors, and `partialAst` holds what the rest of it says.

```ts
const result = parse("state\n  [*] --> Draft\n  Draft -> Review\n  Review --> [*]");
// result.ok          false
// result.errors      [{ message: 'Unexpected "->".', line: 3, col: 9, severity: "error" }]
// result.partialAst  the two states and the two transitions that were read
```

A warning is something that reads but does nothing, such as a note that is not drawn. Warnings come beside the AST when the source is sound, and among `errors`, told apart by `severity`, when it is not.

An empty source and a first line no type claims are each one error:

```ts
parse("").errors[0].message;          // "Empty diagram source"
parse("memo\n  x").errors[0].message; // 'Unknown diagram type. First line: "memo"'
```

The AST is plain data. Its `type` is the type's name, and every type's AST has these fields beside its own:

```ts
type DiagramAST = {
  type: string;        // "state", "flowchart", "filetree", …
  title?: string;
  accTitle?: string;
  accDescr?: string;
  themeVariables?: Partial<ThemeVariables>;
};
```

Each type's AST is exported as a type: `FlowchartAST`, `SequenceDiagramAST`, `StateDiagramAST`, `ClassDiagramAST`, `JourneyDiagramAST`, `XyChartAST`, `SankeyAST`, `GitGraphAST`, `UiAST`, `StoryAST`, and `FileTreeAST`. Give one to `parse` to have the result typed:

```ts
import { parse, type StateDiagramAST } from "@hello10/diagrams";

const result = parse<StateDiagramAST>(source);
```

## render

```ts
render(ast: DiagramAST, options?: RenderOptions): string
```

`render` returns an SVG document as a string. The SVG states its own width and height, carries `accTitle` and `accDescr` as its `<title>` and `<desc>`, and holds its own styles, so it needs nothing from the page it is put on.

```ts
type RenderOptions = {
  themeVariables?: Partial<ThemeVariables>;
  link?: (identity: Identity) => Link | string | undefined;
};
```

`themeVariables` are the fonts and colours to draw in. [Theming](theming.md) lists them.

`link` makes drawn things into links. The library knows what it drew and not where that lives, so it asks: `link` is called with what a thing is, and returns where it leads, or nothing. A story asks about each scenario, each event, each reference, and each interface element it draws.

```ts
type Identity = { kind: string } & Record<string, string | undefined>;
type Link = { href: string; title?: string };

render(story, {
  link: (identity) =>
    identity.kind === "element"
      ? `/screens/${identity.interface}?at=${identity.element}`
      : undefined,
});
```

| `kind` | Fields | What it is |
|--------|--------|------------|
| `scenario` | `name` | A scenario of a story |
| `event` | `name` | An event a scenario emits |
| `reference` | `type`, `id` | A reference written `&type(id)` |
| `element` | `interface`, `element` | An interface element written `&&interface(element)` |

`render` draws a `partialAst` too, which is how an editor keeps a drawing on screen while its source is half typed.

## toPlaintext

```ts
toPlaintext(ast: DiagramAST): string
```

`toPlaintext` writes an AST as source, in one fixed form: the type's own first line, consistent indentation, and the document's title and theme variables in front matter. Reading what it writes gives the same AST back.

## toJSON and fromJSON

```ts
toJSON(ast: DiagramAST): string
fromJSON(json: string): DiagramAST
```

An AST holds nothing but strings, numbers, booleans, arrays, and objects, so it goes through JSON unchanged. These two are `JSON.stringify` and `JSON.parse` under names that say what they carry.

## highlight

```ts
highlight(source: string): HighlightSpan[]
```

`highlight` says what each stretch of a source is, for an editor to colour. It works from the same reading `parse` makes, so the two never disagree, and it reads half-typed source. It never throws, and a source of no known type gets no spans.

```ts
highlight("state\n  Draft --> Review: submit");
// { line: 1, col: 1, endCol: 6,  from: 0,  to: 5,  kind: "keyword" }
// { line: 2, col: 3, endCol: 8,  from: 8,  to: 13, kind: "type" }
// { line: 2, col: 9, endCol: 12, from: 14, to: 17, kind: "operator" }
// { line: 2, col: 13, endCol: 19, from: 18, to: 24, kind: "type" }
// { line: 2, col: 21, endCol: 27, from: 26, to: 32, kind: "label" }
```

Spans come in order and never overlap. `line` and `col` count from 1 and `endCol` is exclusive; `from` and `to` are UTF-16 offsets into the source. Text with no span is plain. The library ships no colours: an editor maps each kind to a style of its own.

| Kind | What it marks |
|------|---------------|
| `keyword` | A word of the language |
| `type` | A declared name: a state, a node, a participant, a class, a component, a directory |
| `label` | Text the diagram draws: a message, a transition, a description |
| `string` | Text in quotes |
| `operator` | An arrow or another mark of the syntax |
| `property` | An attribute's key, a flag, a class member, a file name |
| `data` | A value: an attribute's value, a style, a call's arguments |
| `comment` | A comment |
| `directive` | Front matter, and a `%%{ … }%%` directive |
| `handle`, `mode`, `event`, `operation` | The `#`, `@`, `$`, and `~` names of a ui document. In a story: an interface element, a scenario's tag, and an event |

## Several ui documents

An app's interface can be kept as several ui documents that import from each other. Two functions read and draw them as a set.

```ts
import { parseUiApp, renderUiApp } from "@hello10/diagrams";

const app = parseUiApp({
  documents: { "shell::ui": shell, "tickets::ui": tickets },
});
if (app.ok) {
  const storyboard = renderUiApp(app.ast);
}
```

The keys of `documents` are the names the documents import each other by. Documents may import each other in a cycle, and the set has exactly one screen at `/`. Every error says which document it is in, as `module`. `resolve`, a second field beside `documents`, is a function from a name to a source: it supplies a document the set refers to and does not draw.

For one ui document, `renderUiFlow(ast)` draws the flow of screens alone, and `renderUiAscii(ast)` writes each frame as text.

## Diagrams in other documents

`fencedDiagrams` and `diagramFence` find the diagrams in a Markdown document, and `diagramExtensions` and `isDiagramPath` say which files hold a diagram. [Markdown and files](markdown.md) covers all four.

## A type of your own

A diagram type is a class that extends `Diagram`, registered once. After that, `parse`, `render`, `toPlaintext`, and `highlight` handle it like any other.

```ts
import {
  Diagram,
  registerDiagram,
  type HighlightRange,
  type ParseResult,
} from "@hello10/diagrams";

class MemoDiagram extends Diagram<MemoAST> {
  readonly type = "memo";
  readonly name = "Memo";
  detect(firstLine: string): boolean {
    return /^memo(?![\w-])/.test(firstLine);
  }
  parse(source: string): ParseResult<MemoAST> {
    return new MemoParser(source).parse();
  }
  highlight(source: string): HighlightRange[] {
    return new MemoParser(source).highlight();
  }
  render(ast: MemoAST): string {
    return new MemoRenderer(ast).render();
  }
  toPlaintext(ast: MemoAST): string {
    return new MemoRenderer(ast).toPlaintext();
  }
}

registerDiagram(new MemoDiagram());
```

`type` is the type's name: its first line, and the `type` of its AST. `detect` is given a source's first line and says whether the type claims it; no two types may claim the same line. `parse` and `highlight` must not throw.

Two base classes do the common work. `SourceParser` gives a parser its position in the source, errors and warnings by line and column, and highlighting from the same pass, so `parse()` and `highlight()` both come from the one `read()` a subclass writes. `DiagramRenderer` writes the SVG around the body a subclass draws, from its `width`, `height`, `renderBody()`, and `toPlaintext()`.

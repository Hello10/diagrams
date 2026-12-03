# @hello10/diagrams — Spec

`@hello10/diagrams` is a plaintext diagram library: parse Mermaid-flavored syntax into a JSON AST, render the AST to SVG, round-trip the AST back to canonical plaintext.

This document is the source of truth for the package as a whole — its public API, extension contract, current diagram types, and the phasing of additional types we plan to support. Five types are implemented. Four are Mermaid's (sequence, state, flowchart, class) and read the Mermaid 12.4.0 grammar. The fifth, the UI diagram (§5.4), is specified prescriptively: the grammar there is the grammar, and the implementation is held to it.

## 1. Goals

- **Plaintext in, structured out.** A diagram source string parses into a typed JSON AST. Errors surface as data, not exceptions.
- **AST in, SVG out.** Each diagram type owns its own renderer. SVG strings are returned directly — no DOM, no canvas.
- **Round-trippable.** `parse → toPlaintext → parse` is stable. `parse → toJSON → fromJSON → render` is stable. Round-trip stability is the litmus test for AST correctness.
- **Mermaid-aligned.** A developer who knows Mermaid should be able to read our diagrams without translation. Where Mermaid has a convention that fits, we use it. Where Mermaid has nothing, we add new syntax in Mermaid's style. We avoid breaking Mermaid conventions. See §2.
- **Zero runtime dependencies.** No Mermaid, no Langium, no Chevrotain, no D3. The whole library is hand-written TypeScript.
- **Extensible.** New diagram types are added by implementing the `Diagram` contract and calling `registerDiagram()`. `SourceParser` and `DiagramRenderer` are the bases the built-in Mermaid diagrams are written on, and are exported for new ones (§4.2, §4.3).

## 2. Mermaid alignment

We classify every syntactic decision against Mermaid into one of four buckets: adopted verbatim, additive (no Mermaid analog), deliberate divergence, and coverage gap.

### 2.0 Headers

The first line of a source names its diagram type. The Mermaid types take the headers Mermaid has:

| Diagram | Header | Also accepted | Case |
|---------|--------|---------------|------|
| Sequence | `sequenceDiagram` | | as written |
| State | `stateDiagram-v2` | `stateDiagram` | any |
| Flowchart | `flowchart` | `graph`, `flowchart-elk` | as written |
| Class | `classDiagram` | `classDiagram-v2` | as written |
| User journey | `journey` | | as written |
| XY chart | `xychart` | `xychart-beta` | as written |
| Sankey | `sankey` | `sankey-beta` | as written |
| Git graph | `gitGraph` | | as written |
| UI | `ui` | | any |
| Story | none: opens with `persona:` | | as written |

A flowchart header may carry a direction (`flowchart LR`) and, after a `;`, statements. A sequence or state header may share its line with the first statement. A class or Sankey header is alone on its line. A journey, XY chart, or git graph header may share its line with the first statement; an XY chart header may carry an orientation (`xychart horizontal`) and a git graph header a direction (`gitGraph TB:`). Whichever header is written, the AST's `type` is the diagram's type key: `sequenceDiagram`, `stateDiagram`, `flowchart`, `classDiagram`, `journey`, `xychart`, `sankey`, `gitGraph`, or `ui`.

### 2.1 Adopted verbatim

- **Arrow vocabulary.** Sequence: all 26 Mermaid 12 arrows (§5.2). State: `-->`. Flowchart: every link form, with text written `-->|label|` or `-- label -->` (§5.3). Class: every relationship form (§5.5).
- **Block keywords closed by `end`.** `loop`/`end`, `alt`/`else`/`end`, `par`/`and`/`end`, `break`/`end`, `rect`/`end`, `subgraph`/`end`.
- **Comments.** `%% ...`.
- **Directives.** `%%{...}%%`. Every diagram reads the `themeVariables` of an `init` directive, the sequence diagram reads `wrap` and two more `init` settings, and the rest is passed over (§4.7).
- **Front matter.** A `---` block before the header gives the diagram its `title`; its `config` is passed over (§4.7).
- **Title and accessibility.** `accTitle` and `accDescr` in every diagram. `title` as a statement where Mermaid has one (sequence), and from front matter in every diagram (§4.5).
- **Styling and links.** `classDef`, `class`, `:::`, `style`, `linkStyle`, and `click`, in the diagrams Mermaid has them in (§5.1, §5.3, §5.5).
- **Identifier conventions.** PascalCase for types/components, lowercase for keywords, `:` as label separator.

### 2.2 Additive (no Mermaid analog)

These are extensions for diagram families Mermaid doesn't have, all introduced in Mermaid's stylistic mold (lowercase keywords, `end`-closed blocks, JS-style imports for module references):

- `ui`, the keyword introducing the UI diagram (§5.4).
- `use "@module" as Alias` and `use "@module" Name1, Name2` JS-style imports, including the standard library `@hello10/diagrams/ui`; `api "@module" name, …` for operations.
- `screen Name route=… layout=… end`, `layout Name(params) … end` with an `Outlet`, and `component Name(params) … end`, each with modes on its header (`@shows @albums`).
- `in ~name(args)` and `out ~name(args)` operations with outcome blocks; `list data as item … end`; `modal … end`; `when @`, `when ~op`, and `when path` switches whose cases are blocks.
- Sigils: `#id` handles, `@mode`, `$event`, `~operation`; handlers `$event => action` with the actions `@mode`, `$event(value)`, `~op`, and `go Screen(args)`.
- `=>` as the ui arrow, distinct from the flowchart's `-->`.
- Override blocks `{ #handle … ; #other … }` on one line, after Ruby's convention; `end` otherwise.

#### Lexical constraint on `@`

The UI tokenizer (§4.2) matches `@` as a `hook` token **only when followed by an identifier-start character**. Module names (`@acme/ui`) contain a `/` and are emitted as identifiers. An `@` with no name after it is the mode as the subject of a `when` (`when @`), and is an identifier too. The UI diagram consumes a bare `@identifier` as a mode, and `~identifier` as an io operation. Mermaid's `@{ … }` property block belongs to the flowchart and sequence parsers, which read it from the source text (§5.3, §5.2).

### 2.3 Deliberate divergences

The library reads every diagram Mermaid 12.4.0 documents, and means the same by it. It departs from Mermaid in the places below, each on purpose. Most accept something Mermaid rejects or mis-reads; a few reject something Mermaid lets through as a mistake.

**Every Mermaid diagram**

- Anything that is not the diagram's syntax is an error with a line and column. Mermaid stops at the first error; the library reports all of them.
- A comma written bare inside a style value stays with the value (`stroke-dasharray: 9,5`). Mermaid needs it escaped as `\,`.
- `direction TD` is read as `TB` in state and class diagrams as well as flowcharts.

**Flowchart**

- `A --> B & C` draws as one arrow that branches, with one label. Mermaid draws separate arrows.
- `&` separates nodes with or without spaces around it. Mermaid reads `A&B` as one id.
- A bracket whose closer never comes is plain text where that is possible: `A(-5)` and `A[/usr/bin]` are a rounded node and a rectangle. Mermaid rejects both.
- `style`, `class`, and `click` may name a node defined later in the source.

**State**

- One statement to a line. Mermaid reads `a b` as two states, which turns a typo into a box.
- A state id has no `-` in it; `state a-b` is an error.
- `<<choice>>`, `<<fork>>`, and `<<join>>` take effect wherever they are declared, including after the state is first used.
- `classDef`, `class`, and `style` inside a composite state apply. Mermaid ignores them there.
- An id may begin with `click`, `href`, or `default`.

**Class**

- Two bare words where a class name goes (`Foo Bar --> Baz`) are an error. Mermaid joins them into `FooBar`.
- A bare name on a line, or a `style`, `cssClass`, or `link` that names a class never declared, draws nothing and is reported as a warning. Mermaid is silent.

**Sequence**

- A `box` colour with no transparency of its own is laid on at 20% opacity, so the title and the messages stay legible. Mermaid fills it solid.
- A destroyed participant's lifeline ends in a cross, with no box at its foot.

### 2.4 Coverage gaps

Mermaid features we don't yet implement. These are scope decisions tied to phase ordering, not divergences. They are listed per-diagram-type in §5 under each type's "Mermaid coverage" table.

## 3. Phasing & Status

The library's purpose is to support **living specifications** — documentation that lives alongside code, captures structure / intent / flow, and is consumable by AI agents for code generation. Phasing reflects implementation order and stability, not raw priority, and is scoped to the Mermaid diagram types that actually serve that goal.

### Already implemented

| Phase | Diagram | Type key | Status |
|-------|---------|----------|--------|
| 1 | UI | `ui` | Implemented to §5.4: parser with structural checks, frames and flow renderers, text rendering |
| 2 | Sequence | `sequenceDiagram` | Implemented to the Mermaid 12.4.0 grammar (§5.2) |
| 2 | State | `stateDiagram` (header `stateDiagram-v2` or `stateDiagram`) | Implemented to the Mermaid 12.4.0 grammar (§5.1) |
| 3 | Flowchart | `flowchart` (also `graph`, `flowchart-elk`) | Implemented to the Mermaid 12.4.0 grammar (§5.3) |
| 3 | Class | `classDiagram` (also `classDiagram-v2`) | Implemented to the Mermaid 12.4.0 grammar (§5.5) |
| 4 | User journey | `journey` | Implemented to the Mermaid 12.4.0 grammar (§5.6) |
| 4 | XY chart | `xychart` (also `xychart-beta`) | Implemented to the Mermaid 12.4.0 grammar (§5.7) |
| 4 | Sankey | `sankey` (also `sankey-beta`) | Implemented to the Mermaid 12.4.0 grammar (§5.8) |
| 4 | Git graph | `gitGraph` | Implemented to the Mermaid 12.4.0 grammar (§5.9) |
| 5 | Story | `story` (no header; opens with `persona:`) | Implemented to §5.10: parser, three-column renderer, links |

### Further diagram types

Defensible spec material for specific domains, planning workflows, or software-development conventions. Split into two groups: ones we've already committed to (just not yet scheduled), and ones we'll pick up as demand surfaces.

**Implementation planned: to be prioritized.** The order is open.

| Diagram | Type key | Spec role |
|---------|----------|-----------|
| Architecture | `architecture-beta` | Service / infrastructure topology |

**On-demand, no committed phase.** Order below is rough relevance, not a queue.

| Diagram | Type key | Spec role |
|---------|----------|-----------|
| Gantt | `gantt` | Release / project schedule |
| Timeline | `timeline` | Version and milestone progression |
| Requirement | `requirementDiagram` | Formal requirements tracking, SysML-flavored; useful in regulated domains |
| Packet | `packet-beta` | Wire-protocol / binary-format documentation: byte layouts, field offsets |
| Event Modeling | `eventmodeling` | Event-sourced system structure (commands → events → projections); CQRS / event-driven architectures |
| Ishikawa | `ishikawa` | Cause-and-effect / fishbone — failure-mode documentation, threat modeling, design-decision rationale |
| Wardley | `wardley` | Strategic value-chain mapping — build-vs-buy decisions, capability evolution, tech-strategy layer |
| Mindmap | `mindmap` | Feature decomposition / taxonomy |
| Block | `block-beta` | Lightweight architectural sketches; overlaps with Architecture |

### Not planned

These Mermaid types exist but don't serve the living-spec goal. Documenting them as out of scope makes future "should we add X?" conversations short.

- **Analytics / data viz** beyond the two a spec uses to show a measurement (XY chart) and where a quantity goes (Sankey): Pie chart, Quadrant chart, Radar, Treemap, Venn
- **Task tracking** (dynamic operational state, not spec material): Kanban
- **Display-only viewer:** TreeView
- **Redundant with what we already cover:** ZenUML (alternative sequence-diagram syntax — `sequenceDiagram` covers it)
- **Redundant with a planned type:** C4 (Architecture covers the same need with a lighter, more recent Mermaid surface)

### Active priorities

1. The `ui` type in use by Jump specs; renderer gaps fixed as real screens expose them.
2. Fix known renderer bugs in `state` and `sequence` when a Jump diagram hits them.
3. Architecture is the next diagram type. It is not scheduled.

## 4. Architecture

### 4.1 Pipeline

```
plaintext source
   │
   │  parse()            takes Mermaid front matter off and keeps its title (src/api.ts)
   ▼
diagram source
   │
   │  detectDiagram()    matches first non-trivial line against registered Diagram.detect()
   ▼
Diagram (registry hit)
   │
   │  diagram.parse()    the diagram's own parser reads the source text (§4.2)
   ▼
ParseResult<AST>
   │
   ├─ diagram.render()      → SVG string
   ├─ diagram.toPlaintext() → canonical plaintext
   └─ JSON.stringify()      → JSON
```

`highlight()` takes the same first two steps, then calls `diagram.highlight()`, which reads the source the way `diagram.parse()` does (§4.9).

### 4.2 Parsers

Each diagram has one reader of its source. `parse()` and `highlight()` both come from it, so the AST, the errors, and the highlighting cannot disagree about what a line means.

#### Mermaid diagrams: `SourceParser`

Every Mermaid diagram has a parser that extends `SourceParser` (`src/SourceParser.ts`): `FlowchartParser`, `SequenceParser`, `StateParser`, `ClassParser`, `JourneyParser`, `XyChartParser`, `SankeyParser`, `GitGraphParser`. A parser scans the source text statement by statement, following the Mermaid 12.4.0 grammar for its diagram. What it recognises goes into the AST and is marked for highlighting in the same pass. What it does not recognise is an error with a line and column. Each of the four reads the text directly; a tokenizer is used by the UI diagram alone.

`SourceParser` holds what they have in common:

- **The source.** `%%{…}%%` directives and whole-line `%%` comments are blanked out and marked for highlighting before the scan. Every newline is kept, so an offset is the same in the source and in what the parser reads.
- **Scanning.** The position (`at`), sticky-regex matching (`match`, and `keyword`, which also marks what it matched), and the rest of a line or of a statement (`restOfLine`, `restOfStatement`).
- **Marks and errors.** `mark` says what a stretch of source is. `fail` and `warn` record a problem at an offset and report it as a line and column.
- **What every Mermaid diagram reads the same way.** `accTitle: …`, `accDescr: …`, and `accDescr { … }` (`readAccessibility`); a quoted string or a markdown string (`` "`**bold**`" ``), either of which may span lines (`quoted`); the style declarations that end a statement, `fill:#f9f,stroke:#333` (`readDeclarations`); and `classDef` (`readClassDef`).

A parser implements `read()`, which returns the AST. `parse()` runs it once and wraps the AST and the errors in a `ParseResult`; `highlight()` returns the marks of the same run as ranges.

```ts
import { SourceParser, type DiagramAST } from "@hello10/diagrams";

type MemoAST = DiagramAST & { type: "memo"; lines: string[] };

class MemoParser extends SourceParser<MemoAST> {
  protected read(): MemoAST {
    this.skipBlank();
    if (!this.keyword(/memo(?![\w-])/y)) this.fail("A memo starts with memo.", this.at);
    const lines: string[] = [];
    while (true) {
      this.skipBlank();
      if (this.at >= this.src.length) break;
      if (this.readAccessibility()) continue;
      lines.push(this.labelToEndOfLine());   // marked as a label
    }
    return { type: "memo", accTitle: this.accTitle, accDescr: this.accDescr, lines };
  }
}
```

#### UI diagram: tokenizer

The UI diagram reads through a tokenizer. Its four files are in `src/diagrams/ui/` and are internal to the package:

| File | What it holds |
|------|---------------|
| `uiTokens.ts` | The `Token` and `TokenType` types |
| `uiTokenizer.ts` | `tokenize(source)`: source text to a flat `Token[]` |
| `UiTokenParser.ts` | The base of `UiParser`: token navigation (`peek` / `consume` / `consumeIf`), trivia handling (`skipTrivia`, `skipToEndOfLine`), `error()` and `warn()` |
| `uiTokenHighlight.ts` | Highlighting from tokens (§4.9) |

The tokenizer operates at the lexical level only. Keyword classification, statement structure, and semantics are the parser's job; the one thing the tokenizer knows about keywords is that a line starting with `title`, `accTitle`, or `accDescr` is text. Every character of a line is whitespace or part of a token, but for the optional `:` after one of those three keywords.

Token types:

| Type | Examples |
|------|----------|
| `identifier` | `Stack`, `screen`, `band.name`, `2`, `1.5`, `-1`, `16/9`, `{`, `}`, `;`, `,`, `-`, `=`, and in a list `(`, `)` (words, numbers, ratios, and single-char punctuation are one type for parser convenience; `;` separates overrides, `,` separates the items of a list, `=` joins a name to its value). A word carries its dotted segments as `path`; a number carries its value, and a ratio its two, as `numbers` |
| `hash` | `#query`, `#qty.value` (a handle, with what is read of it; `path` has the segments) |
| `hook` | `@shows` (a mode; the `@` must be followed by an identifier-start char per §2.2; a bare module path, `@scope/pkg`, is an `identifier`) |
| `dollar` | `$click` (an event) |
| `tilde` | `~signIn`, `~band.loading` (an operation, with an optional mode; `path` has the segments) |
| `string` | `"double-quoted text"` (unclosed strings consume to end of line). `parts` holds its runs of text and each `{path}` in it, with the columns of the braces; braces that hold anything but a path are text |
| `route` | `/bands/:id` directly after an `=`: a screen's path, with its `:name` parameters as `params` |
| `arrow` | `=>`, the ui arrow. Any other run of `-` or `=` that ends in `>`, and two or more `-`, is an arrow token too (`-->`, `->`, `==>`, `--`), which the parser rejects with "The ui arrow is =>" |
| `text` | The rest of a line that starts with `title`, `accTitle`, or `accDescr`: what follows the keyword and an optional `:`, trimmed and otherwise as written. The keyword before it is an `identifier` |
| `unknown` | A run of characters no other token takes: `[`, `&`, `%%` after a statement. A `(` that does not follow a name and a `)` with no list open are each one of their own. The parser reports each as `Unexpected "["` at its line and column, and the document does not parse |
| `comment` | `%% comment text` |
| `directive` | `%%{...}%%` (single-line directive block) |
| `indent`, `dedent` | Synthetic tokens emitted when indent level changes |
| `newline` | Line boundary |

A list (§5.4.1) has no token of its own. It opens at a `(` directly after a name and closes at its `)`, or with its line; what is between is tokenized like the rest of the line. `name=value` is three tokens in a list and out of one: the name, `=`, and the value. The value is one token: a word, a number, a ratio, a string, a handle, or a route. Quoted text is one `string` whatever it holds.

A line ends at `\n` or `\r\n`. Indentation is two spaces or one tab per level. Mixed indentation rounds down. Blank lines do not change indent. Indentation is presentational for every UI-diagram block (all close on `end` or are brace blocks); a tree line uses indent presence as the signal for "do you have a body."

Every token carries its `line`, `col`, and `endCol` (1-indexed, `endCol` exclusive). A token's `value` can be shorter than its source text, since strings lose their quotes, comments their `%%`, and modes, events, handles, and operations their sigil; `endCol` is what keeps highlighting exact. A token says what it is, so nothing after the tokenizer splits a token's text.

### 4.3 Diagram extension contract

```ts
abstract class Diagram<AST extends DiagramAST = DiagramAST> {
  abstract readonly type: string;                        // registry key; the AST's `type`
  abstract readonly name: string;                        // human-readable label
  abstract detect(firstLine: string): boolean;           // grammar dispatch
  abstract parse(source: string): ParseResult<AST>;      // never throws
  abstract highlight(source: string): HighlightRange[];  // never throws; see §4.9
  abstract render(ast: AST): string;                     // SVG string
  abstract toPlaintext(ast: AST): string;                // canonical plaintext
  diagnostics?(ast: AST): RenderDiagnostics;             // optional, see §6
}
```

`Diagram` (`src/Diagram.ts`) is an abstract class. A new diagram type is added by:

1. Extending `Diagram`.
2. Calling `registerDiagram(new MyDiagram())` once at module load.

`parse` and `highlight` must come from one reading of the source, so they cannot disagree. Both are handed source that may be half-typed. The source a diagram receives has any front matter blanked out line for line, so its line numbers are the document's (§4.7).

A diagram whose parser extends `SourceParser` (§4.2) gets both methods from it. `DiagramRenderer` (`src/DiagramRenderer.ts`) is the matching base for a renderer: it writes the SVG envelope, with `accTitle` and `accDescr` as the SVG's `<title>` and `<desc>`, around the body a subclass returns.

```ts
import { Diagram, registerDiagram, type HighlightRange, type ParseResult } from "@hello10/diagrams";

class MemoDiagram extends Diagram<MemoAST> {
  readonly type = "memo";
  readonly name = "Memo";
  detect(firstLine: string): boolean { return /^memo(?![\w-])/.test(firstLine); }
  parse(source: string): ParseResult<MemoAST> { return new MemoParser(source).parse(); }
  highlight(source: string): HighlightRange[] { return new MemoParser(source).highlight(); }
  render(ast: MemoAST): string { return new MemoRenderer(ast).render(); }
  toPlaintext(ast: MemoAST): string { return new MemoRenderer(ast).toPlaintext(); }
}

registerDiagram(new MemoDiagram());
```

`MemoParser` is the parser in §4.2. `MemoRenderer` extends `DiagramRenderer<MemoAST>` and implements its four abstract members: `width`, `height`, `renderBody()`, and `toPlaintext()`.

The registry is a single global `Map<string, Diagram>`. `detectDiagram(firstLine)` walks all registered types and returns the first whose `detect()` returns true; `getDiagram(type)` looks up by type key. There is no priority ordering — `detect()` predicates must be unambiguous. Registering a second diagram under a type key replaces the first.

### 4.4 Top-level API (src/api.ts)

```ts
parse(source: string, type?: string): ParseResult<AST>
render(ast: DiagramAST, options?: RenderOptions): string
toJSON(ast: DiagramAST): string
fromJSON(json: string): DiagramAST
toPlaintext(ast: DiagramAST): string
highlight(source: string, type?: string): HighlightSpan[]
```

- `parse()` takes any front matter off (§4.7), finds the first line that is not blank and not a `%%` comment or directive, routes through `detectDiagram()`, and runs the matched diagram's parser. It never throws: an empty source, and a first line no registered diagram detects, are each a failed `ParseResult` with one error.
- `type` names the diagram type where the place a source sits in says what it holds, as a `story` fence in a Markdown document does (§4.12). The source is then read as that type whatever its first line, so a slip on the first line is answered in the type's own words. A type no diagram has is a failed `ParseResult` with one error.
- `highlight()` finds the diagram the same way and returns its highlighting as spans (§4.9). It never throws.
- `render()` and `toPlaintext()` look up the diagram by `ast.type` and dispatch. They throw if the type is unregistered, since the AST should not exist without a corresponding registration.
- `render()` takes two options. `link` says where a drawn thing leads (§5.10, "Links"). `themeVariables` is the faces and colours to draw in.
- `toJSON` / `fromJSON` are thin `JSON.stringify` / `JSON.parse` wrappers. The AST is plain data and survives serialization without ceremony.

**Theme variables.** Every diagram type draws in the theme variables: the faces and colours of `ThemeVariables` in `src/style.ts`. One has Mermaid's name wherever Mermaid's `themeVariables` name the same thing, and a name of ours only where Mermaid has none:

| Variable | What it paints |
|---|---|
| `fontFamily`, `fontMono` | The face of text, and of code and identifiers |
| `background` | The page the drawing sits on |
| `textColor` | Text, and anything that names no colour of its own |
| `primaryColor`, `primaryTextColor` | The fill of what stands out (a participant, a state, the header strip of a class or a group, a badge), and the text on it |
| `lineColor`, `edgeThick`, `edgeDashed` | Edges and their arrowheads; emphasized edges; lifelines and separators |
| `mainBkg`, `nodeBorder` | A node's fill and border |
| `clusterBkg`, `clusterBorder`, `titleColor` | A subgraph's fill, border, and label |
| `noteBkgColor`, `noteBorderColor`, `noteFold` | A sticky note |
| `activationBkgColor`, `activationBorderColor`, `rectBkgColor` | A sequence diagram's activation bars and `rect` regions |
| `label`, `subdued`, `textDim`, `chromeMid`, `chromeLight` | Edge labels, quiet text, and the borders of panels and groups |
| `uiInk`, `uiAccent`, `uiInkSoft`, `uiMuted`, `uiLine`, `uiScrim`, `uiShadow` | The ui diagram (§5.4) |
| `series` | The ordered colours that tell actors, series, flows, and branches apart |

A drawing takes its variables from three places, a later one laid over an earlier, each naming only what it changes:

1. `DEFAULT_THEME_VARIABLES`.
2. The `themeVariables` given to `render`: the one theme whoever draws the diagrams has.
3. The document's own, from its front matter or an `init` directive (§4.7), kept on the AST as `themeVariables`.

A colour a document gives one of its things (a `classDef`, a `style`, a `rect` region) comes before all three. This is Mermaid's order.

```ts
render(ast, { themeVariables: { background: "#0d1117", textColor: "#e6edf3", mainBkg: "#161b22" } })
```

`background` is the page the drawing sits on, which the host paints: a drawing has no background of its own, and uses `background` to lift a label or a mark off the lines behind it. Mermaid's variables are taken by name only: none is derived from another, a variable of Mermaid's that names nothing drawn here is passed over, and Mermaid's named themes are not drawn. A renderer writes no colour of its own: each is a theme variable or the document's (`src/theme.test.ts` draws every example in variables none of which is the default's and fails on any other colour).

The UI diagram adds a set form, for an app kept as several documents that import each other (§5.4.1, "Modules"). Each takes one argument:

```ts
parseUiApp({ documents: Record<string, string>, resolve?: (module: string) => string | undefined }): ParseResult<UiAppAST>
renderUiApp(app: UiAppAST, options?: RenderOptions): string
```

- `parseUiApp` parses every document syntactically first, then checks each against the others' declarations, so documents may import each other in cycles. The keys of `documents` are the module strings the documents name each other by. `resolve` supplies documents the set refers to but does not draw: their declarations are checked against, and their screens draw as stubs. Every error carries the `module` it is in. The set must have exactly one screen at `/`.
- `renderUiApp` draws the storyboard of the set: the flow across every document, then each document's layouts, screens, and components under its module name, in its own theme variables. The flow is drawn in those of the document that holds the screen at `/`.
- A `ParseResult` that is `ok` may carry `warnings`: a `use` of a module that is neither an adapter nor a document in reach is one.

### 4.5 AST shape

```ts
type DiagramAST = {
  type: string;          // matches Diagram.type
  title?: string;
  accTitle?: string;
  accDescr?: string;
};

type BaseElementNode = {
  id: string;
  type: string;
  content?: string;
  attributes: Record<string, string>;
  flags: string[];
  children?: string[];
};
```

Diagram types extend `DiagramAST` with their own fields; each type's AST is in its `*Types.ts` and exported from the package (`UiAST`, `FlowchartAST`, `StateDiagramAST`, `SequenceDiagramAST`, `ClassDiagramAST`, `JourneyDiagramAST`, `XyChartAST`, `SankeyAST`, `GitGraphAST`). `BaseElementNode` is the recommended shape for contained nodes in a new component-like grammar; no current type uses it (the UI diagram's `UiNode` carries structured handlers, cases, and children instead). Diagram-type-specific fields are declared on the concrete subtype, never added to `BaseElementNode`.

`accTitle` and `accDescr` are the diagram's accessible name and description. Every renderer writes them as the SVG's `<title>` and `<desc>`, and neither is drawn. `title` is the heading above the diagram, and every renderer draws it. Where each comes from:

| Diagram | `title` | `accTitle`, `accDescr` |
|---------|---------|------------------------|
| Sequence | `title Text` or `title: Text`; otherwise front matter | `accTitle: Text`, `accDescr: Text`, `accDescr { … }` |
| Flowchart, state, class | Front matter only: Mermaid has no title statement for them | `accTitle: Text`, `accDescr: Text`, `accDescr { … }` |
| User journey, XY chart, git graph | `title Text`; otherwise front matter | `accTitle: Text`, `accDescr: Text`, `accDescr { … }` |
| Sankey | Front matter only | None: the Sankey grammar reads neither |
| UI | `title Text`; otherwise front matter | `accTitle Text`, `accDescr Text` |

### 4.6 Error model

```ts
type ParseError = {
  message: string;
  line: number;     // 1-indexed
  col: number;      // 1-indexed
  severity: 'error' | 'warning';
  module?: string;  // the document the error is in, when several are parsed together (§4.4)
};

type ParseResult<T> =
  | { ok: true;  ast: T; warnings?: ParseError[] }
  | { ok: false; errors: ParseError[]; partialAst?: T };
```

- Hard errors fail the parse but a `partialAst` is still returned so consumers can render what was understood (the examples viewer renders partials at 50% opacity).
- Warnings keep `ok: true` and come back in `warnings`. When a parse fails, its warnings are in `errors` with the errors, told apart by `severity`.
- In the Mermaid diagrams, anything the parser does not recognise is an error: nothing is skipped or guessed at. A statement that fails is given up and the scan goes on with what follows, so one source can report several errors, each with its own line and column.
- What Mermaid itself reads and then does nothing with is a warning: a floating note in a state diagram, a class name on a line of its own in a class diagram.
- Neither parser base throws. `SourceParser` records problems with `fail()` and `warn()`, which take an offset into the source; `UiTokenParser` records them with `error()` and `warn()`, which take a token.

### 4.7 Front matter & directives

**Front matter.** A Mermaid front matter block, from `---` to `---`, may open a source; only whitespace may come before it. `readDocumentSettings` in `src/documentSettings.ts` reads it for every diagram type, and for each document of a ui app. The block's `title` becomes the AST's `title`, unless the diagram has a title statement of its own that names it. Its `config.themeVariables` become the AST's `themeVariables` (§4.4). The rest of its `config` (Mermaid's theme name, look, and layout settings) is passed over. The block is blanked out rather than removed before the diagram's parser sees the source, so every error and every highlight span keeps its line number. `highlight()` marks each line of the block as `directive`.

```
---
title: Checkout
config:
  themeVariables:
    primaryColor: "#002676"
    lineColor: "#FDB515"
---
stateDiagram-v2
  [*] --> Cart
  Cart --> Payment: check out
  Payment --> [*]
```

The block is YAML, read by `src/yaml.ts`: keys nested by indentation, lists of `- ` items, plain or quoted values, and `#` comments. That is the part of YAML a title and theme variables are written in, and the library depends on nothing to read it. A `{…}` or `[…]` on one line, a `|` or `>` block of text, and an anchor are left unread; where one could hold theme variables it is a warning.

A theme variable is a colour (a name, a hex colour, or an `rgb()`, `rgba()`, `hsl()`, or `hsla()` call), `fontFamily` and `fontMono` are lists of font names, and `series` is a list of colours. A value that is none of these is left out with a warning. A colour that starts with `#` goes in quotes, since YAML reads a bare `#` as the start of a comment; one written bare is a warning. `toPlaintext()` writes a document's theme variables back into its front matter.

**Directives.** `%%{...}%%`. `SourceParser` blanks directives out of what a Mermaid parser scans and marks them `directive` for highlighting. An `init` or `initialize` directive holds the same `config` as front matter, as JSON, with single quotes read as double. Its `themeVariables` are laid over the front matter's for every diagram type, as Mermaid lays them. The sequence parser reads `%%{wrap}%%`, and the `sequence.mirrorActors` and `wrap` settings of an `init` directive (§5.2). Any other directive, and any other `init` setting, configures Mermaid's own renderer and has no effect here. In a UI diagram any directive but `init` is an error.

### 4.8 Library adapters (extension point)

For diagram types that render in terms of an imported element vocabulary (the UI diagram), adapters map `{ module, name }` pairs to standard elements and/or custom SVG/ASCII renderers. See §7.

### 4.9 Highlighting

`highlight(source)` classifies source text for syntax highlighting. It returns spans in order, never overlapping, each with `line`, `col`, and `endCol` (1-indexed, `endCol` exclusive), `from` and `to` (UTF-16 offsets), and a `kind`: `comment`, `directive`, `keyword`, `type`, `string`, `label`, `operator`, `property`, `data`, `handle`, `mode`, `event`, or `operation`. Text with no span, such as `,` or `{`, is plain.

It is editor-neutral: the library ships no colors and no editor code, and an editor maps kinds to its own styles. Each diagram highlights from the same reading it parses with (§4.2), so half-typed source highlights too, and it never throws.

A Mermaid diagram's parser marks each stretch of source as it reads it: a keyword, a declared name (`type`), free text the diagram draws (`label`), an arrow (`operator`), a class member (`property`), a style declaration or an `@{ … }` block (`data`). A later mark wins where two overlap. A line the parser cannot read keeps the marks it made before it gave up.

The UI diagram highlights from its tokens, in two layers. A lexical layer covers everything the token type settles: comments, directives, strings, arrows, argument lists, and the text of a title line. The UI classifier then classifies what needs the diagram's own knowledge, such as keywords, names, and `name=value` pairs, using the parser's own reserved words, and its ranges win where they overlap.

Each line of a front matter block is a `directive` span (§4.7). A source of no known type gets no spans.

### 4.10 File extension

Diagram sources use `.dgrm`. `.dgrm.txt` is the same format under a second name, for places that accept only `.txt`, such as email attachments, upload forms, and default apps. The examples, fixtures, and docs use `.dgrm`.

One extension covers every type, because the first line picks the type (§4.4). The API takes strings and never reads files, so the extension matters only to hosts and editors. `diagramExtensions` lists both, canonical first, and `isDiagramPath(path)` checks a path against them, ignoring case. Hosts and editor integrations use these instead of hard-coding either spelling.

When the name was chosen, no other format used `.dgrm`: Linguist did not list it and GitHub code search found no files. `.diagram` was rejected because BOUML and HL7 FHIR already use it for their own diagram files. `.gram` was rejected because it is the extension for Python PEG grammars (CPython's `Grammar/python.gram`) and speech-recognition grammars. GitHub highlighting through Linguist comes only after wide use, so until then GitHub shows `.dgrm` as plain text, the same as `.txt`.

### 4.11 Shared modules

What the diagrams have in common lives in `src/`, outside any one diagram's folder. A renderer keeps what is its own (shapes, styling, arrowheads) and takes the rest from these:

| Module | What it holds |
|--------|---------------|
| `SourceParser.ts` | The base of every Mermaid parser (§4.2) |
| `DiagramRenderer.ts` | The base of every renderer: the SVG envelope, with `accTitle` and `accDescr` as `<title>` and `<desc>`, and the room a title takes |
| `documentSettings.ts` | What a document says of itself before its diagram: front matter and `init` directives, read once for every diagram type into a title, theme variables, and warnings (§4.7). Writes theme variables back into canonical source |
| `yaml.ts` | The part of YAML front matter is written in (§4.7) |
| `text.ts` | Label text as Mermaid writes it: entity codes (`#quot;`, `#9829;`), `<br>` and `\n` line breaks (and the decoding for diagrams where `\n` is not a break), quoted and markdown strings, the bold and italic runs of a markdown string, a `<text>` element of several lines, word wrap, and the encoding that writes text back as source |
| `styling.ts` | `classDef`, `class`, `:::`, `style`, and `linkStyle` resolved to the declarations that apply to one node or line, later ones winning; the link, tooltip, and callback a `click` statement gives; the check that a word is a CSS colour; the guard that keeps a script URL out of the SVG |
| `ScopedRenderer.ts` | The base of the flowchart, state, and class renderers: the tree of nested scopes, each scope's flow direction, the recursive layout of a scope, where a thing sits in the whole drawing, and the walks that draw compounds, nodes, and edges. A renderer supplies its node sizes, its compound padding, and how it draws each thing |
| `layout.ts` | The layered layout pipeline: back edges, ranks, virtual nodes for edges that span several ranks, order within a rank, positions |
| `orientation.ts` | Flow direction: a scope is laid out down the page, then its boxes, paths, and labels are turned onto `LR`, `RL`, or `BT` |
| `edgeRouter.ts` | Paths and label positions for the edges of a layered graph: straight drops, jogs, chains through virtual nodes, twin arcs for a two-way pair, a branching fork, back edges up a channel, self loops |
| `svg.ts` | SVG primitives: the root element, escaping, text-width estimates, the diagram title, edge labels, end markers (arrowheads, circles, crosses), the frame of a compound container, the sticky note |
| `numbers.ts` | `clamp`, and the one-decimal format coordinates are written in |
| `style.ts` | The design tokens every renderer draws with. The faces and colours are the theme variables (§4.4), `DEFAULT_THEME_VARIABLES` their default values, and `withThemeVariables` what sets them for one drawing; sizes, strokes, and radii are fixed. A renderer reads a token when it draws, never when its module loads |
| `legend.ts` | A legend's entries wrapped into rows |
| `markdown.ts` | The diagrams a Markdown document holds in fenced blocks (§4.12) |

The flowchart, state, and class renderers lay out nested scopes (subgraphs, composite states, namespaces) the same way, through `ScopedRenderer.ts`: a scope is laid out on its own with `layout.ts`, takes part in its parent's layout as one box of that size, and is turned onto its direction with `orientation.ts`. The flowchart and state renderers and the UI flow route their edges with `edgeRouter.ts`.

### 4.12 Diagrams in Markdown

A Markdown document holds a diagram in a fenced code block. The first word after the fence says what the block holds, and a second word names the diagram:

````md
```dgrm checkout
flowchart TD
  Cart --> Pay
```

```story
persona: Author
action: save a spec
benefit: keep it
```
````

A `dgrm` fence holds a diagram of any type, which its first line picks, as in a `.dgrm` file. A `story` fence holds a story (§5.10).

```ts
diagramFence(info: string): { type?: string; name?: string } | undefined
fencedDiagrams(markdown: string): FencedDiagram[]
```

- `diagramFence` reads the text after a fence. `type` is the diagram type the fence fixes, absent for `dgrm`. It returns undefined for a fence that holds something else. A host with a Markdown parser of its own gives it each fence's info string.
- `fencedDiagrams` finds the diagrams in a document, in order, for a host with no Markdown parser. Each has what `diagramFence` gives, its `source`, the `line` of the document the source starts on, and `indents`, the columns of indentation taken off each source line, so a host can place an error or a highlight span in the document. Its `source` and `type` go to `parse` and `highlight`.

A fence is three or more backticks or tildes and may be indented, as inside a list item. It closes at a fence of the same character at least as long, or at the end of the document, so a block still being typed is found. A fence inside another code block is that block's text. `fencedDiagrams` reads fences line by line and knows nothing else of Markdown: a fence inside a block quote is not found.

## 5. Diagram Types

### 5.1 State diagram

**Type key:** `stateDiagram`
**Detection:** the first word of the first line is `stateDiagram-v2` or `stateDiagram` (case-insensitive). A statement may follow it on the same line.

The grammar is Mermaid 12.4.0's. `StateParser` reads the source text statement by statement, and anything that is not state diagram syntax is an error with a line and column.

#### Grammar

```
stateDiagram-v2
  direction LR
  accTitle: Order lifecycle

  [*] --> Pending
  Pending --> Active: payment received
  Pending --> Cancelled: cancelled by user
  Active --> Check
  Check --> Done: all shipped
  Check --> Active: more to ship
  Done --> [*]
  Cancelled --> [*]

  state "Awaiting approval" as Pending
  Pending: Holds stock for an hour
  state Check <<choice>>

  state Active {
    [*] --> Picking
    Picking --> Packing
    Packing --> [*]
    --
    [*] --> Billing
    Billing --> [*]
  }

  note right of Pending: Every order starts here
  note left of Done
    Final state.
    All resources released.
  end note

  classDef failed fill:#fee,stroke:#c00
  class Cancelled failed
  click Done href "https://example.com/orders"
```

Constructs:

- **States**: a bare id, wherever it is first named. `state "Text" as Id` and `Id : Text` give a state the text shown in place of its id; each further `Id : Text` is a line under it. An id is any run of characters other than whitespace, `:`, `-`, and `{`.
- **Start and end**: `[*]` as the source of a transition is the start of the scope it is written in, and as the target its end. It is not a state.
- **Transitions**: `From --> To` or `From --> To: text`. `-->` is the only arrow.
- **Composite states**: `state Id { … }`, nested freely. A state belongs to the last composite whose body names it.
- **Choice, fork, join**: `state Id <<choice>>`, `<<fork>>`, `<<join>>`, or the same word in `[[ ]]`.
- **Concurrency**: `--` on a line of its own inside a composite splits it into regions, each with its own `[*]`.
- **Notes**: `note left of Id: text`, `note right of Id: text`, or the block form, `note left of Id`, lines of text, `end note`.
- **Direction**: `direction TB|TD|BT|LR|RL`, at the top level for the diagram and inside a composite for that composite.
- **Styling**: `classDef name property:value,…`, `class Id[,Id] name`, `Id:::name` on a state where it is used, `style Id[,Id] property:value,…`. The class named `default` applies to every state.
- **Links**: `click Id href "url"` or `click Id "url" "tooltip"`.
- **Accessibility**: `accTitle: Text`, `accDescr: Text`, `accDescr { … }`. The title comes from front matter (§4.7), and `toPlaintext()` writes it back there.
- **Text**: `<br>` in any spelling and `\n` break a line; entity codes (`#quot;`, `#9829;`) are their characters. A `%%` comment may end any line, and a line that starts with `#` is a comment. Keywords are read in any case.
- **One statement to a line.** `hide empty description` and `scale <n> width` are read and change nothing.

#### AST

```ts
type StateDiagramAST = DiagramAST & {
  type: 'stateDiagram';
  direction: StateDirection;           // 'TB' unless a top-level direction says otherwise
  states: StateNode[];                 // the top level; a composite holds its own in `children`
  transitions: Transition[];
  notes: StateNote[];
  classDefs: Record<string, string[]>; // class name to its declarations
};

type StateDirection = 'TB' | 'BT' | 'LR' | 'RL';

type StateNode = {
  id: string;
  label?: string;                      // `state "text" as id`, or the first `id : text`
  descriptions?: string[];             // each further `id : text`
  kind: 'state' | 'choice' | 'fork' | 'join';
  children?: StateNode[];              // present, even when empty, for a state with a `{ … }` body
  regions?: number;                    // on a composite that `--` splits: how many regions
  region?: number;                     // on a child of such a composite: its region, from 0
  direction?: StateDirection;          // `direction` inside this composite's body
  classes?: string[];                  // from `class` and `:::`, in order
  styles?: string[];                   // from `style`
  click?: Click;
};

type Transition = {
  from: string;                        // a state's id, or `[*]`
  to: string;
  label?: string;
  scope?: string;                      // for a transition from or to `[*]` inside a composite: its id
  region?: number;                     // with `scope`, when that composite has regions
};

type StateNote = { position: 'left of' | 'right of'; state: string; text: string; };

type Click = {
  href?: string;
  target?: '_self' | '_blank' | '_parent' | '_top';
  tooltip?: string;
  callback?: string;
  callbackArgs?: string;
};
```

`[*]` appears only as a transition's `from` or `to`. Labels, descriptions, and note text are stored as displayed: entity codes decoded, line breaks as `\n`. `Click` is shared with the flowchart and class diagrams (`src/styling.ts`).

#### Rendering

- **Start and end.** A filled dot for a start and a ringed one for an end, one of each for every scope that uses `[*]`.
- **Composite states.** A composite is laid out on its own and drawn as a framed box with its name in the header, the same frame a flowchart subgraph has. Regions sit side by side across the way the composite flows, parted by a dashed line.
- **Direction.** The top level flows the way the diagram says. A composite flows top to bottom unless it states a direction of its own; one with a transition across its border flows the way its parent does, as in Mermaid.
- **Transitions across a composite's border** are drawn from where the two boxes are once every scope is placed, and pass behind the headers they cross.
- **Notes** sit beside their state, or outside the outermost composite that holds it. In a diagram that flows sideways, `left of` is above the state and `right of` below it.
- **Styling.** A state is a dark box with a white name unless a class or a style gives it a fill; its name is then coloured to stay readable on that fill.

#### Mermaid coverage

| Feature | Status |
|---------|--------|
| States, `[*]` start and end | Drawn |
| `state "Text" as Id`, `Id : Text`, further description lines | Drawn |
| Composite states, nested | Drawn |
| Transitions with text, on several lines | Drawn |
| `<<choice>>`, `<<fork>>`, `<<join>>` | Drawn: a diamond, and a bar across the flow |
| Concurrent regions (`--`) | Drawn |
| Notes, on one line and as a block | Drawn |
| `direction`, for the diagram and for a composite | Drawn |
| `classDef`, `class`, `:::`, `style` | Drawn |
| `click` with a link and a tooltip | Drawn: the state is wrapped in a link |
| accTitle / accDescr | Supported |
| Title | From front matter; Mermaid has no title statement here |
| Floating note (`note "text" as N`) | Parsed with a warning; not drawn, as in Mermaid |
| `hide empty description`, `scale <n> width` | Parsed; no effect |

#### Known issues

- Edges go through the shared router (`src/edgeRouter.ts`): twin arcs for a pair with both directions, fan lanes where several edges share a node, back edges up a channel beside the graph. Two or more transitions the same way between one pair of states are drawn on one line, with only their text apart.
- `[*]` on a line of its own, and a class on `[*]`, are read with a warning and not drawn.

### 5.2 Sequence diagram

**Type key:** `sequenceDiagram`
**Detection:** the first line starts with `sequenceDiagram`, in that case, as Mermaid's own detector reads it. Statements may follow on the same line after a `;`.

The grammar is Mermaid 12.4.0's. `SequenceParser` reads the source text statement by statement the way Mermaid's lexer does, and anything that is not sequence syntax is an error with a line and column.

#### Grammar

```
sequenceDiagram
  title Sign-in flow

  box Purple Front end
    actor U as User
    participant Web@{ "type": "boundary" } as Web app
  end
  participant API
  participant DB@{ "type": "database", "alias": "Orders<br/>database" }

  autonumber 10 5

  U ->> Web: Place order
  Web ->>+ API: POST /orders
  API -->>- Web: 201 Created
  Web ()->>() API: on the lifeline dots

  Note over Web, API: They agree
  note left of U: wrap: A long note that wraps to its column

  create participant Log
  API -) Log: wrote
  destroy Log
  API -x Log: closed

  loop Every minute
    Web ->> API: Ping
  end

  opt When signed in
    API -->> Web: Profile
  end

  alt API is up
    API -->> Web: Pong
  else API is down
    Web ->> Web: Retry later
  end

  par Tasks
    Web ->> API: Task A
  and
    Web ->> DB: Task B
  end

  critical Connect to the database
    API --> DB: connect
  option Network timeout
    API ->> API: Log error
  end

  rect rgb(240, 240, 240)
    API ->> Web: Wrap-up
  end

  break Connection lost
    Web ->> Web: Abort
  end

  link API: Dashboard @ https://example.com/api
```

Constructs:

- **Participants**: `participant Id` or `actor Id`, with an optional `@{ "type": …, "alias": … }` and an optional `as Label`. The type is one of `participant`, `actor`, `boundary`, `control`, `entity`, `database`, `collections`, `queue`, and decides the symbol. An id may hold spaces, dashes, `=`, digits, and non-ASCII letters. A participant a message or note names is declared by it. A later declaration that gives no label changes nothing.
- **Boxes**: `box [colour] [label]`, participant declarations, `end`. The colour is a CSS colour name, `rgb()`, `rgba()`, `hsl()`, `hsla()`, or `transparent`.
- **Creation and destruction**: `create participant|actor …` before the message that creates it; `destroy Id` before the message that ends it.
- **Messages**: `From <arrow> To: text`. `+` after the arrow activates the receiver; `-` ends an activation of the sender. `()` before or after the arrow puts that end on a central connection dot. `wrap:` or `nowrap:` before the text sets wrapping for that message.
- **Notes**: `note over A`, `note over A, B`, `note left of A`, `note right of A`, each followed by `: text`.
- **Activations**: `activate Id` / `deactivate Id`. Deactivating a participant that is not active is an error.
- **Blocks**: `loop`, `opt`, `alt` / `else`, `par` / `and`, `par_over`, `critical` / `option`, `break`, `rect <colour>`, each closed by `end`, nested freely.
- **`autonumber`**: plain, `autonumber <start> [<step>]` with up to two decimals, or `autonumber off`. The count runs from the first message whether or not it shows.
- **Actor menus**: `link Id: Label @ URL`, `links Id: {json}`, `properties Id: {json}`, `details Id: text`. Parsed onto the participant; not drawn.
- **Title and accessibility**: `title Text`, `title: Text`, `accTitle: Text`, `accDescr: Text`, `accDescr { … }`.
- **Text**: `<br>` in any spelling breaks a line; entity codes (`#9829;`, `#infin;`) are their characters; `#` starts a comment and `;` ends a statement, so they are written `#35;` and `#59;` in text. Keywords are read in any case.
- **Directives**: `%%{wrap}%%` wraps every message and note; `sequence.mirrorActors` in an `init` directive turns off the participants at the foot.

Arrows, each as written and with `--` for a dotted line:

| Form | Meaning |
|------|---------|
| `->`, `-->` | Line, no arrowhead |
| `->>`, `-->>` | Line with an arrowhead |
| `<<->>`, `<<-->>` | Arrowheads at both ends |
| `-x`, `--x` | Cross at the end |
| `-)`, `--)` | Open (async) arrowhead |
| `-\|\`, `--\|\` | Top half arrowhead |
| `-\|/`, `--\|/` | Bottom half arrowhead |
| `/\|-`, `/\|--` | Top half arrowhead at the sender |
| `\\|-`, `\\|--` | Bottom half arrowhead at the sender |
| `-\\`, `--\\` | Top stick arrowhead |
| `-//`, `--//` | Bottom stick arrowhead |
| `//-`, `//--` | Top stick arrowhead at the sender |
| `\\-`, `\\--` | Bottom stick arrowhead at the sender |

#### AST

```ts
type SequenceDiagramAST = DiagramAST & {
  type: 'sequenceDiagram';
  participants: Participant[];
  boxes: ParticipantBox[];
  statements: SequenceStatement[];
  wrap: boolean;
  mirrorActors: boolean;
};

type ParticipantKind =
  | 'participant' | 'actor' | 'boundary' | 'control'
  | 'entity' | 'database' | 'collections' | 'queue';

// Statements and boxes refer to a participant by its id, in `actor` / `actors`.
type Participant = {
  id: string;
  label?: string;
  kind: ParticipantKind;
  links?: Record<string, string>;
  properties?: Record<string, unknown>;
  details?: string;
};

type ParticipantBox = { color?: string; label?: string; actors: string[]; };

type Section = { label: string; statements: SequenceStatement[] };

type SequenceStatement =
  | { kind: 'message'; from: string; to: string; label: string; arrow: ArrowType;
      central?: 'from' | 'to' | 'both'; wrap?: boolean; }
  | { kind: 'note'; position: 'over' | 'left of' | 'right of'; actors: string[];
      text: string; wrap?: boolean; }
  | { kind: 'activation'; actor: string; active: boolean; }
  | { kind: 'create'; actor: string; }
  | { kind: 'destroy'; actor: string; }
  | { kind: 'autonumber'; visible: boolean; start?: number; step?: number; }
  | { kind: 'loop' | 'opt' | 'break'; label: string; statements: SequenceStatement[]; }
  | { kind: 'alt'; branches: Section[]; }
  | { kind: 'par'; overlap: boolean; branches: Section[]; }
  | { kind: 'critical'; label: string; statements: SequenceStatement[]; options: Section[]; }
  | { kind: 'rect'; color: string; statements: SequenceStatement[]; };
```

`ArrowType` is the arrow as written, one of the 26 forms above. `label` and `text` are stored as displayed: entity codes decoded, line breaks as `\n`. `+` and `-` on an arrow become an `activation` statement after the message.

#### Mermaid coverage

| Feature | Status |
|---------|--------|
| Participants, the stick-figure `actor`, and the six `@{ "type" }` symbols | Drawn |
| `as` labels and inline `alias`, on several lines | Drawn |
| `box` with a colour and a title | Drawn; an opaque colour is laid on as a tint |
| `create` / `destroy` | Drawn: the symbol at the creating message, a cross where the lifeline ends |
| All 26 arrows and `()` central connections | Drawn |
| `activate` / `deactivate` and the `+` / `-` shorthand, stacked | Drawn |
| Notes, on several lines, wrapped on request | Drawn |
| `loop`, `opt`, `alt`, `par`, `critical`, `break`, `rect`, nested | Drawn |
| `par_over` | Drawn as `par`, as Mermaid 12 draws it |
| `autonumber` with a start, a step, and `off` | Drawn |
| Title / accTitle / accDescr | Supported |
| `link`, `links`, `properties`, `details` | Parsed onto the participant; not drawn |
| `init` directive settings other than `sequence.mirrorActors`, `wrap`, and `themeVariables` | Ignored |

#### Known issues

- Actor menus (`link`, `links`, `properties`, `details`) have no drawing: Mermaid shows them as a pop-up, which a static SVG has no equivalent for.
- A destroyed participant's lifeline ends in a cross; Mermaid also draws its symbol again at that point.
- `wrap:` in front of a block label, a participant label, or a box title is read and has no effect: only messages and notes wrap.
- Half and stick arrowheads turn with their line, as Mermaid's do, so a "top" head on a message drawn right to left sits below the line.

### 5.3 Flowchart

**Type key:** `flowchart`
**Detection:** the first word of the first line is `flowchart`, `graph`, or `flowchart-elk`, in that case. All three are read and drawn the same way.

The grammar is Mermaid 12.4.0's. `FlowchartParser` reads the source text statement by statement, and anything that is not flowchart syntax is an error with a line and column.

#### Grammar

```
flowchart TD
  %% HTTP request handler pipeline

  Start([Incoming request]) --> Auth{Has auth header?}
  Auth -->|no| Reject[/Return 401 Unauthorized/]
  Auth -- yes --> Validate

  subgraph Validate[Validation]
    direction LR
    V1[Parse JSON body] --> V2{Schema valid?}
    V2 -->|yes| V3[Resolve referenced entities]
  end

  Validate --> Cache[(Cache lookup)]
  Cache -->|hit| Cached([Return cached response])
  Cache -->|miss| DB@{ shape: cyl, label: "Query database" }
  DB ==> Process[[Process result]]
  Process --> Store[(Write cache)] & Audit@{ shape: doc, label: "Audit log" }
  Store respond@--> Respond(["`Return **response**`"])
  respond@{ animate: true }

  Reject & Cached & Respond --> Done(((End)))
  Process -. on error .-> Reject
  Audit ~~~ Done

  classDef failure fill:#fee,stroke:#c00
  class Reject failure
  style Done stroke-width:3px
  linkStyle 0 stroke:#555
  click Start href "https://example.com/docs" "Open the docs" _blank
```

Constructs:

- **Header.** `flowchart <direction>`, `graph <direction>`, or `flowchart-elk <direction>`. Direction is one of `TB`, `BT`, `LR`, `RL`; `TD` is `TB`, and `>`, `<`, `^`, `v` are `LR`, `RL`, `BT`, `TB`. With none it is `TB`. A `direction <direction>` statement at the top level sets it too.
- **Nodes.** A bare id is a `rect`. A shape literal follows the id: `Id[text]`, `Id(text)`, `Id([text])`, and the rest of the table below. `Id@{ shape: name, label: "text" }` gives any Mermaid shape by its short name or an alias, in lower case. The last text and shape given for a node are the ones used. An id runs up to whitespace, a bracket, or the start of a link, and may hold non-ASCII letters.
- **Icon and image nodes.** `Id@{ icon: "name", form: square|circle|rounded, pos: t|b, h: n }` and `Id@{ img: "url", w: n, h: n, pos: t|b, constraint: on|off }`, each with an optional `label`.
- **Links.** `From <link> To`, chained freely: `A --> B --> C`. A link is a line (`--`, `==` thick, `-.` dotted, `~~~` invisible) with an optional end on either side (`>` and `<` an arrowhead, `o` a circle, `x` a cross). Extra dashes, equals signs, or dots ask the link to span more ranks. See the table below.
- **Link text.** After the link in bars, `-->|text|`, or in the middle of it: `-- text -->`, `== text ==>`, `-. text .->`.
- **Several nodes.** `A & B --> C & D` links every node on the left to every node on the right. One source to several targets (`A --> B & C`) is one arrow that branches.
- **Edge ids.** `From id@--> To` names an edge. `id@{ animate: true }`, `id@{ animation: fast|slow }`, `id@{ curve: name }`, and `id@{ step: n }` then set its properties, and `class` and `style` can name it.
- **Subgraphs.** `subgraph Id` … `end`, nested freely; `subgraph Id[Title]`, `subgraph "Title"`, or `subgraph Several words` for a title. An optional `direction` inside sets how its contents flow. A subgraph's id is a link endpoint like a node's. A node belongs to the first subgraph that mentions it. `Id@{ view: collapsed }` draws a subgraph as one node.
- **Styling.** `classDef name[,name] property:value,…`; `class Id[,Id] name` and `Id:::name` to apply one; `style Id[,Id] property:value,…`; `linkStyle <n>[,<n>] property:value,…` or `linkStyle default …` for links, counted from 0 in the order written. The class named `default` applies to every node.
- **Links out.** `click Id href "url" "tooltip" _blank`, `click Id "url"`, `click Id call fn(args)`, `click Id fn "tooltip"`.
- **Text.** In quotes it may hold any character and span lines; `` "`markdown`" `` gives `**bold**` and `*italic*`. `<br>` in any spelling and `\n` break a line; entity codes (`#quot;`, `#9829;`) are their characters.
- **Accessibility.** `accTitle: Text`, `accDescr: Text`, `accDescr { … }`. The title comes from front matter (§4.7).
- **Statement ends.** A line end or a `;`.

Shape literals:

| Literal | Shape |
|---------|-------|
| `Id[text]` | `rect` |
| `Id(text)` | `rounded` |
| `Id([text])` | `stadium` |
| `Id[[text]]` | `fr-rect` (subroutine) |
| `Id[(text)]` | `cyl` (database) |
| `Id((text))` | `circle` |
| `Id(((text)))` | `dbl-circ` |
| `Id{text}` | `diam` (decision) |
| `Id{{text}}` | `hex` |
| `Id[/text/]` | `lean-r` (parallelogram) |
| `Id[\text\]` | `lean-l` (parallelogram, leaning left) |
| `Id[/text\]` | `trap-b` (trapezoid, narrow top) |
| `Id[\text/]` | `trap-t` (trapezoid, narrow bottom) |
| `Id>text]` | `odd` (flag) |
| `Id(-text-)` | `ellipse` |

The AST names a shape by Mermaid's short name. `@{ shape: … }` takes every short name and alias in Mermaid 12.4.0's shape table (`src/diagrams/flowchart/flowchartShapes.ts`). The short names: `bang`, `bolt`, `bow-rect`, `brace`, `brace-r`, `braces`, `browser`, `bucket`, `circle`, `cloud`, `console`, `cross-circ`, `curv-trap`, `cyl`, `datastore`, `dbl-circ`, `delay`, `diam`, `div-rect`, `doc`, `docs`, `f-circ`, `flag`, `flip-tri`, `folder`, `fork`, `fr-circ`, `fr-rect`, `h-cyl`, `hex`, `hourglass`, `lean-l`, `lean-r`, `lin-cyl`, `lin-doc`, `lin-rect`, `notch-pent`, `notch-rect`, `odd`, `person`, `rect`, `rounded`, `sl-rect`, `sm-circ`, `st-rect`, `stadium`, `tag-doc`, `tag-rect`, `text`, `trap-b`, `trap-t`, `tri`, `win-pane`. The ellipse has a bracket form and no name.

Links:

| Form | `stroke` | Ends | Visual |
|------|----------|------|--------|
| `-->` | `normal` | arrow at the target | Solid line with arrowhead |
| `---` | `normal` | none | Solid line |
| `==>`, `===` | `thick` | arrow, none | Thick solid line |
| `-.->`, `-.-` | `dotted` | arrow, none | Dotted line |
| `~~~` | `invisible` | none | Nothing drawn; the link still places its nodes |
| `--o`, `--x` | `normal` | circle, cross | Solid line ending in a circle or a cross |
| `<-->`, `o--o`, `x--x` | `normal` | the same at both ends | Solid line with an end at each node |
| `--->`, `-..->`, `===>` | as above | as above | The same link, asked to span two ranks; each further character adds one |

Any end goes with any stroke: `<==>`, `<-.->`, `==o`, `-.-x`.

#### AST

```ts
type FlowchartAST = DiagramAST & {
  type: 'flowchart';
  direction: FlowDirection;
  nodes: FlowNode[];
  edges: FlowEdge[];
  subgraphs: FlowSubgraph[];
  classDefs: Record<string, string[]>;  // class name to its declarations
  defaultLinkStyle?: string[];          // `linkStyle default …`
  defaultInterpolate?: string;          // `linkStyle default interpolate …`
};

type FlowDirection = 'TB' | 'BT' | 'LR' | 'RL';
type Styled = { classes?: string[]; styles?: string[] };  // from `class` / `:::`, and from `style`

type FlowNode = Styled & {
  id: string;
  label?: string;                       // the id is shown when absent; a line break is `\n`
  labelType?: 'markdown';
  shape: FlowShape;                     // a Mermaid short name, or 'ellipse'
  icon?: { name: string; form?: 'square' | 'circle' | 'rounded'; pos?: 't' | 'b'; h?: number };
  image?: { src: string; pos?: 't' | 'b'; w?: number; h?: number; constraint?: 'on' | 'off' };
  click?: Click;                        // see §5.1
};

type FlowEdge = Styled & {
  from: string;
  to: string;
  label?: string;
  labelType?: 'markdown';
  stroke: 'normal' | 'thick' | 'dotted' | 'invisible';
  start: FlowMarker;                    // the end at the source
  end: FlowMarker;                      // the end at the target
  length: number;                       // ranks the edge asks to span: 1, or more
  fork?: number;                        // shared by the edges of one `A --> B & C`
  id?: string;                          // `id@-->`
  animation?: 'fast' | 'slow';
  curve?: string;                       // `@{ curve: … }` or `linkStyle … interpolate …`
  step?: number;
};

type FlowMarker = 'none' | 'arrow' | 'circle' | 'cross';

type FlowSubgraph = Styled & {
  id: string;
  label?: string;
  labelType?: 'markdown';
  direction?: FlowDirection;
  children: string[];                   // ids of nodes and nested subgraphs
  collapsed?: boolean;                  // `id@{ view: collapsed }`
};
```

A subgraph written with a title and no id is numbered as Mermaid numbers it: `subGraph0`, `subGraph1`, ….

#### Rendering

Renderer-side concepts that aren't AST-level:

- **Recursive scope layout.** Each subgraph is laid out in its own scope; its compound container becomes a single sized box in the parent layout, sized from the inner layout's dimensions plus header/padding.
- **Direction.** Every scope is laid out down the page and then turned onto the direction it flows. A subgraph with a `direction` of its own keeps it only while none of its nodes link outside it; otherwise, as in Mermaid, it flows the way its parent does.
- **Cross-scope edges.** Edges whose endpoints span scopes (e.g. an inner subgraph node → a root node) project a phantom edge into the LCA scope's ranking pass so the compound's column lines up correctly with its downstream partners. The real path is drawn separately, from where the two boxes are once every scope is placed.
- **Forks.** The edges of one `A --> B & C` leave `A` as one line that branches, and carry their text once.
- **Collapsed subgraphs.** A collapsed subgraph is drawn as one node: what it holds is hidden, an edge crossing its border ends on it, and an edge wholly inside it is dropped.
- **Per-shape edge anchors.** Diamonds and cylinders project source/target arrow endpoints onto their actual outline (diamond edges, cylinder ellipses) instead of the bounding-rect midpoint, so arrows attach to the visible shape.
- **Compound frame styling.** Subgraphs are drawn via the shared `renderCompoundFrame` helper (also used by the state diagram's composite states and the class diagram's namespaces) — a rounded white body with a dark header strip and white label.
- **Animation.** An edge with `animation` is dashed and its dashes march, by an SVG `<animate>`. An edge with a `step` shows a dot that travels it during that step of the cycle.

#### Mermaid coverage

| Feature | Status |
|---------|--------|
| `flowchart`, `graph`, `flowchart-elk` | Supported; `flowchart-elk` is laid out as the others are |
| Direction `TB` / `TD` / `BT` / `LR` / `RL`, the `>` `<` `^` `v` forms, and the `direction` statement | Drawn |
| Per-subgraph `direction` | Drawn, under Mermaid's rule above |
| Every bracket shape, and every `@{ shape: … }` name and alias | Drawn |
| Every link: three strokes and the invisible link, arrow, circle, and cross ends at either side, longer links | Drawn |
| Link text, after the link or in the middle of it | Drawn |
| `&`, and chained links | Drawn; one source to several targets is one branching arrow |
| Edge ids, `animate`, `animation`, `step` | Drawn |
| Subgraphs, nested, with every title form | Drawn |
| Collapsed subgraphs | Drawn as one node |
| Cross-scope edges, and edges that end on a subgraph | Drawn |
| Quoted strings, markdown strings, `<br>`, entity codes | Drawn |
| `classDef`, `class`, `:::`, `style`, `linkStyle`, the `default` class | Drawn |
| `click` with a link, a tooltip, and a target | Drawn: the node is wrapped in a link |
| `click` with a callback | Carried on the node as `data-callback` and `data-callback-args`; a static SVG runs nothing |
| Image nodes (`@{ img: … }`) | Drawn |
| Icon nodes (`@{ icon: … }`) | Drawn as the icon's frame with its name inside: there are no icon packs to draw from |
| `fa:fa-…` in text | Left out of the text drawn |
| accTitle / accDescr | Supported |
| Title | From front matter; Mermaid has no title statement here |
| Curves: `@{ curve: … }`, `linkStyle … interpolate …` | Parsed; not drawn |
| Front matter `config` and `init` directives: theme name, look, layout | Ignored; `themeVariables` are read (§4.7) |

#### Future enhancements

Tracked here rather than in §9 because none of them block the next diagram types.

- **Per-shape edge anchors for circles / double-circles.** Diamonds and cylinders already project source/target arrow endpoints onto the actual outline. Circles and double-circles still attach at the bbox edge — which happens to coincide with the circle's edge at center, but not for offset fan-out arrows.

### 5.4 UI diagram

**Type key:** `ui`
**Detection:** first line is `ui` (case-insensitive)
**Status:** implemented.

A `ui` document describes an app's user interface as components: what each is made of, what it shows, what data it reads and writes, what a person can do in it, and how it looks in each of its modes. The same document renders two ways: **frames** (each screen and component drawn in each of its views) and **flow** (screens as thumbnails, joined by the moves between them). It records composition, data dependencies, and interaction surfaces. It does not define execution: nothing in it says when, in what order, or how often anything happens.

This section has three parts that are kept strictly apart. §5.4.1 is the language. §5.4.2 is the standard library the language imports. §5.4.3 is one worked example; every noun in it (`band`, `album`, `track`) belongs to the example and to nothing else.

#### 5.4.1 Language

**Document.** A `ui` document is a list of declarations. References resolve after the whole document is read, so declaration order is free except inside a component body.

```
ui
  use "<module>" <Name>, <Name>, …     % element types, or another document's declarations, by name
  use "<module>" as <Alias>            % the same, namespaced
  api "<module>" <name>, <name>, …     % operations, by name
  api "<source>"                       % operations from a formal source
  in ~<name>                           % app data, in scope everywhere
  layout <Name>[(<param>, …)] … end
  screen <Name> route=<path> [layout=<Layout>[(<args>)]] [@<mode> …] … end
  component <Name>[(<param>, …)] [@<mode> …] … end
end
```

Nothing resolves without a declaration. Element types come from `use`; operations come from `api`. With names listed, every `in` and `out` must name one of them. With no names, the module is a formal source (an OpenAPI or GraphQL document) and any operation is accepted; checking those names against the source is a step outside this library.

**Modules.** A `use` module is either an adapter module (element types, §7) or another `ui` document. The host decides what a module string means; the library treats it as opaque. An imported name is in scope as if declared here: an imported screen is a target for `go` and `to=`, with its route params checked; an imported layout is valid in `layout=`; an imported component is valid in a tree, with its parameter list. The alias form addresses them as `Alias.Name`. Imports are explicit and not transitive, and an imported declaration resolves its own names in its home document; nothing from the importer leaks in. A name both declared and imported is a duplicate. Documents may import each other in cycles. A document parsed alone (`parse`) accepts a `use` of a module it cannot see with a warning: those names are unchecked, an instance draws as a placeholder box, a `go` to one takes any arguments and ends at a stub in the flow, and a `layout=` naming one leaves the screen bare. The set form (`parseUiApp`, §4.4) resolves them.

**Sigils.** Three, each marking one kind of thing. Position tells a declaration from a reference.

| Sigil | Thing | Declared | Referenced |
|---|---|---|---|
| `#` | an instance in a tree | on its tree line: `Input #query` | anywhere in the component: `#query.value`, `#query selected` |
| `@` | a mode of a component | on the header: `component Nav @none @search` | in actions and overrides: `=> @search`, `#nav @search`; alone, as the subject of a `when`: `when @` |
| `$` | an event | where emitted: `=> $open(band)` | where handled: `$open(picked) => …` |
| `~` | an io operation | by `in` or `out`: `in ~band(id)` | in actions, and as the subject of a `when`: `=> ~signIn`, `when ~band` |

The data an `in` returns is addressed by the operation's name without the sigil: `~band` is the request, `band` is what came back.

**Reserved words.** `ui use api in out screen layout component list as modal when else end go`, the io modes `loading error ready empty`, and the flag `hidden`. Attribute keys the language owns: `route`, `layout`, `direction`. Everything else lowercase on an element line comes from that element's contract (§5.4.2).

**Component body, in this order:** io declarations, the tree, then component-level `when` blocks. The order is enforced so a reader meets every name before it is used.

```
component TicketPicker(show)
  in  ~quote(show=show.id, qty=#qty.value)
  out ~order(show=show.id, qty=#qty.value)
    ready => go Ticket(id=order.id)
  end

  <tree>

  when <subject>
    <label> { <override>; … }
  end
end
```

**Io.** `in ~name(args)` declares a read; `out ~name(args)` declares a write. An `in` runs on entry and again whenever an argument changes. An `out` runs when an action names it. Arguments are named (`name=value`), with `name` short for `name=name`. An operation's modes are `loading`, `error`, `ready`, and, for an `in` whose data is a list, `empty`; An io block holds outcome lines only, `<mode> => <action>`: what happens on entering that mode. What the component looks like in a mode is in the tree, under `when ~name`. An `in` is `ready` at rest; an `out` is idle until named. A write's result is in hand in its `ready` outcome: `go Ticket(id=order.id)`.

**Tree.** A sequence of lines; a line with children has a block closed by `end` (or a `{ a; b }` brace block, the same thing on one line).

```
<Type> ["content"] [#handle] [key=value …] [flag …] [$event[(param)] => <action> …]   element
<Type>(<args>) [#handle] [$event[(param)] => <action> …]                               component use
list <data> as <item> [direction=row] … end
when <subject> … end
modal … end
```

- Content is a quoted string; `{path}` inside it interpolates data: `Heading "{band.name}"`, `Text "Hi, {session.user.name}"`. The path is a data path or `#handle.value`; braces that hold anything else are text.
- An attribute is `key=value`. The value is one of: quoted text, a word, a number, a ratio (`aspect=16/9`), a data path (`src=band.image`, `options=genres`, `value=profile.name`), or, for a link's `to=`, a screen call (`to=Band(id=show.band.id)`). Text that is more than one word is quoted, and quoted text is always text: `value="profile.name"` is those words, `value=profile.name` is data.
- A component takes arguments in parens, named, with the shorthand: `FollowButton(band)` is `FollowButton(band=band)`. A value is a data path, `#handle.value`, a Name, a number, a ratio, or quoted text; quoted text is literal, so `Card(title="Hello")` shows Hello where the component writes `{title}`. An operation, a mode, and an event are not values.
- `#handle` makes the instance addressable; unique within the component. A handle is needed only where something refers to it.
- Flags are bare words the element's contract defines (`primary`, `disabled`, `controls`), plus `hidden`.
- A **handler** is `$event[(param)] => action`, on the line of the element or instance that fires the event. `click` is an event of every element; other events come from the contract, and a component's events are what it emits. A component event carries at most one value; the handler binds it to a name that is in scope on that line: `BandResult(band) $open(picked) => go Band(id=picked.id)`. A line may carry several handlers.
- `list <data> as <item>` draws its body once per item; the item name is in scope inside the body.
- `modal … end` draws its body over the component, dimming it.

**Lists.** A list is `(item, item, …)` directly after the name it belongs to, on one line. It holds a component's or a layout's parameters (`component Card(title, size)`); the arguments of a component use, an operation, a `go`, a `layout=`, or a link's `to=` (`Card(title="Hello", size=2)`, `to=Band(id=show.band.id)`); the one parameter of a mode or a handler (`@playing(current)`, `$open(picked)`); or the one value an action gives a mode or an event (`=> @playing(picked)`). An item is a value, or `name=value`. A value is a data path, a Name, a number, a ratio, `#handle.value`, or quoted text, and quoted text may hold `(`, `)`, `,`, and `=`. Spaces inside a list do not matter, and an empty list, `Card()`, is no arguments. Items are separated by exactly one comma: none missing, doubled, leading, or trailing. The names of a `use` and of an `api` follow the same rule. `to=` and `layout=` are the only attributes that are calls, and a call is written bare: in quotes it is text.

**Actions.** What follows `=>`, after an event or an io mode. Every action starts with a sigil or a verb:

```
@mode[(value)]        enter a mode; the value fills the mode's parameter
$event[(value)]       emit an event to the parent
~op                   run a write, or re-run a read
go Screen[(args)]     navigate; args are the screen's route params
```

**Modes.** A mode is one discrete appearance of a component, declared on its header: `screen Band … @shows @albums @about`. The first declared is the start. A mode may take one parameter, `@playing(current)`, which is in scope inside the `playing` case of `when @` and in that mode's overrides; entering it supplies the value, `=> @playing(picked)`. Modes are flat: a component with two independent axes of state is two components. Io modes are the reserved four and are never declared.

**`when`.** The one conditional, a switch. Its subject is the component's mode (`when @`), one operation's state (`when ~op`), or a data path (`when path`). Each case is a label of that subject with a block: `label { … }` on one line, or the label, its lines, and `end`. In the tree a case holds tree lines, laid into the container the `when` sits in, with no wrapper. At component level it holds overrides. One `when` is one or the other.

```
when ~signIn                 % one operation's state: loading, error, ready, empty
  error   { Text "Wrong email or password." }
  loading { Button "Signing in…" busy disabled }
  else    { Button "Sign in" primary $click => ~signIn }
end

when current                 % a data path's value: a Name, "text", a number, true, false
  Search  { #search selected }
  Library { #library selected }
end

when show.soldOut
  true { Text "Sold out" }
  else { TicketPicker(show) }
end

when @                       % the component's mode; a case of several lines closes with end
  shows
    list shows as show
      ShowRow(show) $open(picked) => go Show(id=picked.id)
    end
    when ~shows
      empty { Text "No upcoming shows." }
    end
  end
  about { Text "{band.bio}" }
end
```

Under `when @` the labels are the modes on the header. Under `when ~op` they are `loading`, `error`, `ready`, and `empty`. Under `when path` they are values. The first matching case wins, and `else` is the last. No match draws nothing. `=>` never appears in a case: it leads to an action, and a case leads to a block. A boolean is switched on its values, `true` and `false` or `else`. `when` is a block like every other, `when @ … end` or `when @ { … }`, and so is each case.

`true` and `false` are values wherever a value is written, so a screen can give one to its layout: `layout=Shell(compact=true)`.

**Overrides.** `#handle ["content"] [key=value …] [flag …] [@mode[(value)]] [$event => action …]`: a change to an instance the tree declares, in a component-level `when` case. `#search selected` marks a link; `#nav @search` sets a component instance's mode; `#audio $pause => @paused` adds a handler in that mode only. Overrides never add nodes: everything drawable is in the tree.

**Layouts.** `layout Name(params) … end` is a component that wraps screens: its tree holds exactly one `Outlet`, where the screen goes, and whatever every wrapped screen shares. A screen names its layout with `layout=Name`, passing arguments like any component use, `layout=AppShell(current=Search)`; a parameter not passed is not in hand, so a `when` on it matches nothing. A screen that names no layout has none; nothing applies implicitly. Navigation declared in a layout, or in a component it embeds, is available from every screen it wraps.

**Where the app opens.** The screen whose `route=/`. A document on its own need not have one; a set rendered together must have exactly one across its documents.

**Theme.** A ui document is drawn in the theme variables like every other diagram (§4.4), and sets its own in its front matter (§4.7). `uiInk` is the interface's own color: frame borders, buttons, headings, text, the flow's screen outlines. `uiAccent` is the callout badges, which draw as an accent disc with a numeral in `primaryTextColor` or in the ink, whichever contrasts with the accent, so a badge is distinct from any control it sits on. They are `#1f2937` and `#3299f6` by default. The grays for secondary text, lines, and surfaces are `uiInkSoft`, `uiMuted`, `uiLine`, and `clusterBkg`.

**Title.** `title Text`, `accTitle Text`, and `accDescr Text`, each on a line of its own at document level. The text is the rest of the line as written, trimmed. A `:` after the keyword is optional and is not part of the text: `title: Sign-in flow` and `title Sign-in flow` are the same. What each is for is in §4.5.

**Data and scope.** One namespace per component, every name declared once: parameters, route parameters, the names of its `in` and `out` operations, and document-level `in`. List items are in scope in the list body, a mode's parameter inside that mode, a handler's parameter on its line. A bare lowercase name is always data; an instance's one readable property is `#handle.value`. A node bound to data that is not in hand is not drawn, so a frame in `~band.loading` shows what does not depend on `band`.

**Checks.** All structural. The parser reports an error for each:

- an element or component name that is neither imported nor declared; a namespace alias that is not imported
- an operation no `api` declares; an `~op` used in a component that neither declares it with `in`/`out` nor has it as document-level `in`
- a handler for an event the element or component does not fire; a parameter bound on an event that carries no value; an event a child emits that the parent never handles
- a data path whose head nothing supplies; an instance's value addressed bare (`q.value` for `#q.value`); a name declared twice
- an argument a component reads into, given something with nothing inside to read: where the component's body holds `{item.name}`, or passes `item` whole to a component that does, every use gives `item` a data path or `#handle.value`, and text, a number, a ratio, or a name is an error at the argument (`Card reads item.name, but item is "x" here: text has no "name"`). A parameter used whole (`{item}`, `$pick(item)`) takes any value. A layout's parameters are checked the same way where a screen names the layout, and a set of documents is checked across its documents
- a mode that is not on the header; a value on a mode without a parameter, or none on a mode with one; `else` not last; a `when` with no subject; `when @` in a component with no modes; a case that is not a label of its subject, such as a value under `when @` or `when ~op`, or a data path under `when path`
- `go` to something that is not a screen; route params missing or unknown, on `go` and on `to=`
- an argument to a parameter the component does not declare; arguments on an element; attributes or children on a component
- a layout without exactly one `Outlet`; an `Outlet` outside a layout; `layout=` naming something that is not a layout, or a parameter it does not declare
- a `use` naming a document that does not declare the name; a screen or layout used in a tree
- an override on a handle the tree does not declare; `@mode` on a handle that is not a component instance, or a mode that component does not declare
- io declared after the tree; a tree line after a component-level `when`; `empty` on an `out`; anything but outcomes in an io block
- duplicate handles, modes, or declarations; no screen at `/`
- retired words from earlier drafts (`state`, `entry`, `repeat`, `reads`, `writes`, `emits`, `on`, `if`, `data=`, `-->`), each with what replaced it
- a character the language has no use for, such as `[`, `&`, a `(` that does not follow a name, a `)` with no list open, or `%%` after a statement (a comment is a line of its own): `Unexpected "["` at its line and column, once per run of such characters, with the rest of the line read as if they were not there, inside a list as anywhere else; a comma anywhere but between the items of a list
- a list that is not items with one comma between each two (`Items are separated by one comma each`); a `(` that is never closed; something in a list that is not a value or `name=value`; none or several where one value belongs; a call on an attribute other than `to=` and `layout=`

**Recovery.** One mistake is one error. A line that fails is given up at the point of failure and the next line parses on its own; a check that would only follow from the dropped part (an emit the lost handler would have handled) is not made. Blocks recover by indentation: an `end` sits at the indent of the line that opened its block, so in an indented body a line that comes back to the opener's indent, or an `end` shallower than it, reports the opener as missing its `end` and leaves the line for the enclosing block; an `end` deeper than the opener is reported as extra and skipped. A standard leaf element (`Text`, `Button`, `Input`, …) has no body, so a line indented under one is the next line of the enclosing block. A `when` or a case that fails is given up with its block. Editors can rely on each error pointing at the line to change.

**Rendering.** One drawing, the storyboard, from `render()`:

- *Flow overview* first: screens as thumbnails, joined by every move to a screen: `go` actions on handlers and io outcomes, and links' `to=`, labeled by the event and the element or instance as the screen wrote it (`click Shows`, `open BandResult`) or by the io outcome (`~signIn.ready`), including those declared inside a component the screen embeds. A layout in use is a node too, drawn with the Outlet as an empty slot and captioned `layout`; its navigation is drawn once, from it. Self-loops are not drawn. The screen at `/` has a heavier border. Also available alone as `renderUiFlow()`.
- *Four tiers*, headed Flow, Layouts, Screens, Components. A layout's section comes first: its tree with the Outlet as an empty slot, and its actions listed once, there. A screen's frame draws the screen inside its layout, with the layout dimmed so the screen reads as the subject and a faint dashed outline around the content where the Outlet is, the same dash the layout's empty Outlet has, and lists only the screen's own actions; nothing from the layout is repeated across the screens it wraps. Every screen section precedes every component section; a component section is labeled with where it is first embedded: the component whose tree holds it, the mode, and `modal` (`in AppShell`, `in AlbumCard @listening, modal`).
- *One section per screen*: a mode chart when the component declares more than one mode, drawn by the state diagram renderer (§5.1) with the modes as its states and every action that enters a mode as a labeled transition from the mode it is written in; then its **views** as frames in a row. A view is a mode, or an io condition the tree names drawn in the mode it sits in; captioned `@shows`, `~band.loading`, `@bands ~favorites.empty`. A component with neither modes nor io conditions is one frame. In each frame, `when` cases are decided by the view (a data-path condition cannot be known from a diagram and is false, so `else` branches show), lists are unrolled three deep, a modal dims the frame, and data not in hand is left out. A row whose items do not fit wraps them onto further lines at their natural widths; nothing is squeezed. Only a placeholder wider than the whole frame is shortened, and it keeps its tail, the part that names the value. Literal text is what it says and is never shortened. Under each frame, a numbered callout for everything a person can do: a badge on the element, and a legend line `event → action` (`click → go Band(id=picked.id)`). Hidden, `disabled`, and `selected` elements get none. While a modal is up only the modal's elements count. A handler on a component instance is badged on the element inside that emits the event, through any forwarding, and its legend is the line as the parent wrote it: `TrackRow(track) $select(picked) => @playing(picked)` lists `select(picked) → @playing(picked)` on the row, and TrackRow's own frame explains `click → $select(track)`. Each frame speaks its own component's words. A view that shows an io condition is its mode's view with that condition applied, so it calls out only what the condition adds (a retry button, a modal's choices); the tabs and links the mode's own view already lists are not repeated under every variant.
- *One section per component*, drawn once, in the components tier, the same way at component width.
- `toPlaintext()` is the canonical form of the document and re-parses to the same AST; it is what an agent reads, along with the AST itself. `renderUiAscii()` prints the same expanded trees the frames draw (elements, bindings, flags, list items) as indented text, for checking what a frame will contain; it carries no handlers and is a debugging view, not a second source.

**Nesting.** How a component draws inside another:

1. An instance draws as its tree in its start mode, unless an override sets another (`#nav @search`), with its arguments bound. Its io is at rest: reads ready, writes idle.
2. Arguments substitute into placeholders and callouts: `Card(show=featured)` draws `{featured.title}` and `click → go Detail(id=featured.id)`. The component's own section uses its own names; inside a `list`, items keep the item name.
3. A `when <subject>` inside the instance matches against what the parent bound: `Nav(current)` with `current=Search` selects the Search link.
4. A parent's overrides reach the instance by its handle, never its insides.
5. A `modal` draws over the dimmed parent; a `list` draws three copies.
6. Recursion draws as a labeled box at the point of recursion.

**AST sketch.**

```ts
type UiAST = DiagramAST & {
  type: 'ui';
  uses: UiImport[]; apis: UiApi[]; io: UiIo[];
  entry?: string;                               // the screen at /
  components: Record<string, UiComponent>; order: string[];
};
type UiComponent = {
  name: string; route?: string; routeParams: string[]; isLayout?: boolean;
  layout?: UiCall; usesLayout?: string;         // layout=AppShell(current=Search)
  params: string[]; modes: { name: string; param?: string }[];
  io: UiIo[]; tree: UiNode[]; whens: UiNode[];
  emits: Record<string, boolean>; scope: string[];
};
type UiIo = { kind: 'in' | 'out'; name: string; args: UiArgs; outcomes: { mode: UiIoMode; action: UiAction }[] };
type UiNode = { kind: 'instance' | 'list' | 'modal' | 'when'; name?: string; ref?: UiRef; content?: UiContent; id?: string;
  args: UiArgs; attributes: Record<string, UiValue>; flags: string[]; handlers: UiHandler[];
  data?: UiData; item?: string; subject?: UiSubject; cases?: UiCase[]; children: UiNode[] };

// A value is stored as what it is. Nothing after the parser reads its text again.
type UiData = { kind: 'data'; path: string[] };                  // band.name → ['band', 'name']
type UiHandleRef = { kind: 'handle'; id: string; path: string[] }; // #qty.value → id 'qty', path ['value']
type UiCall = { kind: 'call'; name: string; args: UiArgs };       // Band(id=show.band.id); a name alone has no args
type UiValue =
  | { kind: 'text'; text: string }                               // quoted, or a word where a key takes text
  | { kind: 'number'; value: number; text: string }              // text is the number as written
  | { kind: 'ratio'; width: number; height: number }             // 16/9, 4:3, 1x1
  | { kind: 'name'; name: string }                               // a declared name as a value: current=Search
  | { kind: 'boolean'; value: boolean }                          // true, false
  | { kind: 'list'; items: string[] }                            // columns="Name, Venue"
  | UiData | UiHandleRef | UiCall;
type UiArgs = Record<string, UiValue>;
type UiContent = ({ kind: 'text'; text: string } | UiData | UiHandleRef)[]; // "Hi, {session.user.name}"
type UiSubject = { kind: 'mode' } | { kind: 'io'; name: string } | UiData;  // when @, when ~signIn, when current
type UiCondition = { kind: 'else' } | { kind: 'value'; value: UiValue }      // a case's label, as its subject reads it
  | { kind: 'io'; name: string; mode: UiIoMode } | { kind: 'mode'; mode: string };
type UiHandler = { event: string; param?: string; action: UiAction };
type UiAction = { kind: 'mode'; mode: string; value?: UiValue } | { kind: 'emit'; event: string; value?: UiValue }
  | { kind: 'io'; name: string } | { kind: 'go'; screen: string; args: UiArgs };
type UiCase = { condition: UiCondition; nodes: UiNode[]; overrides: UiOverride[] };
```

How the value after `key=` is read depends on its key. `to=` is a `call`. `src=` and `options=` are `data`, bare or dotted. `value=` is `data` when it is a dotted path or `#handle.value`, and what it says otherwise. `columns=` is a `list`, the names between its commas. Every other key holds `text`, a `number`, or a `ratio`. In an argument list a lowercase word or path is `data`, `true` and `false` are a `boolean`, and a capitalised word is a `name`. `renderValue`, `renderArgs`, `renderContent`, `renderAction`, `renderSubject`, and `renderCaseLabel` write each back as source, and `toPlaintext` is built on them.

#### 5.4.2 Standard library

`@hello10/diagrams/ui` ships the elements. It is imported like any module; nothing is ambient. Each element follows its HTML5 counterpart: the attributes it takes, the events it fires, and the flags it owns are those of the HTML element, reduced to what a storyboard frame needs. `click` is an event of every element and is not listed.

| Element | HTML5 | Attributes | Events | Flags |
|---|---|---|---|---|
| `Stack` | `div` | `direction=row\|column` | | |
| `Heading` | `h1`–`h6` | content, `level` | | |
| `Text` | `p` / `span` | content | | |
| `Link` | `a` | content, `to` | | `selected` |
| `Button` | `button` | content | | `disabled`, `primary`, `busy` |
| `Input` | `input` | `placeholder`, `value`, `label` | `change`, `submit`, `focus`, `blur` | `disabled`, `invalid` |
| `Select` | `select` | `options`, `value`, `placeholder`, `label` | `change` | `disabled` |
| `Checkbox` | `input[type=checkbox]` | content | `change` | `checked`, `disabled` |
| `Radio` | `input[type=radio]` | content | `change` | `checked`, `disabled` |
| `Image` | `img` | `src`, `alt`, `aspect` | | |
| `Audio` | `audio` | `src` | `play`, `pause`, `ended` | `controls` |
| `Video` | `video` | `src`, `aspect` | `play`, `pause`, `ended` | `controls` |
| `Table` | `table` | `columns`, `rows` | | |
| `Dialog` | `dialog` | content | `close` | `open` |
| `Outlet` | `slot` | | | |

`Outlet` is valid only inside a `layout`, exactly once: it is where the wrapped screen renders. `to=` on a `Link` is a screen call and draws as navigation. `src=` and `options=` take data paths; `value=` is a literal prefill or a dotted data path. `level=` and `rows=` are numbers, `aspect=` is a number or a ratio (`16/9`), and `columns=` is the column names between commas, quoted: `columns="Name, Venue, Date"`.

`busy` is a button with work in flight: it draws a spinner at its right edge, and the case that uses it usually gives a progressive label and `disabled` as well (`~signIn.loading => Button "Signing in…" busy disabled`). `selected` is the link to where you already are. A `disabled` element and a `selected` link are inert: they fire nothing, and a frame draws no callout on them. `hidden` is a flag every element and component accepts. `Stack` is layout: `direction` is the only layout word in the language; sizes, spacing, and alignment are the renderer's.

Other modules are a project's own elements and components, mapped onto this set through adapters (§7).

#### 5.4.3 Worked example

`examples/diagrams/ui.dgrm`: seven screens of a gig-finding app (sign in, band search, a band page with shows, albums, and an album player, a show page with a ticket purchase, a ticket, a library of followed bands and tickets, and a profile), two layouts, and the components they use. It is the fixture for the type and the document the language was derived from. Read it against §5.4.1; a few places to look:

- `api "@gigs/api" …` lists every operation the document uses; `in ~session` at document level is the signed-in user, read by `Nav` without being passed in.
- `AppShell(current)` is the layout the signed-in screens name, passing what the nav needs: `layout=AppShell(current=Search)`. `Nav(current)` marks the matching link with a `when current` block, a case for each screen's name; `Band` passes nothing, so there nothing is marked. `Login` uses `Bare`.
- `Login` is an `out` and a form: the write takes `#email.value` and `#password.value`, its `ready` outcome goes to Search, and the tree says what the screen looks like while it is loading and when it fails, with two `when` blocks.
- `Search` has two reads; `~results` takes the input and the select by handle and re-runs when either changes. Nothing in the tree triggers it.
- `Band` declares three modes on its header, one per tab, and three reads. The tab links enter modes; the tab content sits in the cases of a `when @`; the selected link is an override in a component-level `when`. Its frames are the three modes, then `~band.loading`, `~band.error`, and `~shows.empty`, each in the mode its condition sits in.
- `Show` switches on a data path, `when show.soldOut` with `true` and `else` cases; the frames show the `else` case, since a diagram cannot know the data.
- `FollowButton` and `TicketPicker` own their writes, so `Band` and `Show` have no mode for them. `FollowButton`'s whole tree is one `when` with three cases.
- `AlbumCard` owns the player modal: `@closed` and `@listening`, with the modal in the `listening` case of a `when @`. `AlbumPlayer` has a mode with a parameter, `@playing(current)`, entered from a track row with `=> @playing(picked)`, and draws the audio only in the `playing` case of its `when @`. Its header's `$close` is forwarded with `$close => $close`.
- `TicketRow` is a confirmation flow: `@holding` and `@confirming`, the modal in the `confirming` case of a `when @`, and the write's outcomes returning to `@holding`.

#### 5.4.4 Limits and boundaries

**Data is names only.** `api "@gigs/api" band, shows` declares operations by name, and `band.image` is a path the document uses. Nothing in the language says what `band` contains, what an operation takes beyond the arguments a document passes, or a field's type. The checks cover what they can: every path's head is supplied. An agent building from a document takes its paths as the contract and fills in the shapes. A later step could bind `api` to a schema (OpenAPI, GraphQL, or a typed module) and check paths against it; the `api` declaration is the hook for that.

**Language limits a spec author meets first.** Tabs are links with handlers and no `to=`. There is no `else if`; cases are flat. `when path` matches no value in a frame unless the path is bound to one, since a diagram cannot know the data, so its `else` case draws. The loading state of several reads is written against one of them.

**Rendering limits.** Text widths are estimated per character class, not measured. The storyboard is a scroll, not a page: the example app's seven screens render about 10,000px tall, since each io condition a screen names is its own frame; if grouping is ever needed, the split is already there in the tiers (flow, N screens, M components). The flow is clean for a chain or a tree of twenty screens; a hub whose sections all link back to it stacks those back edges into one channel, which reads but is dense.

### 5.5 Class diagram

**Type key:** `classDiagram`
**Detection:** the first line is `classDiagram` or `classDiagram-v2`, in that case and alone on its line.

The grammar is Mermaid 12.4.0's. `ClassParser` reads the source text statement by statement, and anything that is not class diagram syntax is an error with a line and column. The fixture `examples/diagrams/class.dgrm` exercises each construct and is part of the round-trip corpus.

#### Grammar

```
classDiagram
  direction TB
  accTitle: Order processing domain model

  namespace Ordering {
    class Order {
      <<aggregate root>>
      +UUID id
      -List~LineItem~ items
      +submit() Result~Confirmation~
      +count()$ int
      +validate()* bool
    }
    class LineItem
  }

  class Customer["A customer"]
  class Repository~T~ {
    <<interface>>
    +find(UUID id) Optional~T~
  }
  class OrderRepository:::storage
  LineItem : +int quantity

  Order "1" *-- "1..*" LineItem : contains
  Customer "1" o-- "*" Order : places
  Repository~Order~ <|.. OrderRepository
  Order ..> Customer : notifies
  Serializable ()-- Order

  note for Order "Only the Order changes its LineItems."
  note "Entities are persistence-agnostic."

  classDef storage fill:#eef,stroke:#336
  style Customer fill:#ffe
  link Customer "https://example.com/customers" "Open the customer docs"
```

Constructs:

- **Classes**: `class Name`, with an optional generic (`class Repository~T~`), label (`class Customer["A customer"]`), style class (`class Name:::style`) or annotation (`class Name <<interface>>`), and body. A name holds letters, digits, `_`, and single dashes and dots; `` `Any name` `` in backticks holds anything. A class a relationship names is declared by it.
- **Members**: one to a line in a `{ … }` body, or `Name : member`. A leading `+`, `-`, `#`, or `~` is the visibility. A member with a parameter list is a method, `name(parameters) returnType`; any other is an attribute. `*` after it marks it abstract and `$` static.
- **Annotations**: `<<interface>>` in the body, beside the name, after a colon (`Name : <<interface>>`), or as `<<interface>> Name` on a line of its own.
- **Generics**: `~T~` after a name, nested freely (`List~List~int~~`), in class names and in members.
- **Relationships**: `A <arrow> B`, with an optional cardinality in quotes beside either class and an optional `: label`. An arrow is a line, `--` solid or `..` dashed, with an optional marker at either end: `<|` / `|>` inheritance, `*` composition, `o` aggregation, `<` / `>` association, `()` lollipop. So `<|--`, `--|>`, `*--`, `o--`, `-->`, `--`, `..>`, `..|>`, `..`, `<-->`, and the rest.
- **Lollipop interfaces**: `Name ()-- Class` or `Class --() Name`: `Class` provides the interface `Name`, which is not a class.
- **Namespaces**: `namespace Name { … }`, holding classes, notes, and further namespaces. `namespace A.B { … }` is `B` inside `A`; `namespace Auth["Authentication"] { … }` gives it a label.
- **Notes**: `note "text"` and `note for Class "text"`.
- **Direction**: `direction TB|BT|LR|RL` (`TD` is read as `TB`).
- **Styling**: `classDef name[,name] property:value,…`, applied with `:::name` or `cssClass "Class[,Class]" name`; `style Class property:value,…`. The class named `default` applies to every class.
- **Links**: `link Class "url" "tooltip" _blank`, `click Class href "url" "tooltip"`, `callback Class "function" "tooltip"`, `click Class call function(args)`.
- **Accessibility**: `accTitle: Text`, `accDescr: Text`, `accDescr { … }`. The title comes from front matter (§4.7), and `toPlaintext()` writes it back there.
- **Text**: a quoted string may span lines; `<br>` in any spelling and `\n` break a line in a label or a note. A `%%` comment may be a whole line or end one. A statement may close with a `;`. Keywords are lower case; a keyword followed by an arrow or a `:` is a class of that name.

#### AST

```ts
type ClassDiagramAST = DiagramAST & {
  type: 'classDiagram';
  direction: 'TB' | 'BT' | 'LR' | 'RL';
  classes: ClassNode[];
  relationships: ClassRelationship[];
  interfaces: ClassInterface[];        // what lollipop relationships end on
  notes: ClassNote[];
  namespaces: ClassNamespace[];
  classDefs: Record<string, string[]>; // class name to its declarations
};

type ClassNode = {
  id: string;
  label?: string;                      // `class Animal["text"]`
  typeParam?: string;                  // `T` for `class Repository~T~`; the id stays the bare name
  annotations: string[];               // in the order given
  members: ClassMember[];              // in the order written
  classes?: string[];                  // style classes, from `:::` and `cssClass`
  styles?: string[];                   // from `style`
  click?: Click;                       // see §5.1
};

type ClassMember =
  | { kind: 'attribute'; visibility: ClassVisibility; text: string; classifier?: ClassClassifier }
  | { kind: 'method'; visibility: ClassVisibility; name: string; parameters: string;
      returnType?: string; classifier?: ClassClassifier };

type ClassVisibility = 'public' | 'private' | 'protected' | 'package' | 'none';
type ClassClassifier = 'abstract' | 'static';

type ClassRelationship = {
  from: string;                        // the class named first, or an interface's id
  to: string;
  fromMarker: ClassMarker;
  toMarker: ClassMarker;
  line: 'solid' | 'dashed';
  label?: string;
  fromCardinality?: string;
  toCardinality?: string;
};

type ClassMarker = 'none' | 'arrow' | 'triangle' | 'diamond-filled' | 'diamond-hollow' | 'lollipop';

type ClassInterface = { id: string; label: string; class: string; };  // `interface0`, …; `class` provides it
type ClassNote = { text: string; target?: string; namespace?: string; };
type ClassNamespace = { id: string; label: string; parent?: string; classes: string[]; };
```

A relationship is stored as written: `from` is the class named first, whichever way the arrow points, and each end has the marker written beside it. A nested namespace's `id` is its qualified name (`Company.Engineering`). Generics stay as written (`List~int~`) in the AST and are drawn in angle brackets.

#### Mermaid coverage

| Feature | Status |
|---------|--------|
| Classes with labels, generics, and backtick names | Drawn |
| Attributes and methods, in a body or after a colon | Drawn: attributes in one compartment, methods in the next |
| Visibility markers; abstract (`*`) and static (`$`) members | Drawn: abstract in italics, static underlined |
| Annotations | The first is drawn in « » above the name; the rest are kept in the AST |
| Every relationship: a marker or none at each end of a solid or dashed line | Drawn |
| Cardinalities and labels, labels on several lines | Drawn |
| Lollipop interfaces | Drawn: a circle at the end of its line, with the interface's name |
| Namespaces, nested, dotted, and labelled | Drawn as frames |
| Notes, general and for a class | Drawn; a note for a class sits beside it on a dashed leader |
| `direction` | Drawn |
| `classDef`, `:::`, `cssClass`, `style`, the `default` class | Drawn |
| `link` and `click … href`, with a tooltip and a target | Drawn: the class is wrapped in a link |
| `callback` and `click … call` | Carried on the class as `data-callback` and `data-callback-args`; a static SVG runs nothing |
| accTitle / accDescr | Supported |
| Title | From front matter; Mermaid has no title statement here |

What Mermaid reads and then ignores is a warning here: a class name on a line of its own, and a `style`, `cssClass`, `link`, `callback`, or `click` for a class that is never declared.

The first class named in a relationship is laid out before the second along the diagram's direction, whichever way the arrow points, as in Mermaid. Relationships are routed around the boxes they would cut through, and `src/diagnostics.test.ts` checks the result (§6).

### 5.6 User journey

**Type key:** `journey`
**Detection:** the first word of the first line is `journey`, in that case. A statement may follow on the same line.

The grammar is Mermaid 12.4.0's. `JourneyParser` reads the source text statement by statement the way Mermaid's lexer does, and anything that is not journey syntax is an error with a line and column.

#### Grammar

```
journey
  title Seeing a band with the Gigs app
  accTitle: A night out, from finding the gig to getting home
  accDescr {
    A user journey in four sections. Each task has a score from 1 to 5
    and the people who take part in it.
  }

  %% A task before the first section stands in a frame with no name.
  Hear a song on the radio: 4: Fan

  section Find a gig
    Search for the band: 5: Fan
    Compare dates & venues: 3: Fan, Friend   # the list has no map yet
    Pick a night<br/>that suits everyone: 2: Fan, Friend, Babysitter

  section Buy tickets
    Choose seats: 4: Fan
    Pay #40;card declined once#41;: 1: Fan, Bank
    Get the tickets by email: 4.5: Fan, Friend

  section At the venue
    Scan the ticket: 5: Fan, Door staff
    Encore: 5
```

Constructs:

- **Tasks**: `Name: score` or `Name: score: Actor, Actor`. The score is a number from 1 (worst) to 5 (best), whole or with decimals. `Name: score:` names nobody, the same as `Name: score`. A third `:` is an error.
- **Sections**: `section Name`. The tasks under it, up to the next `section`, are in it. A section may have no tasks. Tasks before the first `section` are in a section with no name.
- **Actors** are declared by the tasks that name them. A name runs to the next `,`; an empty name is an error.
- **Title and accessibility**: `title Text`, `accTitle: Text`, `accDescr: Text`, `accDescr { … }`. A later `title` replaces an earlier one, and a `title` statement replaces a front matter title (§4.7).
- **Text**: `<br>` in any spelling breaks a line in a task's or a section's name; in a title or an actor's name it reads as a space. Entity codes (`#9829;`, `#quot;`) are their characters. A `#` that starts no entity code starts a comment that runs to the end of the line, and a `:` divides a task, so in text they are written `#35;` and `#58;`; a `,` in an actor's name is written `#44;`. A backslash-n is the two characters it is.
- **Comments**: a `%%` line, and `#` to the end of a line after any statement. `%%` after a statement's text is part of the text, as in Mermaid.
- **Keywords** (`title`, `section`, `accTitle`, `accDescr`) are read in any case. A line that starts with `title ` or `section ` is that statement whatever follows, so a task's name cannot start with either word and a space; nor can it start with the word `journey`, which Mermaid's lexer reads as the header wherever a statement starts.
- **One statement to a line.** A `;` is an error wherever it stands outside an entity code and `accTitle` / `accDescr` text: Mermaid's journey grammar has no statement separator.

#### AST

```ts
type JourneyDiagramAST = DiagramAST & {
  type: 'journey';
  sections: JourneySection[];   // in source order
};

type JourneySection = {
  name?: string;                // absent for the tasks written before the first `section`
  tasks: JourneyTask[];
};

type JourneyTask = {
  name: string;
  score: number;                // 1 to 5
  actors: string[];             // as written, in order; empty when the task names nobody
};
```

`name` is stored as displayed: entity codes decoded, line breaks as `\n`. `title` and each entry of `actors` are one line. The section with no name, when there is one, is first. The set of actors is not stored: it is every name the tasks use.

`toPlaintext()` writes `title` as a statement, sections indented under the header and tasks under their section, and every character that would end a text early as its entity code. A task name that would read as another statement (`title …`, `section …`, `journey`, `accDescr {`, `%%`) has its first character written as an entity code.

#### Rendering

- **Sections** stand side by side in source order, each a framed box with its name in the header: the frame of a state diagram's composite and a flowchart's subgraph. The section with no name has a frame with no header. A section with no tasks is drawn one task wide.
- **Tasks** are boxes of one size in a row across the top of their section, in source order. A name wraps to the box; a word wider than the box widens every box.
- **Scores** share one scale under the tasks, 5 at the top and 1 at the bottom, with a line across every section at each whole score and the scores written at the left. Each task has a face on the scale under its box, joined to the box by a dashed line. The score shows three ways: the height of the face, the bend of its mouth (up above 3, flat at 3, down below 3, further the further from 3), and the number under it. One line runs through every face in order, across the sections.
- **Actors** have a colour each from the series colours (`seriesColor`, `src/style.ts`), given in the order of their names sorted, as Mermaid gives them. A task holds a dot for each of its actors, in the order written, on further rows when one row is not enough. A dot carries the actor's initial, in a colour that reads on the dot's, and the actor's name as its tooltip.
- **Legend**: a dot and a name for every actor, above the sections, in rows that wrap to the diagram's width. Names are drawn in the text colour.
- **Title**: centred above the legend.

#### Mermaid coverage

| Feature | Status |
|---------|--------|
| `title` | Drawn |
| `section`, with a name on several lines | Drawn |
| Tasks, with a name on several lines | Drawn |
| Score | Drawn: position, face, and number |
| Actors on a task, and the actor legend | Drawn |
| Tasks before the first section | Drawn, in a frame with no header |
| accTitle / accDescr | Supported |
| Front matter `title` | Supported (§4.7) |
| `#` comments, `%%` comments | Read |
| `journey` settings in front matter `config` or an `init` directive (sizes, `actorColours`, `sectionFills`, `sectionColours`, `maxLabelWidth`) | Ignored |

#### Known issues

- A score outside 1 to 5 is an error. Mermaid takes any number and draws the face off the scale.
- A score is digits, with an optional decimal part. Mermaid passes the text to JavaScript's `Number`, which also takes `1e0`, `0x5`, and `+5`.
- A third `:` on a task line is an error. Mermaid reads the task and drops what follows the third colon.
- An empty actor name (`Task: 5: Me,` or `Task: 5: , Me`) is an error. Mermaid makes it an actor with no name.
- `title` on a line with no text after it is an error. Mermaid's lexer takes the next line as the title.
- A section with no tasks is drawn. Mermaid draws a section only where a task is in it, and draws two neighbouring sections of one name as one.
- `<br>` in a title or an actor's name reads as a space. Mermaid draws the four characters.
- An actor named twice on one task has two dots there, as in Mermaid.
- The line through the faces is this library's own; Mermaid draws none.
- Sections are told apart by their frames and headers. Mermaid fills each section and its tasks with a colour from `sectionFills`.

### 5.7 XY chart

**Type key:** `xychart`
**Detection:** the first line starts with `xychart` or `xychart-beta`, in that case, as Mermaid's own detector reads them. An orientation and statements may follow on the same line.

The grammar is Mermaid 12.4.0's. `XyChartParser` reads the source statement by statement the way Mermaid's lexer does, and anything that is not XY chart syntax is an error with a line and column.

#### Grammar

```
xychart vertical
  title "Monthly revenue against plan"
  accTitle: Monthly revenue against plan
  accDescr {
    Two bars a month, subscriptions and services, in thousands of
    dollars, with the plan for subscriptions as a line over them.
  }

  %% A category is a bare word or a quoted string.
  x-axis "Month (2026)" [Jan, Feb, Mar, Apr, May, Jun, Jul, Aug, Sep, Oct, Nov, "Dec (est.)"]
  y-axis "Revenue ($K)" 0 --> 100

  bar "Subscriptions" [42, 45, 51, 58, 60, 66, 71, 70, 78, 84, 90, 97]
  bar "Services" [18, 16, 20, 15.5, 22, 19, 17, 21, 16, 18, 20, 19]
  line "Plan" [40 "Plan set", 44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84 "Year end"] %% a label follows its value
```

Constructs:

- **Header**: `xychart` or `xychart-beta`, then `vertical` or `horizontal` on the same line. Without one the chart is vertical. The header appears once.
- **Title**: `title Text`.
- **x-axis**: `x-axis [Title] [a, "b c", d]` gives categories; `x-axis [Title] min --> max` gives a numeric range; `x-axis Title` gives only the title. Categories stay on the line of their axis. A statement with categories or a range replaces the axis; one with a title alone keeps the categories or range the axis had.
- **y-axis**: `y-axis [Title] [min --> max]`. It is numeric and takes no categories.
- **Series**: `line [Title] [values]` and `bar [Title] [values]`, any number of each, in any order. The values are numbers between `[` and `]` with commas between, on one line, at least one. A quoted string after a value is that point's label: `[25 "Launch", 45, 90 "Target"]`. The title names the series in the legend.
- **Text**: a title, a category, or a series title is a quoted string (`"Revenue (in $)"`), a markdown string (`` "`Revenue`" ``), or a bare word. A quoted string may span lines, and entity codes (`#quot;`, `#35;`) in it are their characters. A bare word holds ASCII letters, digits, and `+ = * . # - _ &`, and is not a keyword. Bare words with spaces between them are joined into one word, as Mermaid joins them, with a warning. A point's label is a quoted string only.
- **Numbers**: an optional sign, digits, and an optional fraction, or a fraction alone: `23`, `+1.3`, `-.34`. There is no exponent form.
- **Digits on an axis line**: from `x-axis` or `y-axis` to the end of its line, Mermaid's lexer reads digits as a number, so a bare title ends at the first digit: `x-axis Q1` is the title `Q` and the start of a range. A title with digits goes in quotes. Inside `[ ]` digits are text, so `[2024, 2025]` are categories.
- **Statements**: a statement ends at the end of its line, at a `;`, or where the keyword of the next begins. Keywords are read in any case; the header is read in lower case.
- **Comments**: `%%` to the end of the line, on a line of its own or after a statement.
- **Accessibility**: `accTitle: Text`, `accDescr: Text`, `accDescr { … }`.

#### AST

```ts
type XyChartAST = DiagramAST & {
  type: 'xychart';
  orientation: 'vertical' | 'horizontal';
  xAxis: { title?: string; categories?: string[]; range?: XyRange };
  yAxis: { title?: string; range?: XyRange };
  series: XySeries[];
};

type XyRange = { min: number; max: number };   // `min --> max`, as written

type XySeries = {
  kind: 'bar' | 'line';
  title?: string;
  points: XyPoint[];
};

type XyPoint = { value: number; label?: string };
```

`title` is the chart's `title` statement; without one, a front matter title (§4.7). An x-axis has `categories`, a `range`, or neither, never both. Numbers are stored as numbers. Text is stored as displayed, on one line: entity codes decoded, and a markdown string without its markers. `toPlaintext` writes every text in quotes.

#### Rendering

- **One value scale.** Every series is drawn against the same y-axis. Its ticks are round values (1, 2, or 5 times a power of ten apart) that cover every value drawn and the range the y-axis was given. With a bar in the chart the scale also covers zero, since bars grow from zero; a chart of lines alone keeps to its data and range. A grid line runs across the plot at each tick, light, and the line the bars stand on is one step darker. Tick labels are written in full under 10,000 (`2,000`) and in thousands, millions, billions, or trillions on an axis that reaches it (`10K`, `1.5M`), all ticks of an axis the same way.
- **x-axis.** Categories take equal slots, in order. A numeric range has round ticks inside it, and each series is spread evenly from `min` to `max`, as Mermaid spreads it. With no x-axis statement the points of the first series are numbered from 1, in whole numbers. Labels under the plot are level when they fit side by side, with a long one broken at its spaces; otherwise they are slanted, and thinned out when even slanted ones would touch.
- **Orientation.** A vertical chart has the x-axis along the bottom and values up the left. A horizontal chart has the x-axis down the left, first place at the top, and values along the bottom; bars grow to the right.
- **Bars.** No thicker than 24px, with the rest of the slot left empty. The bars of several series at one place stand side by side with a 2px gap. The end that shows the value is rounded and the foot is square. A negative value grows the other way from zero.
- **Lines.** 2px, with a dot on each point; a line whose points are closer than 12px has no dots.
- **Colours.** Series take `seriesColor(index)` in the order they are written, bars and lines counted together. Text is in the text colours, never a series colour.
- **Legend.** Above the plot, for two or more series, and for a single series that has a title. Each entry is a swatch (a square for a bar, a line with a dot for a line) and the series' title; a series with no title is `Bar 1`, `Line 2`, numbered within its kind. Entries that do not fit on one row go on the next.
- **Point labels.** Every label written on a point of a line is drawn. The labels are placed one after another, in the order they are written, once every bar and line is in its place. Each takes the nearest place to its point that is clear of everything drawn: the bars, every stretch of every line (its own included), the dots of the other points, the labels and leaders already placed, the line the bars stand on, and the axis labels on the left of the plot and under it. A label keeps 2px from each of these, and stays further from another point's dot than a label right beside its own point is from that. A label may lie over a grid line, and may reach past the top or the right edge of the plot, where the canvas grows to hold it.
- **Places for a label.** The places are in six rings around the point: the first with the label right beside the dot, 4px from it, and each next one 16px further out. Within a ring the first place is over the point in a vertical chart and to its right in a horizontal one; then the opposite side, which goes first where the line climbs away from the point to both its neighbours; then the two sides along the x-axis; then over and under again with the label starting or ending at the point rather than centred on it. The same source always gives the same places.
- **Leaders.** A label past the first ring is joined to its point by a leader: a thin grey line straight up, down, or sideways from the dot to the label, with a white edge so that it shows on a bar. A leader keeps off the lines, the other dots, and the labels and leaders already placed; it may cross a bar and the line the bars stand on.
- **A label with no clear place.** Where none of a label's places is clear, it is drawn in the one that is on the fewest things, the nearest of those, and never on another label or an axis label while any other place is left. That label alone has a white edge, which keeps it readable over what it is on.
- **Diagnostics.** `diagnostics()` gives the bars, the dots, the stretches of the lines and of the leaders, and the boxes of the point labels, so the overlap check (§6) covers the example. A line or a leader may cross a bar.
- **Tooltips.** Each bar and each dot carries a `<title>` with its place and value, and its series name when there are several.
- **Size.** The value axis is 240px in a vertical chart and 420px in a horizontal one. The x-axis is as long as its slots need, between 300 and 720px vertical and between 120 and 640px horizontal. The canvas grows to hold everything drawn around the plot.

#### Mermaid coverage

| Feature | Status |
|---------|--------|
| `xychart`, `xychart-beta`, `vertical`, `horizontal` | Drawn |
| `title` | Drawn |
| x-axis with categories, with a numeric range, or absent | Drawn |
| y-axis title and range | Drawn; the range is the least the axis covers, and the axis widens to the data, and to zero when there are bars |
| `bar` | Drawn; several bar series stand side by side, where Mermaid draws them over one another |
| `line` | Drawn, with a dot on each point |
| Series titles | Drawn in the legend; series with no title are in the legend too, by kind and number |
| Point labels on a line | Drawn, in the text colour |
| Point labels on a bar | Read, with a warning; not drawn, as in Mermaid |
| More values than categories | The values past the last category are not drawn, as in Mermaid, with a warning |
| Bare words joined into one | Read as Mermaid reads them, with a warning |
| Markdown strings | Read; drawn as plain text |
| accTitle / accDescr | Supported |
| Statement order | A series reads the same before or after the axis statements; Mermaid places a series by the x-axis written above it |
| A chart with no `line` or `bar` | Error; Mermaid reads it and fails when it draws |
| A second header | Error; Mermaid's grammar reads any number of headers before the first statement |
| Front matter `config.xyChart`: `width`, `height`, `showDataLabel`, `showDataLabelOutsideBar`, `showTitle`, `showLegend`, `chartOrientation`, font sizes, paddings, and the `xAxis` / `yAxis` settings | Ignored (§4.7) |
| Front matter `config.themeVariables.xyChart`: `plotColorPalette`, `titleColor`, and the other colours | Ignored. The shared theme variables are read (§4.7) |

#### Known issues

- Values are not written on bars: Mermaid writes them only under `showDataLabel`, which is configuration. Each bar and dot has its value in a tooltip.
- A reversed range (`10 --> 0`) is drawn low to high on the y-axis. On the x-axis a series still runs from `min` at the start to `max` at the end.
- A point label is not moved once it is placed, so it can hold the place a later label needed. A point that is hemmed in (three labelled points within a few pixels of one another, or a point in the corner of the plot with another line just over it) can have no clear place within the six rings, and its label is then drawn on something, with a white edge.
- Leaders are not slanted, so a label goes straight over, under, or beside its point, at whatever distance is clear.
- Text widths are estimated, so a legend entry or a label can sit a little further from its neighbour than it needs to.

### 5.8 Sankey diagram

**Type key:** `sankey`
**Detection:** the first line is `sankey` or `sankey-beta`, in that case, as Mermaid's own detector reads it.

The grammar is Mermaid 12.4.0's: the header, then CSV rows. `SankeyParser` reads the rows field by field the way Mermaid's lexer does, and anything that is not a `source,target,value` row is an error with a line and column. The fixture `examples/diagrams/sankey.dgrm` exercises each construct and round-trips.

#### Grammar

```
---
title: Where a month's pay goes
---
sankey

%% Each row is source,target,value
Salary,Income,4200
Freelance work,Income,650.5

Income,Taxes,1050
Income,Housing,1400
Income,Living,1200.5
Income,Savings,1200

%% A name that holds a comma goes in double quotes
Housing,"Rent, utilities",1250
Housing,Insurance,150

Living,Groceries,520
Living,Transport,230.5
%% and a quote inside the quotes is written twice
Living,"""Fun"" money",450

Savings,Pension,700
Savings,Emergency fund,500
```

Constructs:

- **Header**: `sankey` or `sankey-beta`, alone on its line. The rows start on the next line.
- **Rows**: `source,target,value`, one link per line, with exactly three fields. A row adds `value` to the flow from the node named `source` to the node named `target`. A node is whatever a row names; nothing else declares one. The same pair in two rows is two links.
- **Bare fields**: text up to the next comma or the end of the line, trimmed. It holds printable ASCII (space to `~`) but for `"` and `,`. A name keeps the spaces inside it. A bare field may be empty, which names a node with no name.
- **Quoted fields**: `"…"`, the whole field, with the opening quote straight after the comma or at the start of the line and the closing quote straight before the next comma. Inside the quotes a comma is text, `""` is one quote, and a line break is kept, so a quoted field may run over several lines; blank lines inside it are dropped. What is inside is trimmed. Any of the three fields may be quoted. `""` is an error: an empty field is left empty.
- **Values**: a number as JavaScript's `parseFloat` reads it: `7`, `0.597`, `.5`, `1e3`. It is zero or more, and finite. Text after the number (`12 units`) is ignored, with a warning.
- **Blank lines**: allowed anywhere among the rows. A line of nothing but spaces is a blank line, and so is a `%%` comment.
- **Line ends**: spaces after the last field's closing quote, and after the header, are not part of the row.
- **Title**: from front matter only. The Sankey grammar has no `title`, `accTitle`, or `accDescr` statement; a line that starts with one is read as a row.
- **Text**: a name is drawn as written. Entity codes, `<br>`, and markdown are not read in a Sankey.

Errors, each at the line and column where the row goes wrong:

| Source | Error |
|--------|-------|
| `a,b` or `a` | The row stops after the target, or after the source |
| `a,b,1,2` | A row is three fields and no more |
| `a, "b",1`, `a,"b" ,1`, `a,b"c",1` | A quoted field is quoted whole |
| `a,"b,1` | The quote is never closed |
| `Café,b,1`, a tab | Mermaid reads printable ASCII only |
| `a,b,lots`, `a,b,` | The value is not a number |
| `a,b,-3`, `a,b,Infinity` | The value is negative or infinite |
| `a,a,1` | A flow goes from one node to another |
| `a,b,1` … `b,a,1` | The row that closes a loop, naming the two nodes |
| No rows | A Sankey diagram has at least one row |

A row that fails is left out and the scan goes on with the next line, so the partial AST holds every good row.

#### AST

```ts
type SankeyAST = DiagramAST & {
  type: 'sankey';
  links: SankeyLink[];
};

type SankeyLink = { source: string; target: string; value: number };
```

`links` is in the order written. The nodes are the names the links hold, in the order they first appear; the AST has no list of them. `source` and `target` are stored as read: trimmed, with `""` as `"`. `title` comes from front matter; `accTitle` and `accDescr` are never set.

`toPlaintext` writes `sankey`, a blank line, and one row per link. A name goes in quotes when it holds a comma, a quote, or a line break, or starts with `%%`. A title is written as front matter.

#### Layout

`layoutSankey(links)` (`sankeyLayout.ts`) places the nodes and bands down the page; the renderer places the columns across it.

- **Columns.** A node's column is the longest run of links that reaches it. A node nothing flows out of goes in the last column, whatever its depth, so the ends of the flow line up (Mermaid's default `justify` alignment).
- **Passing bands.** A band whose target is more than one column on takes a place in every column it crosses, as tall as the band is thick. A column is a stack of slots, its nodes and the bands that pass it together, and what orders and spaces a column does so for both. No band is where a node is. Each band carries its top in every column from its source's to its target's (`tops`).
- **One scale.** Every value becomes a height at one scale for the whole diagram. A node is as tall as the larger of what flows into it and what flows out. A band is as thick as its link's value, in every column it is in. The column that needs the most room for its values and gaps fills the height: 240, or 42 for each node of the fullest column and 10 for each band that passes it, when that is more.
- **Gaps.** Two nodes in a column are at least 18 apart, which is room for a line of label text. Two passing bands are at least 4 apart, and a node and a passing band 11.
- **Order.** Nodes start in a column in the order they first appear, and a passing band starts on the straight line between its two ends. Three steps follow.
  1. *Ordering*, 8 rounds. A round takes each column from the right, against the column after it, and then each column from the left, against the column before it. Each slot goes to where its bands on that side would run level, each band counting for its value, and the column is sorted by where that leaves its slots.
  2. *Untangling*, up to 4 passes over every column, until nothing moves. Each slot is tried in every other place of its column and left where its bands cross the others least. A crossing costs 1 and the thickness of the thinner band.
  3. *Settling*, 16 rounds over the columns as in step 1, the order kept. Each slot goes to where the bands on both its sides would run level. Between two columns it passes, a band counts four times its value, so it runs level through the columns it crosses and turns at its ends.

  Whenever slots move, those that would overlap are parted: each is moved as little as keeps the column in its order, every slot its gap clear of the next, and all of them inside the height, a taller slot giving way less. The same links always give the same layout.
- **Bands at a node.** The bands that leave a node are stacked from its top in the order they are in at the next column, top down; the bands that arrive, in the order they are in at the column before. A band's ends lie within its nodes, and no two share room there.
- **Across.** A column is a bar 12 wide. Two columns stand at least 110 apart and as far apart as the labels between them need: every label ends short of the next column, and where a label from either side sits at one height the two fit end to end.

#### Drawing

- **Nodes**: a bar in a series colour (`seriesColor` in `src/style.ts`), by the order the nodes first appear. A node with nothing through it is drawn 1 tall.
- **Bands**: one filled shape from the right edge of its source to the left edge of its target, in its source's colour at 38% opacity, so crossings stay legible. It curves from each column to the next and runs level across each column it passes, clear of the bars there. Its two edges are the same line one band width apart, so it is as thick as its value all the way along. A band thinner than 1 is drawn as a line 1 wide. Thick bands are drawn first, so a thin one is never buried.
- **Labels**: each node's name, and after it the node's total to two decimals, on one line level with the middle of its bar. The name is in text ink and the total is smaller and subdued; neither is in a series colour. A white edge keeps both readable over the bands. A label reads to the right of its bar; in the last column it reads to the left, so nothing is drawn past the last bars.
- **Title**: drawn above the diagram. Under a title wider than the columns, the columns are centred.
- **Diagnostics**: `diagnostics()` gives the bars, the label boxes, and each band where it crosses a column: a segment down the middle of the column, from the band's top to its bottom. So the overlap check (§6) covers a Sankey's labels and finds a band that runs through a bar. Between columns the bands are left out of it: they cross each other by design.

#### Mermaid coverage

| Feature | Status |
|---------|--------|
| `sankey` and `sankey-beta` headers | Read |
| Rows of `source,target,value` | Drawn |
| Quoted fields, commas inside quotes, `""` for a quote | Read |
| Quoted fields over several lines | Read; the name is drawn on one line |
| Blank lines and `%%` comments among the rows | Read |
| Node totals beside the names (`showValues`) | Always drawn |
| Front matter `title` | Drawn; Mermaid reads it and does not draw it |
| `config.sankey`: `width`, `height`, `linkColor`, `nodeAlignment`, `showValues`, `prefix`, `suffix`, `labelStyle`, `nodeWidth`, `nodePadding`, `nodeColors` | Ignored, as every `config` is (§4.7) |

Of the eight examples in Mermaid's Sankey documentation, eight parse, draw, highlight, and round-trip. Four of them open with a `config` block, which changes nothing.

#### Where this differs from Mermaid

- A link that returns to a node already upstream of it, and a link from a node to itself, are errors at the row that closes the loop. Mermaid reads them and then stops in its layout with "circular link".
- A value that is not a number, is negative, or is infinite is an error. Mermaid reads it and hands its layout a number it cannot place.
- A line of nothing but spaces is a blank line, and spaces may follow the header and the closing quote of a row's last field. Mermaid 12.4.0 strips such space only at the two ends of the whole source and rejects it elsewhere. Here a comment and a Windows line ending each read as space (§4.2), so the two cannot be told apart from it.
- Bands take their source's colour. Mermaid's default blends from the source's colour to the target's.
- The size of the drawing follows its content. Mermaid draws every Sankey 600 by 400 unless `config` says otherwise.

#### Known issues

- Bands cross each other where the flow cannot be drawn without it, and sometimes where it can. Untangling moves one slot at a time, so several long bands that would have to change sides of a node together stay where they are.
- A band that passes a column makes the diagram taller when that column is the fullest: 10 for each.
- Labels are sized by an estimate of their text's width, which runs wide, so columns stand a little further apart than the text strictly needs.
- Untangling compares the bands of a column pair by pair, so its time grows with the square of what a column holds. 300 links take under a tenth of a second. 1,000 links take about a fifth of a second, and close to a second when most of them cross several columns.
- More than eight nodes share the eight series colours, in turn, so two neighbours in a column can have the same colour.
- A name with a line break in it is drawn on one line, as Mermaid draws it.

### 5.9 Git graph

**Type key:** `gitGraph`
**Detection:** the first line starts with `gitGraph`, in that case, alone or followed by a space or a `:`. Statements may follow the header on the same line.

The grammar is Mermaid 12.4.0's. `GitGraphParser` reads the source text statement by statement, taking tokens where Mermaid's lexer takes them, and anything that is not git graph syntax is an error with a line and column. The statements are a program of git commands: `buildGitGraph` (`gitGraphBuilder.ts`) runs them into the commit graph, in one place that the parser's checks and the renderer both use.

#### Grammar

```
gitGraph LR:
  title Release flow
  accTitle: Release flow
  accDescr {
    Sign-in is built on a feature branch, merged into develop and released.
    A hotfix on the release goes to main and is picked back into develop.
  }

  %% main starts the graph
  commit id: "init" msg: "Initial commit"
  commit id: "ci" tag: "v0.1.0"

  branch develop
  commit id: "api"
  commit "Wire up the store"  %% a message needs no msg:

  branch "feature/sign-in" order: 3
  commit id: "form"
  commit id: "typo" type: REVERSE
  commit id: "session" type: HIGHLIGHT

  checkout develop
  merge "feature/sign-in" id: "sign-in" tag: "reviewed"

  branch release order: 1
  commit id: "notes"
  switch main
  merge release tag: "v1.0.0" tag: "latest"

  branch hotfix order: 2
  commit id: "fix" msg: "Renew expired sessions"
  checkout main
  merge hotfix id: "patch" tag: "v1.0.1" type: HIGHLIGHT

  checkout develop
  cherry-pick id: "fix"
  checkout release
  cherry-pick id: "patch" parent: "fix" tag: "backport"
```

Constructs:

- **Header**: `gitGraph`, `gitGraph:`, or `gitGraph` with a direction and a colon: `LR:` (left to right, the default), `TB:` (top to bottom), `BT:` (bottom to top). The direction is in capitals and the colon is required.
- **`commit`**: a commit on the current branch, with any of `id: "…"`, `msg: "…"`, `tag: "…"`, `type: NORMAL|REVERSE|HIGHLIGHT`, in any order. A string with no key is the message. `tag:` may be given several times; of any other option given twice the last one counts.
- **`branch name`**: makes a branch at the current commit and makes it current. `order: n`, a whole number, follows the name and places its lane.
- **`checkout name`**, **`switch name`**: make an existing branch current. The two are one statement.
- **`merge name`**: a merge commit on the current branch that joins it with the head of the named branch, with any of `id:`, `tag:`, `type:`.
- **`cherry-pick`**: a commit on the current branch that copies the commit `id: "…"` from another branch, with `tag:` and, for a merge commit, `parent: "…"` naming one of its parents.
- **Branch names**: written bare, a name is letters, digits, and `_`, with `-`, `.`, and `/` inside it. A name in quotes may be anything. A name is written in quotes when it is one of the words `gitGraph`, `commit`, `branch`, `merge`, `checkout`, `switch`, `cherry-pick`, `NORMAL`, `REVERSE`, `HIGHLIGHT`, `LR`, `TB`, `BT`; when it starts with digits that read as a whole number (`42`, `2024-release`, `0.1.0`; `1.0.1` does not); or when it starts with `title`. These are the tokens Mermaid's lexer takes before a name.
- **Strings**: in double or single quotes, on one line or several. A backslash escapes the character after it; `\n`, `\t`, `\r`, `\b`, `\f`, `\v`, and `\0` are the characters they name.
- **Title and accessibility**: `title Text`, `accTitle: Text`, `accDescr: Text`, `accDescr { … }`.
- **Comments**: `%%` to the end of the line, on a line of its own or after a statement.
- A statement ends with its line. Keywords, option keys, types, and directions are read in the case shown.

#### The commit graph

`buildGitGraph(ast)` returns the branches in lane order, the commits in sequence, and the problems it found, each with the index of its statement. The graph starts on the branch `main`.

- A commit follows the head of its branch. A branch's first commit follows the commit the branch was made at; in a graph with no commit yet, it has no parent.
- A merge follows the head of the current branch and the head of the merged branch. A cherry-pick follows the head of the current branch and the commit it picks.
- A commit with no `id:`, or an empty one, gets seven hex digits worked out from its place in the sequence, so a source always makes the same graph. `toPlaintext` writes only the ids the source has.
- A cherry-pick with no `tag:` is tagged `cherry-pick:<id>`, and `cherry-pick:<id>|parent:<parent>` when it picks a merge commit. One empty tag leaves it with none.
- Lanes run in order of `order:`, with 0 for `main` and for a branch that gives none; branches of the same order run in the order they were made.

Once the source reads without error, the parser reports each problem at the line and column of its statement. These are the cases Mermaid refuses, and each is an error:

| Statement | Refused when |
|-----------|--------------|
| `branch` | the branch exists |
| `checkout`, `switch` | the branch does not exist |
| `merge` | the branch is the current one; the head of the current branch is a commit made on the named branch; the current branch has no commits; the named branch does not exist or has no commits; both have the same head; its `id:` is the id of a commit |
| `cherry-pick` | it has no `id:`, or no commit has that id; `parent:` is not a parent of the picked commit; the picked commit is a merge and no `parent:` is given; the picked commit was made on the current branch; the current branch has no commits |

A `commit` whose `id:` an earlier commit has is a warning: the later commit takes the earlier one's place in the graph, as in Mermaid. A refused statement makes nothing, and the statements after it run.

#### AST

```ts
type GitGraphAST = DiagramAST & {
  type: 'gitGraph';
  direction: 'LR' | 'TB' | 'BT';
  statements: GitStatement[];
};

type CommitType = 'NORMAL' | 'REVERSE' | 'HIGHLIGHT';

type GitStatement =
  | { kind: 'commit'; id?: string; message?: string; tags?: string[]; type?: CommitType; }
  | { kind: 'branch'; name: string; order?: number; }
  | { kind: 'checkout'; branch: string; }
  | { kind: 'merge'; branch: string; id?: string; tags?: string[]; type?: CommitType; }
  | { kind: 'cherry-pick'; id?: string; tags?: string[]; parent?: string; };
```

The statements are held as written, in order. `checkout` and `switch` are both `checkout`. `direction` is `LR` when the header gives none. Strings are held as Mermaid reads them: without their quotes, each escape as its character, and entity codes and `<br>` as written. `title` comes from the `title` statement, or from front matter when the graph has none.

The graph the statements make is not part of the AST:

```ts
type GitGraph = { branches: GitBranch[]; commits: GitCommit[]; problems: GitProblem[]; };

type GitBranch = { name: string; order: number; };

type GitCommit = {
  id: string;
  seq: number;                               // its place among the commits, from 0
  branch: string;
  made: 'commit' | 'merge' | 'cherry-pick';
  symbol: CommitType | 'MERGE' | 'CHERRY_PICK';
  parents: string[];                         // commit ids
  label?: string;                            // the id as drawn
  tags: string[];
  message?: string;
};

type GitProblem = { statement: number; message: string; severity: 'error' | 'warning'; };
```

#### Rendering

- **Lanes.** Each branch is a lane in its series color (`seriesColor`, by lane order), with its name on a label of that color at the start of the lane and a dotted guide along it. A branch with no commits has its lane all the same. A name with a line break in it is drawn on as many lines.
- **Commits.** Each commit is a symbol on its branch's lane, in sequence: a disc for `NORMAL`, a disc with a cross for `REVERSE`, a square for `HIGHLIGHT`, a disc with a ring for a merge, and a disc with a pair of cherries for a cherry-pick. A merge with a `type:` is drawn as a commit of that type.
- **Ids.** A commit's id is drawn beside it, written or not. A merge's id is drawn only when the source gives one, and a cherry-pick has none.
- **Tags.** Each tag is a tag shape, on the other side of the lane from the id. Several tags of one commit are stacked in the order written.
- **Messages.** `msg:` is the commit's tooltip (an SVG `<title>`).
- **Lines.** A line joins each commit to the one it follows. Along a lane it is straight. Between lanes it turns with rounded corners: a branch leaves its first commit's lane just after that commit, in the new branch's color; a merge runs along the merged branch's lane, in that branch's color, and turns in just before the merge commit. A cherry-pick's line to the commit it picked is dashed and grey.
- **Orientation.** `LR` runs the commits left to right with the lanes stacked, ids below a lane and tags above it. `TB` runs them down the page and `BT` up it, with the lanes side by side, ids to the left of a lane and tags to the right. The branch labels are where the commits start.
- **Nothing overlaps.** Each commit has a stretch of the graph to itself, as long as its text needs, and each lane is as deep as the text of its commits. A line changes lanes inside the stretch of one of its two commits, past that commit's symbol and text. A line that would run along a lane through other commits runs along the clear strip between two lanes. The renderer exposes `diagnostics()`, and the overlap check (§6) passes for every example in Mermaid's documentation.
- Text is drawn in the text tokens, and on a branch label in whichever of white or the text color reads on the branch's color. Entity codes in ids, tags, and names are drawn as their characters.

#### Mermaid coverage

| Feature | Status |
|---------|--------|
| `commit` with `id:`, `tag:` (several), `type:` | Drawn |
| `msg:` and the bare message | Drawn as a tooltip; Mermaid reads it and draws nothing |
| `branch`, with `order:` | Drawn |
| `checkout` / `switch` | Supported |
| `merge` with `id:`, `tag:`, `type:` | Drawn |
| `cherry-pick` with `id:`, `tag:`, `parent:` | Drawn |
| Quoted branch names, and the bare names Mermaid's lexer takes | Supported |
| `LR:`, `TB:`, `BT:` | Drawn |
| Mermaid's semantic errors | Errors at the statement's line and column |
| A commit id used twice | Warning; the later commit replaces the earlier, as in Mermaid |
| Title / accTitle / accDescr | Supported |
| Ids of commits written without one | Seven hex digits from the commit's place in the sequence; Mermaid's are random |
| `config` in front matter and `init` directives (`showBranches`, `showCommitLabel`, `rotateCommitLabel`, `mainBranchName`, `mainBranchOrder`, `parallelCommits`, theme names, the `git0` to `git7` variables) | Ignored: the defaults apply. The shared theme variables are read (§4.7) |

Of the 35 examples in Mermaid's `gitgraph.md`, 34 parse, draw, highlight, and write back to an equal AST. The one that does not sets `mainBranchName: 'MetroLine1'` and checks that branch out.

#### Known issues

- The default applies wherever Mermaid's documentation sets a `gitGraph` config value. The main branch is `main` and is the first lane; branch labels and commit ids are always shown; commits are spaced in sequence, one to a slot, where `parallelCommits` would line up commits the same distance from their parent.
- Commit ids are drawn level, where Mermaid turns them 45° by default, so a graph with long ids is longer than Mermaid's.
- A line to a commit that a later commit of the same id replaced is not drawn.
- Text after `accTitle:` or `accDescr:` runs to the end of its line: a `%%` there is part of the text, where Mermaid ends the text at it.
- `%%{…}%%` is blanked wherever it stands, inside a string too.

### 5.10 Story

**Type key:** `story`
**Detection:** a story has no header. Its first line opens with `persona:`.

A story says who wants a behavior, what they do, and what they get, and gives the behavior as scenarios. It is not a Mermaid type. `StoryParser` is the one reader of the format: the drawing, the errors, and the highlighting all come from it.

#### Grammar

```
persona: Visitor
action: sign up and create a first project
benefit: start using it within a minute

scenario: From sign-up to first project
  given: a person who does NOT have an account
  when: they enter an email and a password, then (press Enter OR click &&app(SignUp #submit))
  then: an account exists that is NOT confirmed AND a confirmation link is sent to its address
  emits: account.created(account)
  when: they open the link &&app(Confirm #open)
  then: the account is confirmed AND they are on &&app(Dashboard)

scenario: @manual Welcome email reads well
  given: an account that is confirmed
  when: the welcome email arrives
  then: it names the person AND it links to &&docs(GettingStarted)@now
```

- **Fields.** Every line is a keyword, a colon, and its text. A line that starts with no keyword carries on the text of the field before it. Indentation means nothing.
- **Story.** `persona:`, `action:`, and `benefit:`, each once, before the scenarios.
- **Scenario.** `scenario: [@automated|@manual] Name`. The tag is the scenario's verification and defaults to `@automated`. Names are unique within a story.
- **Steps.** One `given:`, then one or more `when:` and `then:` pairs in order.
- **Events.** `emits: name(field, field)` after the `then:` the event happens at. A `then:` may have several.
- **Logic.** A step's text holds AND, OR, NOT, and parens with their ordinary meaning: NOT binds first, then AND, then OR. Only the capitals are operators. Parens around text that holds no AND or OR are text. An operator stands on its own: `OR,` is text, and is reported as a warning.
- **Literal text.** Text in double quotes or in a code span is text whatever it holds.
- **References.** `&&interface(element)` names an element of an interface's definition, and `&type(id)` names an entity. Either may carry a qualifier: `@now`, `@next`, `@2`, `@1.4.0`. The parens balance, so an element may hold them. A reference may appear in any text but a scenario's name and an event.

#### AST

```ts
type StoryAST = DiagramAST & {
  type: 'story';
  persona: StoryPart[];
  action: StoryPart[];
  benefit: StoryPart[];
  scenarios: StoryScenario[];
};

type StoryScenario = {
  name: string;
  verification: 'automated' | 'manual';
  given: StoryExpr;
  acts: StoryAct[];                       // each when with its then
};

type StoryAct = { when: StoryExpr; then: StoryExpr; emits: StoryEvent[] };
type StoryEvent = { name: string; fields: string[] };

type StoryExpr =
  | { kind: 'or'; items: StoryExpr[] }
  | { kind: 'and'; items: StoryExpr[] }
  | { kind: 'condition'; parts: StoryPart[] };

type StoryPart =
  | { kind: 'text'; text: string }
  | { kind: 'not' }                       // what follows it does not hold
  | { kind: 'group'; expr: StoryExpr }    // parens holding AND or OR
  | { kind: 'element'; interface: string; element: string; qualifier?: string }
  | { kind: 'reference'; type: string; id: string; qualifier?: string };
```

`storyRuns(scenario)` is how many times the scenario's test runs: once for every combination of the alternatives its `given` and its `when`s offer. An OR in a `then` is one check that passes when either outcome holds. A group NOT applies to is one state.

#### Rendering

- The story is a band across the top: persona, action, and benefit, each over the column it leads to.
- Each scenario has its name, its verification, and its number of runs when that is more than one.
- Given, when, and then are three columns, the same for every scenario, so each can be read down the page. A further act is drawn below the last, joined from the `then` before it.
- Each box has a dark bar across its top with the step's name in it, the frame the state and flowchart diagrams give a compound.
- Conditions joined by AND are stacked, with a rule across the whole box between them and AND as a badge in the middle of it. Alternatives joined by OR are stacked the same way on a dashed rule. A group is a frame of its own inside its condition, and its rules cross the frame. An alternative that is several conditions joined by AND is framed the same way, since AND binds tighter than OR. NOT is a badge where it is written.
- One space sets a box: between its edge and what it holds, and between a line of text and a rule, above it or below. The rule over a box's events is spaced as a rule between conditions is.
- Every colour is one of the shared tokens in `style.ts`.
- A reference is a chip naming its interface and element, or its type and id. Events are listed in the box of the `then` they follow.
- A column widens to fit a reference too long to wrap.

#### Links

`render(ast, { link })` takes a function from what a drawn thing is to where it leads. The renderer wraps the drawn thing in that link; it never decides an address itself. A story asks for these identities:

| Kind | Fields | Drawn as |
|------|--------|----------|
| `element` | `interface`, `element`, `qualifier` | a chip |
| `reference` | `type`, `id`, `qualifier` | a chip |
| `scenario` | `name` | the scenario's name |
| `event` | `name` | an `emits` line |

Each is also marked in the SVG whether linked or not: `data-element`, `data-reference`, `data-scenario`, `data-event`.

#### Known issues

- Text is measured by estimate. Words with a chip or a badge after them are held to their measured width with `textLength`, which a renderer that ignores it draws with a looser or tighter gap.
- `link` is read by the story renderer only. The other diagram types take the option and ignore it.

## 6. Examples viewer

`examples/` contains a Vite-based live preview app:

```
vp run examples
```

A split-pane editor that renders as you type, highlighted by `highlight()` through CSS Custom Highlights over a plain-text `contenteditable` (`examples/editorHighlight.ts`), with the example for each type in a dropdown, the selection tracked in the URL hash, zoom controls, and a draggable divider. A source with hard errors renders its partial AST at half opacity. The sources in `examples/diagrams/*.dgrm` double as the round-trip corpus and the snapshot fixtures (`src/__snapshots__/*.svg`, approved with `vp test -u src/snapshots.test.ts`). The viewer is single-document; `examples/diagrams/ui/` holds the Gigs app split by capability for the set tests and the `ui-app.svg` snapshot, and a test pins it to the monolithic `ui.dgrm`. Treat the viewer as a development tool, not a public API.

A snapshot only freezes what someone approved. `src/diagnostics.test.ts` checks the geometry instead: a diagram type that implements `diagnostics(ast)` (§4.3) reports its boxes, edge segments, labels, and arrowheads, and `findProblems` in `src/diagnostics.ts` lists every line through a box it does not connect, every label on a box, another label, or another edge's line, every pair of arrowheads at one point, and every pair of overlapping boxes. The check runs over each type's example and over the awkward inputs under `src/diagrams/<type>/fixtures/`, which exist to be checked rather than looked at, and it also round-trips each of them through `toPlaintext`. Today the class diagram, the XY chart, the Sankey diagram, and the git graph implement it.

## 7. Library adapters

> Used by the UI diagram.

### 7.1 Adapter shape

```ts
type UiLibraryAdapter = {
  module: string;
  elements: Record<string, UiElementAdapter>;
};

type UiElementAdapter = {
  type?: UiRenderType;
  renderSvg?: (ctx: UiSvgRenderContext) => string;
  renderAscii?: (ctx: UiAsciiRenderContext) => string;
};
```

### 7.2 Render types

One per standard element (§5.4.2): `stack`, `heading`, `text`, `link`, `button`, `input`, `select`, `checkbox`, `radio`, `image`, `audio`, `video`, `table`, `dialog`, `outlet`.

These are **renderer-layer vocabulary**: what an adapter maps a project's element name onto. `@hello10/diagrams/ui` is the adapter that maps the standard names one to one; a project adapter may map its own `PrimaryButton` to `button` the same way.

### 7.3 Registration

```ts
import { registerUiLibraryAdapter, type UiLibraryAdapter } from '@hello10/diagrams';

const adapter: UiLibraryAdapter = {
  module: '@my-org/ui',
  elements: {
    PrimaryButton: { type: 'button' },
    Hero:          { renderSvg: ctx => `...` },
  },
};
registerUiLibraryAdapter(adapter);
```

### 7.4 The standard library

`@hello10/diagrams/ui` is always registered and cannot be replaced (`registerUiLibraryAdapter` throws). It is the only registration this library makes; it has no knowledge of any particular UI package. `clearUiLibraryAdapters()` removes every project adapter and keeps the standard library. `UI_STANDARD_MODULE` and `UI_STANDARD_ELEMENTS` export the name and the contracts.

### 7.5 Resolution rules

A `use` module string resolves in this order: a registered adapter (the standard library among them) claims it → element types; else a document in the set, or one the resolver supplies → that document's declarations (§5.4.1, "Modules"); else the names are accepted unchecked, with a warning.

- Imported names without an adapter mapping fall back to a dashed labeled box.
- Components declared in the document render by expanding their tree with the use site's bindings.
- A component-level `renderSvg` overrides canonical-type rendering. It receives the measured box (`x`, `y`, `width`, `height`) and `childrenSvg`; height is the children's column height plus padding, at least 48px. It also receives the AST `node`, whose `attributes` and `args` are values to read by `kind` (§5.4.1, AST sketch), and the `label` the frame shows for it.
- `renderAscii` mirrors `renderSvg` for the ASCII renderer.

## 8. Public API surface

Exported from `@hello10/diagrams`:

```ts
// Core
parse, render, toJSON, fromJSON, toPlaintext, highlight
registerDiagram

// File extension
diagramExtensions, isDiagramPath

// Diagrams in Markdown (§4.12)
diagramFence, fencedDiagrams

// Base classes for a new diagram type (§4.2, §4.3)
Diagram, SourceParser, DiagramRenderer

// The built-in diagrams
FlowchartDiagram, SequenceDiagram, StateDiagram, ClassDiagram, UiDiagram
JourneyDiagram, XyChartDiagram, SankeyDiagram, GitGraphDiagram, StoryDiagram

// Story
storyRuns

// Theme variables
DEFAULT_THEME_VARIABLES

// UI diagram
renderUiStoryboard, renderUiFlow, renderUiAscii
parseUiApp, renderUiApp
registerUiLibraryAdapter
clearUiLibraryAdapters
getUiLibraryAdapter
UI_STANDARD_MODULE, UI_STANDARD_ELEMENTS
renderValue, attributeText

// Types
BaseElementNode, DiagramAST, ParseError, ParseResult
RenderOptions, Identity, Link, ThemeVariables
DiagramFence, FencedDiagram
HighlightKind, HighlightRange, HighlightSpan
UiAST, UiAppAST, UiComponent, UiImportedDecl, UiNode
UiLibraryAdapter, UiElementAdapter, UiRenderType, UiElementContract
UiSvgRenderContext, UiAsciiRenderContext
UiValue, UiCall, UiArgs, UiContent, UiData, UiHandleRef
FlowchartAST, StateDiagramAST, SequenceDiagramAST, ClassDiagramAST
JourneyDiagramAST, XyChartAST, SankeyAST, GitGraphAST
StoryAST, StoryScenario, StoryAct, StoryEvent, StoryExpr, StoryPart
```

The package has one entry point; there are no subpath exports.

## 9. Next major work

Tracked at the spec level so the gap between current implementation and target is explicit.

1. **UI limits.** The language and rendering limits in §5.4.4, and binding `api` to a schema so data paths can be checked. Fix each as a Jump diagram hits it.
2. **State / sequence cleanup.** Fix the rendering limits called out in §5.1 / §5.2 when a Jump diagram hits them.
3. **Further diagram types.** Architecture (`architecture-beta`) and User Journey (`journey`) are the next planned additions (§3).

Items beyond the diagram engine (skill integration, ARCH.md authoring, AI-consumable spec format) are deliberately out of scope for this document; they are the layer above and will be re-engaged after the engine is solid.

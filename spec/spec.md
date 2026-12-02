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

The first line of a source names its diagram type. The four Mermaid types take the headers Mermaid has:

| Diagram | Header | Also accepted | Case |
|---------|--------|---------------|------|
| Sequence | `sequenceDiagram` | | as written |
| State | `stateDiagram-v2` | `stateDiagram` | any |
| Flowchart | `flowchart` | `graph`, `flowchart-elk` | as written |
| Class | `classDiagram` | `classDiagram-v2` | as written |
| UI | `ui` | | any |

A flowchart header may carry a direction (`flowchart LR`) and, after a `;`, statements. A sequence or state header may share its line with the first statement. A class header is alone on its line. Whichever header is written, the AST's `type` is the diagram's type key: `sequenceDiagram`, `stateDiagram`, `flowchart`, `classDiagram`, or `ui`.

### 2.1 Adopted verbatim

- **Arrow vocabulary.** Sequence: all 26 Mermaid 12 arrows (§5.2). State: `-->`. Flowchart: every link form, with text written `-->|label|` or `-- label -->` (§5.3). Class: every relationship form (§5.5).
- **Block keywords closed by `end`.** `loop`/`end`, `alt`/`else`/`end`, `par`/`and`/`end`, `break`/`end`, `rect`/`end`, `subgraph`/`end`.
- **Comments.** `%% ...`.
- **Directives.** `%%{...}%%`. The sequence diagram reads `wrap` and two `init` settings, the UI diagram reads `theme`, and the rest pass over them (§4.7).
- **Front matter.** A `---` block before the header gives the diagram its `title`; its `config` is passed over (§4.7).
- **Title and accessibility.** `accTitle` and `accDescr` in every diagram. `title` as a statement where Mermaid has one (sequence), and from front matter in every diagram (§4.5).
- **Styling and links.** `classDef`, `class`, `:::`, `style`, `linkStyle`, and `click`, in the diagrams Mermaid has them in (§5.1, §5.3, §5.5).
- **Identifier conventions.** PascalCase for types/components, lowercase for keywords, `:` as label separator.

### 2.2 Additive (no Mermaid analog)

These are extensions for diagram families Mermaid doesn't have, all introduced in Mermaid's stylistic mold (lowercase keywords, `end`-closed blocks, JS-style imports for module references):

- `ui`, the keyword introducing the UI diagram (§5.4).
- `use "@module" as Alias` and `use "@module" Name1, Name2` JS-style imports, including the standard library `@hello10/diagrams/ui`; `api "@module" name, …` for operations.
- `screen Name route=… layout=… end`, `layout Name(params) … end` with an `Outlet`, and `component Name(params) … end`, each with modes on its header (`@shows @albums`).
- `in ~name(args)` and `out ~name(args)` operations with outcome blocks; `list data as item … end`; `modal … end`; `when … end` cases.
- Sigils: `#id` handles, `@mode`, `$event`, `~operation`; handlers `$event => action` with the actions `@mode`, `$event(value)`, `~op`, and `go Screen(args)`.
- `=>` as the ui arrow, distinct from the flowchart's `-->`.
- Override blocks `{ #handle … ; #other … }` on one line, after Ruby's convention; `end` otherwise.

#### Lexical constraint on `@`

The UI tokenizer (§4.2) matches `@` as a `hook` token **only when followed by an identifier-start character**. Module names (`@acme/ui`) contain a `/` and are emitted as identifiers. The UI diagram consumes a bare `@identifier` as a mode, and `~identifier` as an io operation. Mermaid's `@{ … }` property block belongs to the flowchart and sequence parsers, which read it from the source text (§5.3, §5.2).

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

### Further diagram types

Defensible spec material for specific domains, planning workflows, or software-development conventions. Split into two groups: ones we've already committed to (just not yet scheduled), and ones we'll pick up as demand surfaces.

**Implementation planned: to be prioritized.** The order is open.

| Diagram | Type key | Spec role |
|---------|----------|-----------|
| Architecture | `architecture-beta` | Service / infrastructure topology |
| User Journey | `journey` | Product flows and UX intent |

**On-demand, no committed phase.** Order below is rough relevance, not a queue.

| Diagram | Type key | Spec role |
|---------|----------|-----------|
| Gantt | `gantt` | Release / project schedule |
| Timeline | `timeline` | Version and milestone progression |
| Requirement | `requirementDiagram` | Formal requirements tracking, SysML-flavored; useful in regulated domains |
| GitGraph | `gitGraph` | Branching strategy and release-flow documentation |
| Packet | `packet-beta` | Wire-protocol / binary-format documentation: byte layouts, field offsets |
| Event Modeling | `eventmodeling` | Event-sourced system structure (commands → events → projections); CQRS / event-driven architectures |
| Ishikawa | `ishikawa` | Cause-and-effect / fishbone — failure-mode documentation, threat modeling, design-decision rationale |
| Wardley | `wardley` | Strategic value-chain mapping — build-vs-buy decisions, capability evolution, tech-strategy layer |
| Mindmap | `mindmap` | Feature decomposition / taxonomy |
| Block | `block-beta` | Lightweight architectural sketches; overlaps with Architecture |

### Not planned

These Mermaid types exist but don't serve the living-spec goal. Documenting them as out of scope makes future "should we add X?" conversations short.

- **Analytics / data viz** (don't describe the system itself): Pie chart, Quadrant chart, Sankey, XY chart, Radar, Treemap, Venn
- **Task tracking** (dynamic operational state, not spec material): Kanban
- **Display-only viewer:** TreeView
- **Redundant with what we already cover:** ZenUML (alternative sequence-diagram syntax — `sequenceDiagram` covers it)
- **Redundant with a planned type:** C4 (Architecture covers the same need with a lighter, more recent Mermaid surface)

### Active priorities

1. The `ui` type in use by Jump specs; renderer gaps fixed as real screens expose them.
2. Fix known renderer bugs in `state` and `sequence` when a Jump diagram hits them.
3. Architecture and user journey are the next diagram types. Neither is scheduled.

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

The flowchart, sequence, state, and class diagrams each have a parser that extends `SourceParser` (`src/SourceParser.ts`): `FlowchartParser`, `SequenceParser`, `StateParser`, `ClassParser`. A parser scans the source text statement by statement, following the Mermaid 12.4.0 grammar for its diagram. What it recognises goes into the AST and is marked for highlighting in the same pass. What it does not recognise is an error with a line and column. Each of the four reads the text directly; a tokenizer is used by the UI diagram alone.

`SourceParser` holds what the four have in common:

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
parse(source: string): ParseResult<AST>
render(ast: DiagramAST): string
toJSON(ast: DiagramAST): string
fromJSON(json: string): DiagramAST
toPlaintext(ast: DiagramAST): string
highlight(source: string): HighlightSpan[]
```

- `parse()` takes any front matter off (§4.7), finds the first line that is not blank and not a `%%` comment or directive, routes through `detectDiagram()`, and runs the matched diagram's parser. It never throws: an empty source, and a first line no registered diagram detects, are each a failed `ParseResult` with one error.
- `highlight()` finds the diagram the same way and returns its highlighting as spans (§4.9). It never throws.
- `render()` and `toPlaintext()` look up the diagram by `ast.type` and dispatch. They throw if the type is unregistered, since the AST should not exist without a corresponding registration.
- `toJSON` / `fromJSON` are thin `JSON.stringify` / `JSON.parse` wrappers. The AST is plain data and survives serialization without ceremony.

The UI diagram adds a set form, for an app kept as several documents that import each other (§5.4.1, "Modules"). Each takes one argument:

```ts
parseUiApp({ documents: Record<string, string>, resolve?: (module: string) => string | undefined }): ParseResult<UiAppAST>
renderUiApp(app: UiAppAST): string
```

- `parseUiApp` parses every document syntactically first, then checks each against the others' declarations, so documents may import each other in cycles. The keys of `documents` are the module strings the documents name each other by. `resolve` supplies documents the set refers to but does not draw: their declarations are checked against, and their screens draw as stubs. Every error carries the `module` it is in. The set must have exactly one screen at `/`.
- `renderUiApp` draws the storyboard of the set: the flow across every document, then each document's layouts, screens, and components under its module name, in its own theme.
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

Diagram types extend `DiagramAST` with their own fields; each type's AST is in its `*Types.ts` and exported from the package (`UiAST`, `FlowchartAST`, `StateDiagramAST`, `SequenceDiagramAST`, `ClassDiagramAST`). `BaseElementNode` is the recommended shape for contained nodes in a new component-like grammar; no current type uses it (the UI diagram's `UiNode` carries structured handlers, cases, and children instead). Diagram-type-specific fields are declared on the concrete subtype, never added to `BaseElementNode`.

`accTitle` and `accDescr` are the diagram's accessible name and description. Every renderer writes them as the SVG's `<title>` and `<desc>`, and neither is drawn. `title` is the heading above the diagram, and every renderer draws it. Where each comes from:

| Diagram | `title` | `accTitle`, `accDescr` |
|---------|---------|------------------------|
| Sequence | `title Text` or `title: Text`; otherwise front matter | `accTitle: Text`, `accDescr: Text`, `accDescr { … }` |
| Flowchart, state, class | Front matter only: Mermaid has no title statement for them | `accTitle: Text`, `accDescr: Text`, `accDescr { … }` |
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
- In the four Mermaid diagrams, anything the parser does not recognise is an error: nothing is skipped or guessed at. A statement that fails is given up and the scan goes on with what follows, so one source can report several errors, each with its own line and column.
- What Mermaid itself reads and then does nothing with is a warning: a floating note in a state diagram, a class name on a line of its own in a class diagram.
- Neither parser base throws. `SourceParser` records problems with `fail()` and `warn()`, which take an offset into the source; `UiTokenParser` records them with `error()` and `warn()`, which take a token.

### 4.7 Front matter & directives

**Front matter.** A Mermaid front matter block, from `---` to `---`, may open a source; only whitespace may come before it. `parse()` in `src/api.ts` handles it for every diagram type. The block's `title` becomes the AST's `title`, unless the diagram has a title statement of its own that names it. Its `config` (Mermaid's theme, look, and layout settings) is ignored. The block is blanked out rather than removed before the diagram's parser sees the source, so every error and every highlight span keeps its line number. `highlight()` marks each line of the block as `directive`.

```
---
title: Checkout
config:
  look: handDrawn
---
stateDiagram-v2
  [*] --> Cart
  Cart --> Payment: check out
  Payment --> [*]
```

**Directives.** `%%{...}%%`. `SourceParser` blanks directives out of what a Mermaid parser scans and marks them `directive` for highlighting. The sequence parser reads `%%{wrap}%%`, and the `sequence.mirrorActors` and `wrap` settings of an `init` directive (§5.2). Any other directive, and any other `init` setting, configures Mermaid's own renderer and has no effect here. The UI diagram consumes one directive, `%%{theme ink=… accent=…}%%` (§5.4.1), and rejects any other. Future use: render hints.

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
| `SourceParser.ts` | The base of the four Mermaid parsers (§4.2) |
| `DiagramRenderer.ts` | The base of every renderer: the SVG envelope, with `accTitle` and `accDescr` as `<title>` and `<desc>`, and the room a title takes |
| `text.ts` | Label text as Mermaid writes it: entity codes (`#quot;`, `#9829;`), `<br>` and `\n` line breaks, quoted and markdown strings, the bold and italic runs of a markdown string, a `<text>` element of several lines, word wrap, and the encoding that writes text back as source |
| `styling.ts` | `classDef`, `class`, `:::`, `style`, and `linkStyle` resolved to the declarations that apply to one node or line, later ones winning; the link, tooltip, and callback a `click` statement gives; the check that a word is a CSS colour; the guard that keeps a script URL out of the SVG |
| `ScopedRenderer.ts` | The base of the flowchart, state, and class renderers: the tree of nested scopes, each scope's flow direction, the recursive layout of a scope, where a thing sits in the whole drawing, and the walks that draw compounds, nodes, and edges. A renderer supplies its node sizes, its compound padding, and how it draws each thing |
| `layout.ts` | The layered layout pipeline: back edges, ranks, virtual nodes for edges that span several ranks, order within a rank, positions |
| `orientation.ts` | Flow direction: a scope is laid out down the page, then its boxes, paths, and labels are turned onto `LR`, `RL`, or `BT` |
| `edgeRouter.ts` | Paths and label positions for the edges of a layered graph: straight drops, jogs, chains through virtual nodes, twin arcs for a two-way pair, a branching fork, back edges up a channel, self loops |
| `svg.ts` | SVG primitives: the root element, escaping, text-width estimates, the diagram title, edge labels, end markers (arrowheads, circles, crosses), the frame of a compound container, the sticky note |
| `numbers.ts` | `clamp`, and the one-decimal format coordinates are written in |

The flowchart, state, and class renderers lay out nested scopes (subgraphs, composite states, namespaces) the same way, through `ScopedRenderer.ts`: a scope is laid out on its own with `layout.ts`, takes part in its parent's layout as one box of that size, and is turned onto its direction with `orientation.ts`. The flowchart and state renderers and the UI flow route their edges with `edgeRouter.ts`.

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
| `init` directive settings other than `sequence.mirrorActors` and `wrap` | Ignored |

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
| Front matter `config` and `init` directives (theme, look, layout) | Ignored |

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
| `@` | a mode of a component | on the header: `component Nav @none @search` | in actions, conditions, overrides: `=> @search`, `when @search`, `#nav @search` |
| `$` | an event | where emitted: `=> $open(band)` | where handled: `$open(picked) => …` |
| `~` | an io operation | by `in` or `out`: `in ~band(id)` | in actions and conditions: `=> ~signIn`, `when ~band.loading` |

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

  when
    @mode => { <override>; … }
  end
end
```

**Io.** `in ~name(args)` declares a read; `out ~name(args)` declares a write. An `in` runs on entry and again whenever an argument changes. An `out` runs when an action names it. Arguments are named (`name=value`), with `name` short for `name=name`. An operation's modes are `loading`, `error`, `ready`, and, for an `in` whose data is a list, `empty`; they are addressed as a path on the operation, `~signIn.error`. An io block holds outcome lines only, `<mode> => <action>`: what happens on entering that mode. What the component looks like in a mode is in the tree, under `when`. An `in` is `ready` at rest; an `out` is idle until named. A write's result is in hand in its `ready` outcome: `go Ticket(id=order.id)`.

**Tree.** A sequence of lines; a line with children has a block closed by `end` (or a `{ a; b }` brace block, the same thing on one line).

```
<Type> ["content"] [#handle] [key=value …] [flag …] [$event[(param)] => <action> …]   element
<Type>(<args>) [#handle] [$event[(param)] => <action> …]                               component use
list <data> as <item> [direction=row] … end
when [<subject>] … end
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

**Modes.** A mode is one discrete appearance of a component, declared on its header: `screen Band … @shows @albums @about`. The first declared is the start. A mode may take one parameter, `@playing(current)`, which is in scope inside `when @playing` and in that mode's overrides; entering it supplies the value, `=> @playing(picked)`. Modes are flat: a component with two independent axes of state is two components. Io modes are the reserved four and are never declared.

**`when`.** The one conditional. In the tree it decides what is drawn; at component level it decides overrides.

```
when                         % each case is a condition
  ~signIn.error   => Text "Wrong email or password."
  ~signIn.loading => Button "Signing in…" busy disabled
  else            => Button "Sign in" primary $click => ~signIn
end

when current                 % each case is a value the subject is matched against
  Search  => { #search selected }
  Library => { #library selected }
end

when                         % a case's result is one statement, with its own block
  @shows => Stack
    list shows as show
      ShowRow(show) $open(picked) => go Show(id=picked.id)
    end
  end
  @about => Text "{band.bio}"
end
```

A condition is a data path (true when it holds a value), a mode `@name`, or an io mode `~op.mode`. With a subject, cases are values: a string, a number, or a Name. The first matching case wins; `else` is the last. No match draws nothing. A case's result is exactly one statement: in the tree, one tree line with its own block when it has one (several lines group in a `Stack`); at component level, an override block. One `when` is one or the other. `when` is a block like every other, `when … end` or `when { … }`, and an override block is likewise `{ … }` or newline-to-`end`.

**Overrides.** `#handle ["content"] [key=value …] [flag …] [@mode[(value)]] [$event => action …]`: a change to an instance the tree declares, in a component-level `when` case. `#search selected` marks a link; `#nav @search` sets a component instance's mode; `#audio $pause => @paused` adds a handler in that mode only. Overrides never add nodes: everything drawable is in the tree.

**Layouts.** `layout Name(params) … end` is a component that wraps screens: its tree holds exactly one `Outlet`, where the screen goes, and whatever every wrapped screen shares. A screen names its layout with `layout=Name`, passing arguments like any component use, `layout=AppShell(current=Search)`; a parameter not passed is not in hand, so a `when` on it matches nothing. A screen that names no layout has none; nothing applies implicitly. Navigation declared in a layout, or in a component it embeds, is available from every screen it wraps.

**Where the app opens.** The screen whose `route=/`. A document on its own need not have one; a set rendered together must have exactly one across its documents.

**Theme.** `%%{theme ink=#002676 accent=#FDB515}%%` anywhere at document level sets the rendering colors, in the language's own `key=value` form. `ink` is the interface's own color: frame borders, buttons, headings, text, the flow's screen outlines. `accent` is the callout badges, which draw as an accent disc with a numeral in white or in the ink, whichever contrasts with the accent, so a badge is distinct from any control it sits on. Both are hex colors; either may be left out. The defaults are `ink=#1f2937 accent=#3299f6`. Grays for secondary text, lines, and surfaces are the renderer's and are not themed.

**Title.** `title Text`, `accTitle Text`, and `accDescr Text`, each on a line of its own at document level. The text is the rest of the line as written, trimmed. A `:` after the keyword is optional and is not part of the text: `title: Sign-in flow` and `title Sign-in flow` are the same. What each is for is in §4.5.

**Data and scope.** One namespace per component, every name declared once: parameters, route parameters, the names of its `in` and `out` operations, and document-level `in`. List items are in scope in the list body, a mode's parameter inside that mode, a handler's parameter on its line. A bare lowercase name is always data; an instance's one readable property is `#handle.value`. A node bound to data that is not in hand is not drawn, so a frame in `~band.loading` shows what does not depend on `band`.

**Checks.** All structural. The parser reports an error for each:

- an element or component name that is neither imported nor declared; a namespace alias that is not imported
- an operation no `api` declares; an `~op` used in a component that neither declares it with `in`/`out` nor has it as document-level `in`
- a handler for an event the element or component does not fire; a parameter bound on an event that carries no value; an event a child emits that the parent never handles
- a data path whose head nothing supplies; an instance's value addressed bare (`q.value` for `#q.value`); a name declared twice
- an argument a component reads into, given something with nothing inside to read: where the component's body holds `{item.name}`, or passes `item` whole to a component that does, every use gives `item` a data path or `#handle.value`, and text, a number, a ratio, or a name is an error at the argument (`Card reads item.name, but item is "x" here: text has no "name"`). A parameter used whole (`{item}`, `$pick(item)`) takes any value. A layout's parameters are checked the same way where a screen names the layout, and a set of documents is checked across its documents
- a mode that is not on the header; a value on a mode without a parameter, or none on a mode with one; `else` not last; a value case without a subject; a path case under a subject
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

**Recovery.** One mistake is one error. A line that fails is given up at the point of failure and the next line parses on its own; a check that would only follow from the dropped part (an emit the lost handler would have handled) is not made. Blocks recover by indentation: an `end` sits at the indent of the line that opened its block, so in an indented body a line that comes back to the opener's indent, or an `end` shallower than it, reports the opener as missing its `end` and leaves the line for the enclosing block; an `end` deeper than the opener is reported as extra and skipped. A standard leaf element (`Text`, `Button`, `Input`, …) has no body, so a line indented under one is the next line of the enclosing block. A second line under a `when` case is one error naming the rule. Editors can rely on each error pointing at the line to change.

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
  data?: UiData; item?: string; subject?: UiData; cases?: UiCase[]; children: UiNode[] };

// A value is stored as what it is. Nothing after the parser reads its text again.
type UiData = { kind: 'data'; path: string[] };                  // band.name → ['band', 'name']
type UiHandleRef = { kind: 'handle'; id: string; path: string[] }; // #qty.value → id 'qty', path ['value']
type UiCall = { kind: 'call'; name: string; args: UiArgs };       // Band(id=show.band.id); a name alone has no args
type UiValue =
  | { kind: 'text'; text: string }                               // quoted, or a word where a key takes text
  | { kind: 'number'; value: number; text: string }              // text is the number as written
  | { kind: 'ratio'; width: number; height: number }             // 16/9, 4:3, 1x1
  | { kind: 'name'; name: string }                               // a declared name as a value: current=Search
  | { kind: 'list'; items: string[] }                            // columns="Name, Venue"
  | UiData | UiHandleRef | UiCall;
type UiArgs = Record<string, UiValue>;
type UiContent = ({ kind: 'text'; text: string } | UiData | UiHandleRef)[]; // "Hi, {session.user.name}"
type UiCondition = { kind: 'else' } | { kind: 'value'; value: UiValue } | UiData
  | { kind: 'io'; name: string; mode: UiIoMode } | { kind: 'mode'; mode: string };
type UiHandler = { event: string; param?: string; action: UiAction };
type UiAction = { kind: 'mode'; mode: string; value?: UiValue } | { kind: 'emit'; event: string; value?: UiValue }
  | { kind: 'io'; name: string } | { kind: 'go'; screen: string; args: UiArgs };
type UiCase = { condition: UiCondition; nodes: UiNode[]; overrides: UiOverride[] };
```

How the value after `key=` is read depends on its key. `to=` is a `call`. `src=` and `options=` are `data`, bare or dotted. `value=` is `data` when it is a dotted path or `#handle.value`, and what it says otherwise. `columns=` is a `list`, the names between its commas. Every other key holds `text`, a `number`, or a `ratio`. In an argument list a lowercase word or path is `data`, and a capitalised one is a `name`. `renderValue`, `renderArgs`, `renderContent`, `renderAction`, and `renderCondition` write each back as source, and `toPlaintext` is built on them.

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
- `AppShell(current)` is the layout the signed-in screens name, passing what the nav needs: `layout=AppShell(current=Search)`. `Nav(current)` marks the matching link with a `when current` block; `Band` passes nothing, so there nothing is marked. `Login` uses `Bare`.
- `Login` is an `out` and a form: the write takes `#email.value` and `#password.value`, its `ready` outcome goes to Search, and the tree says what the screen looks like while it is loading and when it fails, with two `when` blocks.
- `Search` has two reads; `~results` takes the input and the select by handle and re-runs when either changes. Nothing in the tree triggers it.
- `Band` declares three modes on its header, one per tab, and three reads. The tab links enter modes; the tab content sits under `when @shows` and the rest; the selected link is an override in a component-level `when`. Its frames are the three modes, then `~band.loading`, `~band.error`, and `~shows.empty`, each in the mode its condition sits in.
- `Show` uses `when show.soldOut … else …` for a data condition; the frames show the `else` branch, since a diagram cannot know the data.
- `FollowButton` and `TicketPicker` own their writes, so `Band` and `Show` have no mode for them. `FollowButton`'s whole tree is one `when` with three cases.
- `AlbumCard` owns the player modal: `@closed` and `@listening`, with the modal under `when @listening`. `AlbumPlayer` has a mode with a parameter, `@playing(current)`, entered from a track row with `=> @playing(picked)`, and draws the audio only under `when @playing`. Its header's `$close` is forwarded with `$close => $close`.
- `TicketRow` is a confirmation flow: `@holding` and `@confirming`, the modal under `when @confirming`, and the write's outcomes returning to `@holding`.

#### 5.4.4 Limits and boundaries

**Data is names only.** `api "@gigs/api" band, shows` declares operations by name, and `band.image` is a path the document uses. Nothing in the language says what `band` contains, what an operation takes beyond the arguments a document passes, or a field's type. The checks cover what they can: every path's head is supplied. An agent building from a document takes its paths as the contract and fills in the shapes. A later step could bind `api` to a schema (OpenAPI, GraphQL, or a typed module) and check paths against it; the `api` declaration is the hook for that.

**Language limits a spec author meets first.** Tabs are links with handlers and no `to=`. There is no `else if`; cases are flat. A `when` on a data path is drawn as false, so its `else` branch shows. The loading state of several reads is written against one of them.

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

## 6. Examples viewer

`examples/` contains a Vite-based live preview app:

```
vp run examples
```

A split-pane editor that renders as you type, highlighted by `highlight()` through CSS Custom Highlights over a plain-text `contenteditable` (`examples/editorHighlight.ts`), with the example for each type in a dropdown, the selection tracked in the URL hash, zoom controls, and a draggable divider. A source with hard errors renders its partial AST at half opacity. The sources in `examples/diagrams/*.dgrm` double as the round-trip corpus and the snapshot fixtures (`src/__snapshots__/*.svg`, approved with `vp test -u src/snapshots.test.ts`). The viewer is single-document; `examples/diagrams/ui/` holds the Gigs app split by capability for the set tests and the `ui-app.svg` snapshot, and a test pins it to the monolithic `ui.dgrm`. Treat the viewer as a development tool, not a public API.

A snapshot only freezes what someone approved. `src/diagnostics.test.ts` checks the geometry instead: a diagram type that implements `diagnostics(ast)` (§4.3) reports its boxes, edge segments, labels, and arrowheads, and `findProblems` in `src/diagnostics.ts` lists every line through a box it does not connect, every label on a box, another label, or another edge's line, every pair of arrowheads at one point, and every pair of overlapping boxes. The check runs over each type's example and over the awkward inputs under `src/diagrams/<type>/fixtures/`, which exist to be checked rather than looked at, and it also round-trips each of them through `toPlaintext`. Today the class diagram implements it.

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

// Base classes for a new diagram type (§4.2, §4.3)
Diagram, SourceParser, DiagramRenderer

// The built-in diagrams
FlowchartDiagram, SequenceDiagram, StateDiagram, ClassDiagram, UiDiagram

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
HighlightKind, HighlightRange, HighlightSpan
UiAST, UiAppAST, UiComponent, UiImportedDecl, UiNode, UiTheme
UiLibraryAdapter, UiElementAdapter, UiRenderType, UiElementContract
UiSvgRenderContext, UiAsciiRenderContext
UiValue, UiCall, UiArgs, UiContent, UiData, UiHandleRef
FlowchartAST, StateDiagramAST, SequenceDiagramAST, ClassDiagramAST
```

The package has one entry point; there are no subpath exports.

## 9. Next major work

Tracked at the spec level so the gap between current implementation and target is explicit.

1. **UI limits.** The language and rendering limits in §5.4.4, and binding `api` to a schema so data paths can be checked. Fix each as a Jump diagram hits it.
2. **State / sequence cleanup.** Fix the rendering limits called out in §5.1 / §5.2 when a Jump diagram hits them.
3. **Further diagram types.** Architecture (`architecture-beta`) and User Journey (`journey`) are the next planned additions (§3).

Items beyond the diagram engine (skill integration, ARCH.md authoring, AI-consumable spec format) are deliberately out of scope for this document; they are the layer above and will be re-engaged after the engine is solid.

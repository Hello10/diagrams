# Theming

Every diagram type draws in the same set of fonts and colours, the theme variables. Change one and every type that uses it follows.

```dgrm
---
config:
  themeVariables:
    primaryColor: "#002676"
    lineColor: "#b45309"
    noteBkgColor: "#e0f2fe"
    noteBorderColor: "#0369a1"
---
sequence
  participant W as Web
  participant A as API
  W->>A: POST /orders
  Note over A: Checks stock
  A-->>W: 201 Created
```

## Where the variables come from

A drawing takes its variables from three places. Each names only what it changes, and a later one is laid over an earlier one.

1. The library's defaults, `DEFAULT_THEME_VARIABLES`.
2. The `themeVariables` given to `render`. This is the theme of whoever shows the diagrams: a site, an app, a document.
3. The document's own, written in its front matter or an `init` directive.

A colour a document gives to one thing, with a `classDef` or a `style`, comes before all three.

```ts
import { render } from "@hello10/diagrams";

render(ast, {
  themeVariables: {
    background: "#0d1117",
    textColor: "#e6edf3",
    mainBkg: "#161b22",
  },
});
```

`background` is the colour of the page the drawing sits on. A drawing paints no background of its own, so the page shows through; the drawing uses `background` where a label has to stand clear of the lines behind it. Give it the colour of the page.

## In a document

Front matter is a block between two `---` lines, before the diagram's first line. Under `config`, `themeVariables` holds the variables the document changes.

```
---
title: Checkout
config:
  themeVariables:
    primaryColor: "#002676"
    lineColor: "#b45309"
---
```

A colour that starts with `#` goes in quotes, because the block is YAML and a bare `#` starts a comment there. A font is a list of names, and `series` is a list of colours:

```
---
config:
  themeVariables:
    fontFamily: Inter, system-ui, sans-serif
    series:
      - "#257de0"
      - "#f47230"
---
```

An `init` directive holds the same `themeVariables`, written as JSON on one line. Its variables are laid over the front matter's.

```dgrm
%%{init: {"themeVariables": {"primaryColor": "#14532d", "nodeBorder": "#14532d"}}}%%
state
  [*] --> Draft
  Draft --> Published: approve
  Published --> [*]
```

A value that is not a colour, a list of fonts, or a list of colours is left out, with a warning. `toPlaintext` writes a document's variables back into its front matter.

## The variables

A colour is a name, a hex colour, or an `rgb()`, `rgba()`, `hsl()`, or `hsla()` call.

| Variable | Default | What it paints |
|----------|---------|----------------|
| `fontFamily` | `ui-sans-serif, system-ui, sans-serif` | Text |
| `fontMono` | `ui-monospace, SFMono-Regular, monospace` | Code and identifiers |
| `background` | `#ffffff` | The page the drawing sits on |
| `textColor` | `#333` | Text, and anything that names no colour of its own |
| `primaryColor` | `#1f2937` | The fill of what stands out: a participant, a state, the header of a class or a group |
| `primaryTextColor` | `#ffffff` | Text on `primaryColor` |
| `lineColor` | `#333` | Edges and their arrowheads |
| `edgeThick` | `#1f2937` | Emphasized edges |
| `edgeDashed` | `#999` | Lifelines, guides, and separators |
| `mainBkg` | `#ffffff` | A node's fill |
| `nodeBorder` | `#1f2937` | A node's border |
| `clusterBkg` | `#f3f4f6` | A group's fill, and any tinted surface |
| `clusterBorder` | `#9ca3af` | A group's border |
| `titleColor` | `#374151` | A group's label |
| `noteBkgColor` | `#fef3a3` | A note's fill |
| `noteBorderColor` | `#c9a93a` | A note's border |
| `noteFold` | `#e2cf6a` | A note's folded corner |
| `noteTextColor` | `#333` | Text on a note |
| `activationBkgColor` | `#dde9f5` | A sequence diagram's activation bar |
| `activationBorderColor` | `#3a78b5` | The bar's border |
| `rectBkgColor` | `rgba(220, 235, 250, 0.5)` | A sequence diagram's `rect` region that names no colour |
| `label` | `#444` | Edge labels |
| `subdued` | `#777` | Quiet text: a group's heading, a description |
| `textDim` | `#888` | The quietest text |
| `chromeMid` | `#666` | The borders of groups |
| `chromeLight` | `#ddd` | The borders of panels, and dividers |
| `uiInk` | `#1f2937` | A ui diagram's own colour: frames, buttons, headings |
| `uiAccent` | `#3299f6` | A ui diagram's callouts |
| `uiInkSoft` | `#4b5563` | A ui diagram's secondary text |
| `uiMuted` | `#9ca3af` | A ui diagram's placeholders |
| `uiLine` | `#d1d5db` | A ui diagram's rules and light borders |
| `uiScrim` | `rgba(17, 24, 39, 0.45)` | What dims a ui screen behind an overlay |
| `uiShadow` | `#111827` | The shadow an overlay casts |
| `series` | eight colours | What tells actors, series, flows, and branches apart, in order |

The default `series` is `#257de0`, `#f47230`, `#00b894`, `#f2a600`, `#ee7fac`, `#008a17`, `#6a4ce2`, `#ec4647`. Neighbours in it stay distinct to colour-blind readers. Some of them are too light to read as text on white, so a drawing writes a name beside its colour and never in it.

## Mermaid

A variable has Mermaid's name wherever Mermaid's `themeVariables` name the same thing, so a Mermaid document's theme variables apply here. Variables are taken by name: none is worked out from another, and one that names nothing drawn here is passed over. Mermaid's named themes, such as `dark` and `forest`, are not drawn; the rest of a document's `config` is passed over too.

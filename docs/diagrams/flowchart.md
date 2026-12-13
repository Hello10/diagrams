# Flowchart

A flowchart shows the steps of a process and the decisions between them: a checkout, a build, the handling of a request.

```dgrm
flowchart TD
  Cart([Cart]) --> Signed{Signed in?}
  Signed -->|no| SignIn[Sign in]
  Signed -->|yes| Pay[Pay]
  SignIn --> Pay
  Pay --> Done([Order placed])
```

## The header

The first line is `flowchart`, and the direction the diagram flows may follow it: `flowchart LR`. After it comes one statement to a line. Indentation means nothing, and is there to be read.

A `;` ends a statement as the end of a line does, so several statements may share a line.

```dgrm
flowchart LR; Cart --> Pay; Pay --> Done
```

## Nodes

A node is a step. It exists once it is named, wherever that is, and the same id names the same node everywhere. A node is a rectangle that shows its id unless it is given text and a shape. `Id[Text]` gives it text.

```dgrm
flowchart LR
  Cart[Your cart] --> Pay[Payment]
  Pay --> Done
  Cart --> Done
```

Text and shape are given once, and the id alone is written everywhere else. Where a node is given them more than once, the last is used. A node may stand on a line of its own, with no link.

An id is a run of characters with no space in it, in letters of any script. A bracket ends it, and so does `|`, `"`, `<`, `>`, `;`, `@`, `~`, `^`, `&`, or the start of a link. A single `-` is part of the id, so `sign-in` is one node.

## Shapes

The brackets around a node's text set its shape.

```dgrm
flowchart LR
  Start([Start]) --> Read[/Read the order/]
  Read --> Check{In stock?}
  Check --> Save[(Orders)]
  Check --> Mail[[Send email]]
```

| Written | Shape |
|---------|-------|
| `Id[Text]` | A rectangle |
| `Id(Text)` | A rectangle with rounded corners |
| `Id([Text])` | A stadium: a rectangle with round ends |
| `Id[[Text]]` | A rectangle with a line inside each side |
| `Id[(Text)]` | A cylinder |
| `Id((Text))` | A circle |
| `Id(((Text)))` | A double circle |
| `Id{Text}` | A diamond |
| `Id{{Text}}` | A hexagon |
| `Id[/Text/]` | A parallelogram that leans right |
| `Id[\Text\]` | A parallelogram that leans left |
| `Id[/Text\]` | A trapezoid, narrow at the top |
| `Id[\Text/]` | A trapezoid, narrow at the bottom |
| `Id>Text]` | A rectangle with a notch in its left side |
| `Id(-Text-)` | An ellipse |

## Shapes by name

`Id@{ shape: name }` gives a node a shape by its name, and `label` gives it text.

```dgrm
flowchart LR
  Order@{ shape: doc, label: "Order" } --> Review@{ shape: sl-rect, label: "Review by hand" }
  Review --> Archive@{ shape: lin-cyl, label: "Archive" }
  Review --> Wait@{ shape: delay, label: "Wait a day" }
```

What `@{` and `}` hold is a list of properties, each a name, a `:`, and a value. A comma separates two properties, or each goes on a line of its own. A value that holds a comma or a `}` goes in double quotes.

```dgrm
flowchart TD
  Reports@{
    shape: docs
    label: "Monthly reports"
  }
  Reports --> Team@{ shape: person, label: "Finance" }
```

A shape's name is written in lower case, and a name that is not in this table is an error. Each shape has one name and may have others that mean the same.

| Name | Other names | Shape |
|------|-------------|-------|
| `bang` | | A burst of points |
| `bolt` | `com-link`, `lightning-bolt` | A lightning bolt. Shows no text |
| `bow-rect` | `bow-tie-rectangle`, `stored-data` | A rectangle whose two sides bow to the left |
| `brace` | `brace-l`, `comment` | A curly brace to the left of the text |
| `brace-r` | | A curly brace to the right of the text |
| `braces` | | A curly brace on each side of the text |
| `browser` | | A browser window |
| `bucket` | | A bucket |
| `circle` | `circ` | A circle |
| `cloud` | | A cloud |
| `console` | | A console window |
| `cross-circ` | `crossed-circle`, `summary` | A circle with a cross in it. Shows no text |
| `curv-trap` | `curved-trapezoid`, `display` | A box with a point on the left and a round right side |
| `cyl` | `cylinder`, `database`, `db` | A cylinder |
| `datastore` | `data-store` | A line above the text and a line below it |
| `dbl-circ` | `double-circle` | A double circle |
| `delay` | `half-rounded-rectangle` | A rectangle with a round right side |
| `diam` | `decision`, `diamond`, `question` | A diamond |
| `div-rect` | `div-proc`, `divided-process`, `divided-rectangle` | A rectangle with a line across it, near the top |
| `doc` | `document` | A rectangle with a wavy bottom edge |
| `docs` | `documents`, `st-doc`, `stacked-document` | A stack of documents |
| `f-circ` | `filled-circle`, `junction` | A small filled circle. Shows no text |
| `flag` | `paper-tape` | A rectangle with a wavy top and bottom |
| `flip-tri` | `flipped-triangle`, `manual-file` | A triangle that points down |
| `folder` | `directory` | A folder |
| `fork` | `join` | A filled bar across the flow. Shows no text |
| `fr-circ` | `framed-circle`, `stop` | A filled circle inside a ring. Shows no text |
| `fr-rect` | `framed-rectangle`, `subproc`, `subprocess`, `subroutine` | A rectangle with a line inside each side |
| `h-cyl` | `das`, `horizontal-cylinder` | A cylinder on its side |
| `hex` | `hexagon`, `prepare` | A hexagon |
| `hourglass` | `collate` | An hourglass. Shows no text |
| `lean-l` | `lean-left`, `out-in` | A parallelogram that leans left |
| `lean-r` | `in-out`, `lean-right` | A parallelogram that leans right |
| `lin-cyl` | `disk`, `lined-cylinder` | A cylinder with a second ring under its rim |
| `lin-doc` | `lined-document` | A document with a line down its left side |
| `lin-rect` | `lin-proc`, `lined-process`, `lined-rectangle`, `shaded-process` | A rectangle with a line down its left side |
| `notch-pent` | `loop-limit`, `notched-pentagon` | A rectangle with both top corners cut off |
| `notch-rect` | `card`, `notched-rectangle` | A rectangle with its top left corner cut off |
| `odd` | | A rectangle with a notch in its left side |
| `person` | | A head above a body |
| `rect` | `proc`, `process`, `rectangle` | A rectangle |
| `rounded` | `event` | A rectangle with rounded corners |
| `sl-rect` | `manual-input`, `sloped-rectangle` | A rectangle with a sloping top |
| `sm-circ` | `small-circle`, `start` | A small filled circle. Shows no text |
| `st-rect` | `processes`, `procs`, `stacked-rectangle` | A stack of rectangles |
| `stadium` | `pill`, `terminal` | A rectangle with round ends |
| `tag-doc` | `tagged-document` | A document with a line across its bottom right corner |
| `tag-rect` | `tag-proc`, `tagged-process`, `tagged-rectangle` | A rectangle with a line across its bottom right corner |
| `text` | | The text alone, with no outline |
| `trap-b` | `priority`, `trapezoid`, `trapezoid-bottom` | A trapezoid, narrow at the top |
| `trap-t` | `inv-trapezoid`, `manual`, `trapezoid-top` | A trapezoid, narrow at the bottom |
| `tri` | `extract`, `triangle` | A triangle |
| `win-pane` | `internal-storage`, `window-pane` | A rectangle with a line down its left side and a line across its top |

The ellipse has a bracket form, `Id(-Text-)`, and no name.

## Icons and images

`Id@{ icon: "name" }` makes a node an icon. There are no icon packs to draw from, so an icon is drawn as its name. `form` puts a frame around it: `square`, `circle`, or `rounded`. `height` sets its height, which is 48 at the least.

`label` gives the node its text. `pos` says where it goes: `b` is below the icon, where it goes with no `pos`, and `t` is above it.

```dgrm
flowchart LR
  Customer@{ icon: "user", form: circle, label: "Customer" } --> Shop@{ icon: "cart", form: rounded, label: "Shop", pos: t }
```

`Id@{ img: "url" }` makes a node an image. `width` and `height` set its size, and it is 60 square with neither. The picture is stretched to fill that box, and `constraint: on` keeps its own proportions. `label` and `pos` are as for an icon.

```
Logo@{ img: "https://example.com/logo.png", label: "Acme", width: 120, height: 60, constraint: on }
```

## Links

`From --> To` is a link from one node to another. Links chain, so `A --> B --> C` is two links.

A link is a line and the two ends of it. `--` draws a line, `==` a thick line, and `-.-` a dotted line. `>` is an arrowhead, `o` a circle, and `x` a cross, and an end with none of them is plain. At the start of a link the arrowhead is `<`.

```dgrm
flowchart LR
  Web --> Api
  Api ==> Database
  Api -.-> Cache
  Api --o Log
  Api <--> Queue
  Web --- Cdn
```

| Link | Drawn |
|------|-------|
| `-->` | A line with an arrowhead |
| `---` | A line |
| `==>`, `===` | A thick line, with an arrowhead and with none |
| `-.->`, `-.-` | A dotted line, with an arrowhead and with none |
| `--o`, `--x` | A line that ends in a circle, and in a cross |
| `<-->`, `o--o`, `x--x` | A line with the same end at both nodes |
| `~~~` | Nothing. The link still places its nodes |

Any end goes with any line, and the two ends need not match: `<==>`, `==o`, `-.-x`, `o--x`.

An `o` or an `x` straight after a link is that link's end, so `A---oB` is a link with a circle, to `B`. A space before the id keeps it whole: `A --- oB`.

## Link text

A link's text goes after it, between bars, or in the middle of it.

```dgrm
flowchart LR
  Check{In stock?} -->|yes| Ship
  Check -- no --> Refund
  Ship == express ==> Depot
  Ship -. by post .-> Door
```

## Longer links

A link spans one rank: its two nodes sit in rows next to each other in a diagram that flows down, or in columns next to each other in one that flows across. Each further `-`, `=`, or `.` in a link asks for one rank more.

```dgrm
flowchart TD
  Plan --> Build
  Plan ---> Launch
  Plan --> Announce
```

| Ranks | Line | Thick | Dotted | Invisible |
|-------|------|-------|--------|-----------|
| 1 | `-->`, `---` | `==>`, `===` | `-.->`, `-.-` | `~~~` |
| 2 | `--->`, `----` | `===>`, `====` | `-..->`, `-..-` | `~~~~` |
| 3 | `---->`, `-----` | `====>`, `=====` | `-...->`, `-...-` | `~~~~~` |

In a link with text in the middle, the further characters go in its second half: `-- text --->`.

## Several nodes at once

`&` joins nodes that share a link. `A & B --> C` links each of `A` and `B` to `C`, and `A & B --> C & D` links each node on the left to each node on the right.

```dgrm
flowchart TD
  Lint & Test --> Build
  Build --> Staging
```

One node linked to several is drawn as one arrow that branches, and its text is drawn once.

```dgrm
flowchart LR
  Order -->|paid| Pack & Invoice & Email
```

## Link ids and animation

An id and an `@` before a link name the link: `Build deploy@--> Staging`. `id@{ … }`, on a line after the link, then sets its properties.

| Property | Sets |
|----------|------|
| `animate: true` | Dashes on the line, which march along it. `animate: false` takes them off |
| `animation: fast`, `animation: slow` | The same, at that speed. `animate: true` is `slow` |
| `step: n` | A dot that travels the link on step `n` of a cycle. Steps count from 1 |

```dgrm
flowchart LR
  Build deploy@==> Staging
  Staging promote@--> Production
  deploy@{ animate: true }
  promote@{ animation: fast }
```

Steps show a path one link at a time.

```dgrm
flowchart LR
  Browser one@--> Server
  Server two@--> Database
  one@{ step: 1 }
  two@{ step: 2 }
```

Where `&` makes several links of one statement, the id names the last of them.

## Subgraphs

`subgraph` and `end` put a box around the nodes written between them, under a title.

```dgrm
flowchart TD
  Push --> Lint
  subgraph Checks
    Lint --> Test
  end
  Test --> Deploy
```

A subgraph has an id and a title. Written with an id alone, it shows the id.

| Written | Id | Title |
|---------|----|-------|
| `subgraph Checks` | `Checks` | Checks |
| `subgraph Checks [All checks]` | `Checks` | All checks |
| `subgraph "All checks"`, `subgraph All checks` | `subGraph0` | All checks |

A subgraph written with a title of several words is given its id: `subGraph0` for the first of them, `subGraph1` for the next.

A subgraph's id is used as a node's is. A link may start or end on a subgraph, and may cross its border to a node inside it.

```dgrm
flowchart LR
  subgraph Site [Web site]
    Pages --> Assets
  end
  subgraph Api [API]
    Routes --> Handlers
  end
  Site --> Api
  Assets --> Cdn
```

Subgraphs nest to any depth.

```dgrm
flowchart TD
  subgraph Cloud
    subgraph Region [One region]
      Web --> Database[(Database)]
    end
    Cdn --> Web
  end
  User --> Cdn
```

A node belongs to the first subgraph it is written in. Writing it again in another subgraph, or outside every subgraph, does not move it.

`Id@{ view: collapsed }`, on a line after the subgraph, draws it as one node. What it holds is hidden, and a link that crosses its border ends on it. `view: expanded` draws it in full.

```dgrm
flowchart TD
  Push --> Checks --> Deploy
  subgraph Checks [All checks]
    Lint --> Test
  end
  Checks@{ view: collapsed }
```

## Placing nodes

A flowchart works out where its nodes go. `at` in a node's properties puts the node where its author wants it, and then nothing is worked out: every node says where it is. It is for a picture where the position is the point: what sits on what, what is beside what, what stands apart.

```dgrm
flowchart
  App@{ at: 0,0, width: 2 }
  Pages@{ at: 0,1 }
  Router@{ at: 1,1 }
  Logs@{ at: 2,1 }
  App --> Pages
  App --> Router
  style Logs stroke-dasharray:6 4
```

### The grid

`at` is a column and a row, with a comma between them. Both count from 0: columns to the right, rows down.

```dgrm
flowchart
  A@{ at: 0,0 }
  B@{ at: 1,0 }
  C@{ at: 2,1 }
```

Every cell is one size: the smallest that holds the largest node in the cells it covers. Between two cells is a gap, where the links run. So two nodes with the same column line up, and so do two with the same row.

The picture is as large as what is in it. Columns before the first node and rows above it are not drawn, so a flowchart whose nodes start at `3,3` looks as it would if they started at `0,0`.

A column or a row may be a fraction, for a node that sits between two cells.

```dgrm
flowchart
  A@{ at: 0,0 }
  B@{ at: 1,0 }
  C@{ at: 0.5,1 }
```

`at` goes with whatever else a node has: its text and shape in brackets before the `@{`, or `shape` and `label` beside it inside.

```dgrm
flowchart
  Start([Start])@{ at: 0,0 }
  Check{Paid?}@{ at: 1,0 }
  Store@{ shape: cyl, label: "Orders", at: 2,0 }
  Start --> Check --> Store
```

### Size

`width` and `height` say how many cells a node covers, across and down. Each is 1 until it is given, and each may be a fraction. A node fills its cells and the gaps between them, whatever its shape.

```dgrm
flowchart
  Page@{ at: 0,0, width: 3 }
  Nav@{ at: 0,1, height: 2 }
  Article@{ at: 1,1, width: 2, height: 2 }
```

On a placed [image or icon](#icons-and-images), `width` and `height` are cells, as they are on any placed node.

Nothing keeps two nodes out of the same cells. Where they overlap, the one written later is drawn over the other.

### How a node looks

A placed node takes a [shape](#shapes) and [styles](#styling) as any node does. A border, a fill and a shape say what kind of thing a node is, and the `text` shape is words with no box.

```dgrm
flowchart
  Ours@{ at: 0,0 }
  Theirs@{ at: 1,0 }
  Planned@{ at: 2,0 }
  Note@{ shape: text, label: "not built yet", at: 2,1 }
  style Theirs fill:#f3f4f6,stroke:#9ca3af
  style Planned stroke-dasharray:6 4
```

### All or nothing

Placing is all or nothing in each container. When one node written directly in a flowchart has `at`, every node and subgraph written directly in it has `at`, and one without is an error.

A subgraph is a container of its own. What is in it is all placed or all worked out, whichever the flowchart around it is. Placed, its nodes are on a grid of the subgraph's own, which starts inside its box: `0,0` in a subgraph is its first cell, not the flowchart's.

```dgrm
flowchart TD
  Request --> Routing
  subgraph Routing
    Hype@{ at: 0,0 }
    React@{ at: 1,0 }
    Core@{ at: 0,1, width: 2 }
    Hype --> Core
    React --> Core
  end
  Routing --> Page
```

### Placing a subgraph

In a placed flowchart a subgraph has `at` too, given in a statement of its own after the subgraph: `Id@{ at: 1,0 }`. The subgraph is drawn at its own size, as large as what it holds, with its top left corner where its cell's is. `width` and `height` say how many cells it is given room in, so that what is beside it and under it starts clear of it.

```dgrm
flowchart
  App@{ at: 0,0 }
  Logs@{ at: 0,1 }
  subgraph Routing
    Hype@{ at: 0,0 }
    React@{ at: 1,0 }
    Core@{ at: 0,1, width: 2 }
    Hype --> Core
    React --> Core
  end
  Routing@{ at: 1,0, width: 2, height: 2 }
  App --> Hype
```

The subgraph's grid and the flowchart's are two grids, each with cells of its own size, so a node inside a subgraph does not line up with a node outside it.

### Links

Links between placed nodes are written as any links are, with the same [ends](#links), [text](#link-text) and [styles](#styling-links). They are drawn by one rule:

- Two nodes that share a column or a row are linked straight, between the sides that face each other.
- Any other two are linked with one corner: out of a side of the first and into a side of the second. Of the two ways round, it takes the one that crosses no other node.

```dgrm
flowchart
  A@{ at: 0,0 }
  B@{ at: 1,0 }
  C@{ at: 0,1 }
  D@{ at: 2,1 }
  A --> B
  A --> C
  B -->|later| D
```

A link from or to a node inside a subgraph is drawn the same way, across the subgraph's border.

A link is never moved around a node that is in its way, and no two links are kept apart: move a node, or link another pair. A link's text is drawn beside the middle of its longest run and is not moved either, so a long text needs an empty cell between the two nodes, or fewer words.

These change nothing where nodes are placed, because each only tells the layout what to do:

- The flowchart's direction, and a subgraph's.
- A [longer link](#longer-links), which is drawn as a link of one dash is.
- A link that is not drawn, `~~~`.

### What is an error

| Written | Error |
|---------|-------|
| `at` on one node of a container and not on another | Everything in the container is placed, and the error names what has no `at` |
| `at` that is not two numbers from 0 up with a comma between | `at` is a column and a row |
| `width` or `height` that is not a number above 0 | It is how many cells the node covers |

`width` and `height` on a node that is neither placed nor an image or icon are passed over.

### Written out

`toPlaintext` writes a placed node's `at` in its properties, after its text and shape, with `width` and `height` when they are not 1. A placed subgraph's is written as a statement after the subgraphs.

## Direction

A flowchart flows from top to bottom unless it says otherwise. The header takes the direction: `TB` from top to bottom, `BT`, `LR` from left to right, or `RL`. `TD` is read as `TB`.

```dgrm
flowchart LR
  Draft --> Review --> Published
```

A `direction` statement sets it as well. The header also takes `>` for `LR`, `<` for `RL`, `^` for `BT`, and `v` for `TB`.

Inside a subgraph, `direction` sets the flow of that subgraph alone.

```dgrm
flowchart TD
  Push --> Checks
  subgraph Checks
    direction LR
    Lint --> Test --> Build
  end
  Checks --> Deploy
```

A subgraph keeps a direction of its own while no link joins a node inside it to anything outside it. With such a link it flows as the diagram around it does. A link to the subgraph itself, as in the example, is not such a link.

## Text

A node's text, a link's, and a subgraph's title are written the same way. Text with no quotes stays on one line, and ends at the bracket, the bar, or the rest of the link that closes it. In double quotes it may hold any character but a double quote, brackets included, and may run over several lines.

`<br>` or `\n` starts a new line, and an entity code is its character: `#quot;` is a quotation mark, `#35;` a `#`, and `#9829;` a heart.

```dgrm
flowchart LR
  Sum["Total (with tax)"] -->|"#quot;paid#quot;"| Thanks[Thank the<br>customer]
```

Text in quotes and backticks is a markdown string. `**` around words makes them bold, `*` or `_` makes them italic, and a new line in the source is a new line in the drawing.

```dgrm
flowchart LR
  Pack["`Pack the **whole** order`"] -- "`*same* day`" --> Ship["`Hand it
  to the courier`"]
```

## Styling

`classDef` names a set of style declarations, and `class` gives one or more nodes that name. `:::name` after a node, where it is used, does the same. `style` sets declarations on nodes directly. The class named `default` applies to every node.

```dgrm
flowchart LR
  classDef failed fill:#fee,stroke:#c00
  classDef quiet fill:#f3f4f6,stroke:#9ca3af
  Pay --> Paid
  Pay --> Declined:::failed
  class Pay quiet
  style Paid fill:#dcfce7,stroke:#16a34a
```

A declaration is a property and its value, as in CSS. `fill`, `stroke`, `stroke-width`, and `stroke-dasharray` paint the shape, and `color`, `font-size`, `font-weight`, and `font-style` its text.

`classDef a,b` defines two classes at once, and `Id:::a:::b` gives a node both. `class` and `style` may come before the nodes they name.

A subgraph takes `style`, `class`, and `:::` by its id, as a node does. The `default` class is for nodes, and leaves subgraphs as they are.

```dgrm
flowchart TD
  subgraph Checks
    Lint --> Test
  end
  Test --> Deploy
  style Checks fill:#eff6ff,stroke:#3b82f6
```

## Styling links

`linkStyle` sets declarations on links by number. Links are numbered from 0 in the order they are written, and a number past the last link is an error. `linkStyle default` sets declarations on every link.

```dgrm
flowchart LR
  Build --> Test
  Test --> Deploy
  Test --> Report
  linkStyle default stroke:#9ca3af
  linkStyle 1 stroke:#16a34a,stroke-width:3px
  linkStyle 0,2 stroke-dasharray:4 3
```

On a link, `stroke`, `stroke-width`, and `stroke-dasharray` paint the line, and `color` its text.

A link with an id takes `class` and `style` by that id.

```dgrm
flowchart LR
  classDef risky stroke:#c00,stroke-width:2px
  Build ship@--> Production
  Build --> Staging
  class ship risky
```

## Click

`click` gives a node an address to open: `click Id "url"` or `click Id href "url"`. A second string is a tooltip. `_blank`, `_self`, `_parent`, or `_top` at the end says where the address opens.

```dgrm
flowchart LR
  Docs --> Api
  click Docs "https://example.com/docs" "Read the docs"
  click Api href "https://example.com/api" _blank
```

`click Id call name(arguments)` and `click Id name` give a node a callback, and either may end with a tooltip. A drawing runs no script. The callback's name and arguments are carried on the node, in its `data-callback` and `data-callback-args` attributes, for the page to act on.

```dgrm
flowchart LR
  Cart --> Pay
  click Pay call openCheckout(42) "Pay now"
```

`click` names a node, and may come before it. On a subgraph, or on an id that names no node, it is an error.

## Title and accessibility

A title comes from front matter, the block between two `---` lines before the header. `accTitle` and `accDescr` give the drawing a name and a description for a screen reader, and are not drawn.

```dgrm
---
title: Checkout
---
flowchart LR
  accTitle: The steps of a checkout
  accDescr: A customer fills a cart, pays, and gets a receipt.
  Cart --> Pay --> Receipt
```

A description of several lines is written `accDescr {`, its lines, and `}`.

## Comments

A line that starts with `%%` is a comment.

```dgrm
flowchart LR
  %% the happy path
  Cart --> Pay
  Pay --> Done
```

## Statements

| Statement | Meaning |
|-----------|---------|
| `A --> B` | A link from `A` to `B`. Also `---`, `==>`, `-.->`, `--o`, `--x`, `<-->`, and the rest |
| `A -->\|text\| B`, `A -- text --> B` | A link with text |
| `A --> B --> C` | A chain of links |
| `A & B --> C & D` | A link from each node on the left to each on the right |
| `A ---> B` | A link that asks for two ranks |
| `A ~~~ B` | A link that is not drawn |
| `A id@--> B` | A link with an id |
| `id@{ animate: true }` | A link's properties: `animate`, `animation`, `step` |
| `A[Text]` | A node with text. The brackets set its shape |
| `A@{ shape: name, label: "Text" }` | A node with a shape by name |
| `A@{ icon: "name" }`, `A@{ img: "url" }` | An icon, and an image |
| `A@{ at: column,row, width: 2, height: 1 }` | A node, or a subgraph, placed in a grid |
| `subgraph Id [Title]` … `end` | A subgraph |
| `Id@{ view: collapsed }` | A subgraph drawn as one node |
| `direction LR` | The flow: `TB`, `TD`, `BT`, `LR`, `RL` |
| `classDef name property:value,…` | A named set of style declarations |
| `class A,B name` | What takes it: nodes, subgraphs, and links with an id |
| `A:::name` | The same, where the node is used |
| `style A,B property:value,…` | Declarations on any of those directly |
| `linkStyle 0,1 property:value,…` | Declarations on links, by number. Also `linkStyle default` |
| `click A "url" "tooltip" _blank`, `click A href "url"` | An address a node opens |
| `click A call name(arguments)`, `click A name` | A callback on a node |
| `accTitle: text`, `accDescr: text`, `accDescr { … }` | The accessible name and description |
| `%% text` | A comment |

Keywords and directions are written as they are here, capitals included.

## Mermaid

The library reads Mermaid's flowchart syntax, as of Mermaid 12.4.0, and means the same by it. Mermaid's first lines, `graph` and `flowchart-elk`, are read as `flowchart` is. [Mermaid compatibility](../guide/mermaid.md) covers what holds for every type.

It differs on purpose in these places:

- `A --> B & C` is drawn as one arrow that branches, with its text once. Mermaid draws separate arrows.
- `&` separates nodes with or without spaces around it. Mermaid reads `A&B` as one id.
- A bracket whose closer never comes is plain text where that is possible: `A(-5)` is a rounded node and `A[/usr/bin]` a rectangle. Mermaid rejects both.
- `style`, `class`, and `click` may name a node that is written later.
- `at` places a node or a subgraph, which Mermaid has no way to do. `width` and `height` are the library's names for a size, and Mermaid's `w` and `h` are read as the same two.

It follows Mermaid in these:

- A subgraph with no id of its own is numbered as Mermaid numbers it: `subGraph0`, `subGraph1`, and so on. A `subgraph` with nothing after it is numbered too, and shows that id.
- A `class` statement for an id that names nothing is passed over.

These are read and change nothing:

- `flowchart-elk`, which is laid out as any flowchart is.
- A curve: `curve` in a link's properties, and `interpolate` with a curve's name in `linkStyle`.
- A property between bars at the start of a rectangle's text, `A[|name:value|Text]`.
- An icon in text, `fa:fa-user`. There is no icon font to draw it with, and it is left out of the text.

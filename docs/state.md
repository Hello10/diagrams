# State diagram

A state diagram shows the states a thing can be in, and what moves it from one to the next: an order, a document, a connection.

```dgrm
stateDiagram-v2
  [*] --> Draft
  Draft --> Review: submit
  Review --> Draft: changes requested
  Review --> Published: approve
  Published --> [*]
```

## The header

The first line is `stateDiagram-v2`. After it comes one statement to a line. Indentation means nothing, and is there to be read.

## States

A state exists once it is named, wherever that is. Its id is any run of characters other than a space, `:`, `-`, and `{`.

A state shows its id unless it is given other text. `state "Text" as Id` gives it, and so does `Id: Text`. Each further `Id: Text` adds a line under the first.

```dgrm
stateDiagram-v2
  state "Awaiting payment" as Pending
  Pending: Holds stock for an hour
  Paid: Paid in full
  Pending --> Paid
```

## Transitions

`From --> To` is a transition, and the text after a `:` says what causes it. `-->` is the only arrow.

```dgrm
stateDiagram-v2
  Idle --> Running: start
  Running --> Idle: stop
  Running --> Running: tick
```

## Start and end

`[*]` is the start where a transition leaves it and the end where a transition reaches it. It is drawn as a filled dot for a start and a ringed dot for an end. It is not a state, and takes no text.

```dgrm
stateDiagram-v2
  [*] --> Open
  Open --> Closed: close
  Closed --> [*]
```

## Composite states

A state with a body in braces holds states of its own. Inside the body, `[*]` is the start and the end of that state. Composite states nest to any depth.

```dgrm
stateDiagram-v2
  [*] --> Active
  state Active {
    [*] --> Picking
    Picking --> Packing
    Packing --> [*]
  }
  Active --> Shipped
  Shipped --> [*]
```

A transition may cross the border of a composite state, from a state inside it to one outside.

## Concurrency

`--` on a line of its own splits a composite state into regions that run at once. Each region has its own `[*]`.

```dgrm
stateDiagram-v2
  [*] --> Active
  state Active {
    [*] --> Picking
    Picking --> Packing
    Packing --> [*]
    --
    [*] --> Billing
    Billing --> [*]
  }
  Active --> [*]
```

## Choice, fork, and join

`<<choice>>` after a state's name makes it a choice, drawn as a diamond: one way in, and a way out for each outcome.

```dgrm
stateDiagram-v2
  state Check <<choice>>
  [*] --> Check
  Check --> Done: all shipped
  Check --> Active: more to ship
  Active --> Check
  Done --> [*]
```

`<<fork>>` and `<<join>>` make it a bar across the flow, where one path becomes several and several become one.

```dgrm
stateDiagram-v2
  state Split <<fork>>
  state Merge <<join>>
  [*] --> Split
  Split --> Billing
  Split --> Shipping
  Billing --> Merge
  Shipping --> Merge
  Merge --> [*]
```

Each may also be written in double brackets: `state Check [[choice]]`.

## Notes

A note sits beside a state. `note right of Id: text` and `note left of Id: text` are the one-line form. The block form takes lines of text and closes with `end note`.

```dgrm
stateDiagram-v2
  [*] --> Pending
  Pending --> Done
  note right of Pending: Every order starts here
  note left of Done
    Final state.
    All stock released.
  end note
```

In a diagram that flows sideways, a `left of` note is drawn above its state and a `right of` note below it.

## Direction

`direction` sets which way the diagram flows: `TB` from top to bottom, `BT`, `LR` from left to right, or `RL`. `TD` is read as `TB`. A diagram flows from top to bottom unless it says otherwise.

```dgrm
stateDiagram-v2
  direction LR
  [*] --> Draft
  Draft --> Review
  Review --> Published
  Published --> [*]
```

Inside a composite state, `direction` sets the flow of that state alone.

## Styling

`classDef` names a set of style declarations, and `class` gives one or more states that name. `:::name` after a state, where it is used, does the same. `style` sets declarations on states directly. The class named `default` applies to every state.

```dgrm
stateDiagram-v2
  classDef failed fill:#fee,stroke:#c00
  classDef quiet fill:#f3f4f6,stroke:#9ca3af
  [*] --> Pending
  Pending --> Paid
  Pending --> Cancelled:::failed
  class Pending quiet
  style Paid fill:#dcfce7,stroke:#16a34a
```

A state is a dark box with a white name unless it is given a fill. Its name is then coloured to stay readable on that fill.

## Links

`click` makes a state a link: `click Id "url"`, with a second string for a tooltip, or `click Id href "url"`.

```dgrm
stateDiagram-v2
  [*] --> Done
  click Done "https://example.com/orders" "See the orders"
```

## Title and accessibility

A title comes from front matter, the block between two `---` lines before the header. `accTitle` and `accDescr` give the drawing a name and a description for a screen reader, and are not drawn.

```dgrm
---
title: Order lifecycle
---
stateDiagram-v2
  accTitle: The life of an order
  accDescr: An order is pending until it is paid, and then it ships.
  [*] --> Pending
  Pending --> Paid
  Paid --> [*]
```

A description of several lines is written `accDescr {`, its lines, and `}`.

## Text

In a state's text, a transition's, or a note's, `<br>` or `\n` starts a new line, and an entity code is its character: `#quot;` is a quotation mark and `#9829;` a heart.

```dgrm
stateDiagram-v2
  Waiting: Waiting<br>for a reply
  Waiting --> Done: reply #9829;
```

## Comments

`%%` starts a comment that runs to the end of its line. A line that starts with `#` is a comment too.

```dgrm
stateDiagram-v2
  %% the happy path
  [*] --> Open
  Open --> Closed %% nothing else can happen
```

## Statements

| Statement | Meaning |
|-----------|---------|
| `A --> B` | A transition from `A` to `B` |
| `A --> B: text` | A transition, with what causes it |
| `[*] --> A`, `A --> [*]` | The start, and the end |
| `state "Text" as A` | A state that shows `Text` |
| `A: Text` | The same, and each further one a line under it |
| `state A { … }` | A composite state |
| `--` | In a composite state, the line between two regions |
| `state A <<choice>>` | A choice. Also `<<fork>>`, `<<join>>`, and each in `[[ ]]` |
| `note right of A: text` | A note. Also `left of`, and the block form closed by `end note` |
| `direction LR` | The flow: `TB`, `TD`, `BT`, `LR`, `RL` |
| `classDef name property:value,…` | A named set of style declarations |
| `class A,B name` | The states that take it |
| `A:::name` | The same, where the state is used |
| `style A,B property:value,…` | Declarations on states directly |
| `click A "url" "tooltip"`, `click A href "url"` | A link on a state |
| `accTitle: text`, `accDescr: text`, `accDescr { … }` | The accessible name and description |

Keywords are read in any case.

## Mermaid

The library reads Mermaid's state diagram syntax, as of Mermaid 12.4.0, and means the same by it. `stateDiagram` is read as `stateDiagram-v2` is.

It differs on purpose in these places:

- Anything that is not state diagram syntax is an error with a line and a column, and every error is reported. Mermaid stops at the first.
- A line holds one statement. Mermaid reads `a b` as two states, which turns a typo into a box.
- A state id has no `-` in it, so `state a-b` is an error.
- `<<choice>>`, `<<fork>>`, and `<<join>>` take effect wherever they are written, including after the state is first used.
- `classDef`, `class`, and `style` apply inside a composite state. Mermaid ignores them there.
- An id may begin with `click`, `href`, or `default`.
- A comma inside a style value stays with the value, as in `stroke-dasharray: 9,5`. Mermaid needs it written `\,`.

These are read and change nothing:

- `hide empty description` and `scale <n> width`.
- A floating note, `note "text" as N`. It is reported as a warning and not drawn, as in Mermaid.
- `[*]` on a line of its own, and a class on `[*]`. Each is reported as a warning.

The drawing is the library's own. A diagram's layout, and the look of its states, are not Mermaid's.

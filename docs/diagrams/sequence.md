# Sequence

A sequence diagram shows the messages that pass between participants, in the order they are sent: a sign-in, a checkout, a call from one service to another.

```dgrm
sequence
  actor U as User
  participant Web as Web app
  participant Auth as Auth service

  U->>Web: Sign in
  Web->>+Auth: POST /login
  Auth-->>-Web: Token
  alt Token is valid
    Web-->>U: Home page
  else
    Web-->>U: Sign-in failed
  end
  note over Web, Auth: A token lasts an hour
```

## The header

The first line is `sequence`. After it comes one statement to a line. Indentation means nothing, and is there to be read.

A `;` ends a statement as the end of a line does, so one line may hold several, the header's line among them.

```dgrm
sequence
  Client->>Server: ping; Server-->>Client: pong
```

## Participants

A participant is one of the parties that send and receive messages. Each stands at the top of the diagram, over its lifeline: the dashed line that runs down the page, where its messages start and end.

`participant Id` declares a participant drawn as a box, and `actor Id` one drawn as a stick figure. `as` gives it a label, shown in place of its id.

A participant need not be declared. A message or a note that names a new id makes it one. Participants stand from left to right in the order they first appear, so declarations at the top of a diagram set the order.

```dgrm
sequence
  actor C as Customer
  participant Shop
  participant Bank as Payment provider
  C->>Shop: Check out
  Shop->>Bank: Charge the card
  Shop->>Warehouse: Reserve stock
```

A declaration that is a participant's second, or that comes after a message has named the participant, changes nothing unless it gives a label. With a label, it sets the label and the symbol.

## Participant ids

An id may hold spaces, dashes, `=`, digits, and letters of any alphabet.

```dgrm
sequence
  participant Order Service
  participant payment-gateway
  Order Service->>payment-gateway: Charge
  payment-gateway-->>Order Service: Paid
```

These rules bound an id:

- It holds none of `<`, `>`, `:`, `,`, `;`, `#`, `+`, and `@`.
- A dash in it is followed by a digit, or a letter other than `x`. `-x`, `--`, `->`, and `-)` begin arrows.
- It does not begin with a keyword that stands as a word of its own. `End`, `end-user`, and `Note taker` are not ids. `Endpoint` and `Notebook` are.
- An id followed by `as` or `@{` holds no space.
- An id that is a number is written against its arrow, as in `1->>2: text`. A number followed by a space is an error.

The keywords are these:

```
participant  actor  create  destroy  box
loop  opt  alt  else  par  par_over  and  critical  option  break  rect  end
note  over  activate  deactivate  autonumber  off
```

## Participant types

`@{ … }` after the id of a declaration gives the participant a type, and the type is the symbol it is drawn with.

| Type | Drawn as |
|------|----------|
| `participant` | A box |
| `actor` | A stick figure |
| `boundary` | A circle held by a bar at its left |
| `control` | A circle with an arrowhead on its rim |
| `entity` | A circle standing on a line |
| `database` | A cylinder |
| `collections` | Two boxes, one behind the other |
| `queue` | A pipe on its side |

A `participant`, a `collections`, and a `queue` hold their label. Each of the others has its label underneath.

```dgrm
sequence
  participant Form@{ "type": "boundary" }
  participant Checkout@{ "type": "control" }
  participant Order@{ "type": "entity" }
  participant Orders@{ "type": "database" }
  participant Events@{ "type": "queue" }
  participant Workers@{ "type": "collections" }
  Form->>Checkout: Submit
  Checkout->>Order: Create
  Order->>Orders: Save
  Checkout->>Events: Order placed
  Events->>Workers: Deliver
```

The type in `@{ … }` wins over the keyword before the id, and a type that is none of the eight is an error. `"alias"` in it is the label, and an `as` label wins over the alias. The quotes may be left off or written single, and the entries may be one to a line.

```dgrm
sequence
  actor DB@{ "type": "database", "alias": "Orders" }
  participant Q@{
    type: queue
    alias: Jobs
  }
  participant C@{ "type": "control" } as Scheduler
  C->>Q: Enqueue
  Q->>DB: Write
```

## Messages

`From->>To: text` is a message from one participant to another, drawn as a line between their lifelines with its text above the line. The colon is part of every message, and the text after it may be empty. Spaces around the arrow are optional.

A message from a participant to itself is drawn as a line that leaves its lifeline and returns to it.

```dgrm
sequence
  Client->>Server: GET /orders
  Server->>Server: Check the cache
  Server-->>Client: 200 OK
```

The text runs to the end of the statement, whatever it holds: quotation marks, colons, brackets, arrows. [Text](sequence.md#text) covers line breaks and entity codes.

## Arrows

The arrow of a message sets its line and its arrowheads. Each arrow is written with `-` for a solid line or `--` for a dotted one.

| Solid | Dotted | Drawn as |
|-------|--------|----------|
| `->` | `-->` | A line with no arrowhead |
| `->>` | `-->>` | A line with an arrowhead |
| `<<->>` | `<<-->>` | A line with an arrowhead at both ends |
| `-x` | `--x` | A line with a cross at its end |
| `-)` | `--)` | A line with an open arrowhead, for an asynchronous message |
| `-\|\` | `--\|\` | A top half arrowhead |
| `-\|/` | `--\|/` | A bottom half arrowhead |
| `/\|-` | `/\|--` | A top half arrowhead, at the sender |
| `\\|-` | `\\|--` | A bottom half arrowhead, at the sender |
| `-\\` | `--\\` | A top stick arrowhead |
| `-//` | `--//` | A bottom stick arrowhead |
| `//-` | `//--` | A top stick arrowhead, at the sender |
| `\\-` | `\\--` | A bottom stick arrowhead, at the sender |

```dgrm
sequence
  participant A as Client
  participant B as Server
  A->B: no arrowhead
  A-->B: dotted
  A->>B: arrowhead
  B-->>A: dotted, with an arrowhead
  A<<->>B: both ends
  A-xB: cross
  A-)B: open arrowhead
```

A half arrowhead is the half of an arrowhead that lies above the line, or below it. A stick arrowhead is one stroke of an open arrowhead.

```dgrm
sequence
  participant A as Client
  participant B as Server
  A-|\B: top half
  A-|/B: bottom half
  A/|-B: top half, at the sender
  A\|-B: bottom half, at the sender
  A-\\B: top stick
  A-//B: bottom stick
  A//-B: top stick, at the sender
  A\\-B: bottom stick, at the sender
```

Half and stick arrowheads turn with their line. On a message drawn from right to left, a top arrowhead sits below the line.

The `x` of `-x` and `--x` may be a capital.

## Activations

An activation is the stretch of a lifeline over which a participant is at work, drawn as a narrow bar on the lifeline. `activate Id` starts one at the message before it, and `deactivate Id` ends one at the message before it.

```dgrm
sequence
  Client->>Worker: Submit a job
  activate Worker
  Worker->>Store: Save the result
  Worker-->>Client: Done
  deactivate Worker
```

`+` after an arrow activates the receiver of that message. `-` after an arrow ends an activation of its sender.

```dgrm
sequence
  Client->>+Server: Request
  Server->>+DB: Query
  DB-->>-Server: Rows
  Server-->>-Client: Response
```

Activations stack. A participant activated twice has two bars side by side, and each `deactivate` or `-` ends the latest. An activation that is never ended runs to the foot of its lifeline. Deactivating a participant that is not active is an error.

## Notes

A note is a box of text beside a lifeline or over it. `note right of Id: text` and `note left of Id: text` put it beside the lifeline of one participant. `note over Id: text` centres it on a lifeline, and `note over A, B: text` spans the two.

```dgrm
sequence
  Client->>Server: Request
  note right of Server: Checks the session
  Server-->>Client: Response
  note left of Client: Renders the page
  note over Client, Server: Both keep a log
```

A note takes its place among the messages, in the order the statements are written. It makes a participant of any new id it names.

## Blocks

A block holds the statements from its first line to its `end`. It is drawn as a dashed frame around what it holds, with its keyword in a tag at the top left and its label beside the tag. The label is the text after the keyword, and may be left out.

Blocks nest to any depth. A block with no `end` is an error, and so is an `end` with no block.

```dgrm
sequence
  loop Every minute
    Monitor->>API: Health check
    opt API is slow
      Monitor->>Pager: Alert
    end
  end
```

## Loops

`loop` holds messages that repeat. Its label says how often, or until when.

```dgrm
sequence
  Client->>Server: Open a connection
  loop Every 30 seconds
    Client->>Server: Heartbeat
    Server-->>Client: Ack
  end
```

## Optional steps

`opt` holds messages that are sent only when its label holds.

```dgrm
sequence
  Shop->>Bank: Charge the card
  Bank-->>Shop: Paid
  opt Customer asked for a receipt
    Shop->>Mail: Send the receipt
  end
```

## Alternatives

`alt` holds one path, and each `else` after it another: one of them is taken. Each `else` starts a branch with a label of its own, divided from the branch above by a dashed line.

```dgrm
sequence
  Client->>API: GET /orders/42
  alt Order found
    API-->>Client: 200 OK
  else Order missing
    API-->>Client: 404 Not Found
  else
    API-->>Client: 500 Server Error
  end
```

`else` outside an `alt` is an error.

## Parallel messages

`par` holds messages that are sent at the same time. Each `and` starts a further branch.

```dgrm
sequence
  Shop->>Orders: Place the order
  par Tell the customer
    Orders->>Mail: Send a confirmation
  and Tell the warehouse
    Orders->>Warehouse: Reserve stock
  end
```

`par_over` is read as `par` is, and drawn the same. `and` outside a `par` is an error.

## Critical regions

`critical` holds what must happen. Each `option` after it holds what is done in one circumstance that stops it. A `critical` block may have no options.

```dgrm
sequence
  critical Connect to the database
    Service-->DB: Connect
  option Network timeout
    Service->>Service: Log the timeout
  option Credentials rejected
    Service->>Service: Log the rejection
  end
```

`option` outside a `critical` is an error.

## Breaks

`break` holds what happens when the sequence stops early. Its label says what stops it.

```dgrm
sequence
  Client->>API: Place an order
  API->>Stock: Reserve
  break Out of stock
    API-->>Client: Sorry, sold out
  end
  API-->>Client: Order placed
```

## Coloured regions

`rect` fills the region behind its statements with a colour. It has no frame, tag, or label. The colour follows the keyword: a colour name, or `rgb()`, `rgba()`, `hsl()`, or `hsla()`. A `rect` with no colour takes a pale fill.

```dgrm
sequence
  Client->>API: Request
  rect rgb(235, 245, 255)
    API->>DB: Query
    DB-->>API: Rows
  end
  API-->>Client: Response
```

A `rect` inside another is drawn over it. A `#` starts a comment, so a hex colour is written as `rgb()` here.

## Boxes

`box` groups participants. The participants declared between `box` and `end` are drawn on one panel, which runs the height of the diagram behind them, with the title of the box at its top.

The line is `box`, then a colour, then a title, and either may be left out. The colour is written as it is for a [`rect`](sequence.md#coloured-regions). A colour with no transparency of its own is laid on as a tint, at 20% opacity, and an `rgba()` or `hsla()` colour is used as written. A box with no colour has a border and no fill.

```dgrm
sequence
  box rgb(200, 220, 255) Front end
    actor U as User
    participant Web
  end
  box Back end
    participant API
    participant DB
  end
  U->>Web: Place an order
  Web->>API: POST /orders
  API->>DB: Insert
```

A first word that is a colour name is read as the colour. A title that begins with one follows `transparent`, which is no fill: `box transparent Aqua team`.

A box holds `participant` and `actor` declarations, and nothing else. A participant belongs to one box. A box may declare again a participant declared before it, which puts that participant in the box.

## Creating and destroying participants

`create participant Id`, or `create actor Id`, declares a participant that comes into being part of the way down. It takes `as` and `@{ … }` as any declaration does. The next message is the one that creates it: a message sent to it. Its symbol is drawn at the end of that message, and its lifeline starts there. The id is one not yet in use.

`destroy Id` ends a participant. The next message is one to it or from it, and its lifeline ends at that message in a cross. A destroyed participant is not drawn again at the foot of the diagram.

```dgrm
sequence
  API->>Queue: Enqueue a job
  create participant W as Worker
  Queue->>W: Start
  W-->>Queue: Done
  destroy W
  Queue-xW: Stop
  Queue-->>API: Finished
```

## Central connections

`()` beside an arrow puts that end of the message on a dot drawn on the lifeline. `A->>()B` puts the dot at the receiver, `A()->>B` at the sender, and `A()->>()B` at both.

```dgrm
sequence
  Client->>()Bus: Publish
  Bus()->>Worker: Deliver
  Worker()->>()Bus: Acknowledge
```

A message with `()` takes no `+` or `-`.

## Numbering

`autonumber` numbers the messages. From there on, each message shows its number in a circle on the sender's lifeline.

```dgrm
sequence
  autonumber
  Client->>API: Request
  API->>DB: Query
  DB-->>API: Rows
  API-->>Client: Response
```

`autonumber 10 5` starts at 10 and goes up by 5. The step is 1 when only the start is given. Each number may have up to two decimals, as in `autonumber 1.1 .1`.

`autonumber off` hides the numbers, and `autonumber` shows them again. The count goes on while the numbers are hidden. It starts at the first message of the diagram, so an `autonumber` written part of the way down shows each message its place in the whole.

```dgrm
sequence
  autonumber 10 5
  Client->>API: Request
  autonumber off
  API->>API: Validate
  autonumber
  API-->>Client: Response
```

## Wrapping

A message is drawn on one line, and a long one moves its lifelines apart. `wrap:` before the text breaks it into lines that fit between the lifelines instead. `wrap:` before the text of a note keeps the note narrow in the same way.

```dgrm
sequence
  Client->>API: wrap: A request with a long explanation of everything that it asks the API to do
  note right of API: wrap: A note with more to say than fits on one short line
  API-->>Client: OK
```

`%%{wrap}%%`, anywhere in the diagram, wraps every message and note. `nowrap:` before a text keeps that one on one line.

```dgrm
sequence
  %%{wrap}%%
  Client->>API: A request with a long explanation of everything that it asks the API to do
  API-->>Client: nowrap: A long reply that stays on one line all the same
```

The `wrap` setting of an `init` directive does what `%%{wrap}%%` does: `%%{init: {"wrap": true}}%%`.

## Participants at the foot

Each participant is drawn again at the foot of its lifeline. The `mirrorActors` setting of an `init` directive turns that off.

```dgrm
%%{init: {"sequence": {"mirrorActors": false}}}%%
sequence
  Client->>Server: Request
  Server-->>Client: Response
```

## Links and properties

Four statements give a participant data of its own. None is drawn. `parse` returns each with its participant, and `toPlaintext` writes it back.

- `link Id: Label @ URL` adds one link, a label and its URL.
- `links Id: {…}` adds several, as a JSON object of labels and URLs.
- `properties Id: {…}` adds properties, as a JSON object.
- `details Id: text` gives it one line of text.

```dgrm
sequence
  participant API
  link API: Dashboard @ https://example.com/dashboard
  links API: {"Logs": "https://example.com/logs", "Source": "https://example.com/source"}
  properties API: {"owner": "platform", "tier": 1}
  details API: api-card
  Client->>API: Request
```

## Title and accessibility

`title Text`, or `title: Text`, names the diagram, and the title is drawn above it. A title also comes from front matter, the block between two `---` lines before the header. A `title` statement wins over the front matter.

`accTitle` and `accDescr` give the drawing a name and a description for a screen reader, and are not drawn.

```dgrm
sequence
  title Placing an order
  accTitle: How an order is placed
  accDescr: The shop charges the card, then confirms the order.
  Shop->>Bank: Charge the card
  Bank-->>Shop: Paid
```

A description of several lines is written `accDescr {`, its lines, and `}`.

## Text

In the text of a message or a note, and in a participant's label, `<br>` starts a new line. It may be written `<br/>` or `<br />`. An entity code is its character: `#quot;` is a quotation mark and `#9829;` a heart.

`#` starts a comment and `;` ends a statement, so in text they are written as their codes, `#35;` and `#59;`.

```dgrm
sequence
  participant API as Orders<br/>API
  Client->>API: Cancel order #35;42
  API-->>Client: Cancelled#59; refund to follow
  note over API: Refunds take<br/>three days #9829;
```

`\n` is not a line break. It is drawn as the two characters it is.

The label of a block, the title of a box, and the title of the diagram are one line each. A `<br>` in one is a space.

## Comments

A line that starts with `%%` is a comment. `#` starts a comment wherever it is written, and the comment runs to the end of the line.

```dgrm
sequence
  %% the happy path
  Client->>API: Request   # the body is JSON
  API-->>Client: Response
```

## Statements

| Statement | Meaning |
|-----------|---------|
| `participant A` | A participant, drawn as a box |
| `actor A` | A participant, drawn as a stick figure |
| `participant A as Text` | A participant that shows `Text` |
| `participant A@{ "type": "queue" }` | A participant of a type. Also `"alias"`, its label |
| `A->>B: text` | A message from `A` to `B`. [Arrows](sequence.md#arrows) lists every arrow |
| `A->>+B: text` | A message that activates `B` |
| `B-->>-A: text` | A message that ends an activation of `B` |
| `A()->>()B: text` | A message with a central connection at either end, or both |
| `activate A`, `deactivate A` | The start and the end of an activation |
| `note left of A: text`, `note right of A: text` | A note beside a lifeline |
| `note over A: text`, `note over A, B: text` | A note over one lifeline, or two |
| `loop text … end` | Messages that repeat |
| `opt text … end` | Messages sent only when the label holds |
| `alt text … else text … end` | Alternative paths |
| `par text … and text … end` | Messages sent at the same time. Also `par_over` |
| `critical text … option text … end` | What must happen, and what is done when it cannot |
| `break text … end` | What happens when the sequence stops early |
| `rect colour … end` | A coloured region |
| `box colour Title … end` | A group of participants |
| `create participant A`, `create actor A` | A participant created by the next message, sent to it |
| `destroy A` | A participant ended by the next message to or from it |
| `autonumber`, `autonumber 10 5`, `autonumber off` | Numbered messages, with a start and a step, and hidden |
| `A->>B: wrap: text`, `nowrap:` | Text that wraps, and text that does not |
| `%%{wrap}%%` | Every message and note wraps |
| `%%{init: {"sequence": {"mirrorActors": false}}}%%` | No participants at the foot |
| `link A: Label @ URL`, `links A: {…}` | Links on a participant |
| `properties A: {…}`, `details A: text` | Properties and details on a participant |
| `title Text`, `title: Text` | The title |
| `accTitle: text`, `accDescr: text`, `accDescr { … }` | The accessible name and description |

Keywords are read in any case. The header is not: it is `sequence`, in lowercase.

## Mermaid

The library reads Mermaid's sequence diagram syntax, as of Mermaid 12.4.0, and means the same by it. Mermaid's first line, `sequenceDiagram`, is read as `sequence` is. [Mermaid compatibility](../guide/mermaid.md) covers what holds for every type.

It differs on purpose in these places:

- A `box` colour with no transparency of its own is laid on at 20% opacity, so the title and the messages stay legible. Mermaid fills the box solid.
- A destroyed participant's lifeline ends in a cross, and the participant is not drawn again there. Mermaid draws its symbol at that point as well.

These are read and change nothing in the drawing:

- `link`, `links`, `properties`, and `details`. Mermaid shows them as a pop-up, and reads `details` as the id of an element of the page.
- `par_over` in place of `par`. Mermaid 12 draws the two alike as well.
- `wrap:` and `nowrap:` before a participant's label or a block's label. Only messages and notes wrap.
- The settings of an `init` directive other than `wrap`, `sequence.wrap`, `sequence.mirrorActors`, and `themeVariables`.

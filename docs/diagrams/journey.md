# Journey

A journey shows the tasks a person goes through to get something done, how each one goes for them, and who takes part in it.

```dgrm
journey
  title Seeing a band
  section Find a gig
    Search for the band: 5: Fan
    Compare dates: 3: Fan, Guest
  section Buy tickets
    Choose seats: 4: Fan
    Pay: 1: Fan, Bank
  section At the venue
    Queue at the door: 2: Fan, Guest, Door staff
    Watch the band: 5: Fan, Guest
```

## The header

The first line is `journey`, in lower case. After it comes one statement to a line. Indentation means nothing, and is there to be read.

## Tasks

A task is one line: its name, its score, and its actors, with a `:` between them. It is drawn as a box that holds its name. Tasks are drawn in a row, in the order they are written, and every box is the same size.

```dgrm
journey
  Make tea: 5: Me
  Go upstairs: 3: Me
  Do work: 1: Me, Cat
```

Spaces around a `:` or a `,` are no part of what it divides. A long name wraps inside its box.

## Scores

A score says how the task goes for the people in it, from 1 for the worst to 5 for the best. It is a whole number or one with decimals, such as `4.5`.

```dgrm
journey
  Find the form: 2
  Fill it in: 1
  Send it: 3.5
  Get the answer: 5
```

Under the tasks is a scale, with 5 at the top and 1 at the bottom. Each task has a face on the scale under its box. The score shows three ways: in how high the face stands, in its mouth, which turns up above 3, is flat at 3, and turns down below 3, and in the number written under it. One line runs through every face in order, across the sections.

## Actors

The names after the second `:` are the people who take part in the task, with commas between them. An actor exists once a task names it. A task may name nobody, with the second `:` or without it.

```dgrm
journey
  Book a table: 4: Guest
  Order: 3: Guest, Waiter
  Cook: 4: Chef
  Eat: 5: Guest
  Close up: 2
```

Each actor has a colour. A task holds a dot for each of its actors, in the order they are written, and the dot carries the actor's initial, with the full name as its tooltip. A legend above the tasks gives every actor's dot and name, with the names in sorted order.

## Sections

`section Name` starts a section. The tasks under it, up to the next `section`, are in it. Sections are drawn side by side in the order they are written, each a frame with its name across the top.

```dgrm
journey
  section Morning
    Wake up: 2: Me
    Make coffee: 4: Me
  section Evening
    Cook dinner: 3: Me, Partner
    Watch a film: 5: Me, Partner
```

Tasks written before the first `section` stand in a frame with no name, which comes first. A section may have no tasks, and still has its frame.

```dgrm
journey
  Hear a song on the radio: 4: Fan
  section Find a gig
    Search for the band: 5: Fan
  section Go
```

## Title and accessibility

`title` gives the journey a title, which is the rest of its line and is drawn above the diagram. A title may also come from front matter, the block between two `---` lines before the header. A `title` statement replaces a front matter title, and a later `title` an earlier one.

`accTitle` and `accDescr` give the drawing a name and a description for a screen reader, and are not drawn.

```dgrm
journey
  title A night out
  accTitle: A night out, from finding the gig to getting home
  accDescr: Three tasks, each with a score from 1 to 5.
  Find a gig: 4: Fan
  Watch the band: 5: Fan, Guest
  Find the way home: 2: Fan, Guest
```

A description of several lines is written `accDescr {`, its lines, and `}`.

## Text

In a task's name and a section's name, `<br>` starts a new line. In a title and an actor's name it reads as a space. `\n` is the two characters it is.

An entity code is its character: `#quot;` is a quotation mark and `#9829;` a heart. Some characters mean something to a journey, and are written as entity codes where they are text:

| Character | Written | Because |
|-----------|---------|---------|
| `:` | `#58;` | It divides a task, and ends a section's name |
| `,` in an actor's name | `#44;` | It divides the actors |
| `#` | `#35;` | It starts a [comment](#comments) |
| `;` | `#59;` | Outside `accTitle` and `accDescr`, it is an error |

```dgrm
journey
  section Checkout #35;2
    Pick a night<br>that suits everyone: 2: Fan, Guest
    Pay #40;card declined once#41;: 1: Fan, Bank
    Ask for help #58; no answer: 1: Fan, Smith#44; J
```

A title takes the rest of its line, so a `:` in a title is text.

A line that starts with `title` or `section` and a space is that statement, and a line cannot start with the word `journey`. A task whose name starts with one of those words has its first letter written as an entity code: `#116;itle deed: 3` is a task named `title deed`.

## Comments

A `#` starts a comment that runs to the end of its line, unless it starts an entity code. It may follow a statement or stand on a line of its own. A line that starts with `%%` is a comment too.

```dgrm
journey
  %% the happy path
  # nothing goes wrong here
  section Order
    Choose a meal: 4: Guest   # the menu has no pictures
    Pay: 3: Guest, Waiter
```

After a statement's text, `%%` is part of the text. The text of `accTitle` and `accDescr` runs to the end of its line, a `#` included.

## Statements

| Statement | Meaning |
|-----------|---------|
| `Name: score` | A task that names nobody |
| `Name: score: Actor, Actor` | A task, and who takes part in it |
| `section Name` | A section, which holds the tasks under it |
| `title Text` | The title |
| `accTitle: text`, `accDescr: text`, `accDescr { … }` | The accessible name and description |
| `# text` | A comment, on its own line or after a statement |
| `%% text` | A comment, on its own line |

`title`, `section`, `accTitle`, and `accDescr` are read in any case.

## What is an error

Each of these is reported with its line and column, and the rest of the journey is still read and drawn.

| Written | Error |
|---------|-------|
| A line of text with no `:` after it | A task is written name: score: actors |
| A score that is not a number | A score is a number from 1 to 5 |
| A score below 1 or above 5 | The score is outside 1 to 5 |
| A third `:` on a task | A task is a name, a score, and actors |
| An actor with no name, as in `Pay: 3: Fan,` | Expected an actor name |
| `title` or `section` with nothing after it | Expected text after it |
| A `:` in a section's name | A section name cannot hold `:` |
| A `;` in a statement | A `;` ends nothing in a journey |
| `journey` at the start of a statement | It starts the diagram, and cannot start a statement or a task name |

## Mermaid

The library reads Mermaid's user journey syntax, as of Mermaid 12.4.0, and means the same by it. `journey` is Mermaid's first line as well, and a statement may follow it on its line. [Mermaid compatibility](../guide/mermaid.md) covers what holds for every type.

It differs in these places:

- A score outside 1 to 5 is an error. Mermaid takes any number and draws the face off the scale.
- A score is digits, with a decimal part or without. Mermaid also takes what JavaScript reads as a number, such as `1e0`, `0x5`, and `+5`.
- A third `:` on a task is an error. Mermaid reads the task and drops what follows the third colon.
- An actor with no name, as in `Pay: 3: Fan,`, is an error. Mermaid makes it an actor with no name.
- `title` with no text after it is an error. Mermaid takes the next line as the title.
- A section with no tasks is drawn. Mermaid draws a section only where a task is in it, and draws two neighbouring sections of one name as one.
- `<br>` in a title or an actor's name reads as a space. Mermaid draws the four characters.
- A line runs through the faces. Mermaid draws none.
- Sections are told apart by their frames and names. Mermaid fills each section and its tasks with a colour.

These are read and change nothing:

- The `journey` settings of front matter `config` and of an `init` directive: the sizes, `actorColours`, `sectionFills`, `sectionColours`, and `maxLabelWidth`.

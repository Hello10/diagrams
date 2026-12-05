# Overview

One small diagram of each type. A heading leads to the type's page, and each example opens in the playground.

## [Flowchart](flowchart.md)

The steps of a process and the decisions between them.

```dgrm
flowchart LR
  Cart --> Paid{Paid?}
  Paid -->|yes| Ship
  Paid -->|no| Cart
```

## [Sequence](sequence.md)

The messages that pass between participants, in order.

```dgrm
sequence
  Web->>API: POST /orders
  API->>Store: save the order
  API-->>Web: 201 Created
```

## [State](state.md)

The states of a thing and what moves it between them.

```dgrm
state
  [*] --> Draft
  Draft --> Published: approve
  Published --> [*]
```

## [Class](class.md)

Types, their members, and how they relate.

```dgrm
class
  Animal <|-- Dog
  class Animal {
    +String name
    +speak()
  }
```

## [Journey](journey.md)

The tasks a person goes through and how each one goes.

```dgrm
journey
  section Order
    Choose a meal: 4: Guest
    Pay: 2: Guest, Waiter
```

## [XY Chart](xychart.md)

Values as bars and lines over two axes.

```dgrm
xychart
  x-axis [Jan, Feb, Mar]
  bar [12, 18, 15]
  line [10, 14, 19]
```

## [Sankey](sankey.md)

Where a quantity goes.

```dgrm
sankey
Pay,Rent,1200
Pay,Food,500
Pay,Savings,300
```

## [Git Graph](gitgraph.md)

Commits, branches, and merges.

```dgrm
gitgraph
  commit
  branch feature
  commit
  checkout main
  merge feature
```

## [UI](ui.md)

An app's screens, what they show, and what a person can do in them.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Button

  screen Home route=/
    Stack
      Heading "Notes"
      Button "New note"
    end
  end
end
```

## [Story](story.md)

A user story and its scenarios.

```dgrm
story
persona: Visitor
action: sign up
benefit: start within a minute

scenario: Sign up
  given: a person with no account
  when: they sign up
  then: an account exists
```

## [File Tree](filetree.md)

The files and directories of a project.

```dgrm
filetree
src/
  index.ts   # what the package exports
  api.ts     # parse, render, toPlaintext
docs/
  index.md
README.md
```

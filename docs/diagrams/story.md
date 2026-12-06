# Story

A story shows a user story and its scenarios: who it is for, what they do, and what they get, then each scenario as what is given, what happens, and what follows.

```dgrm
story
persona: Visitor
action: sign up and create a first project
benefit: start using it within a minute

scenario: From sign-up to first project
  given: a person who does NOT have an account
  when: they enter an email and a password, then (press Enter OR click &&app(SignUp #submit))
  then: an account exists that is NOT confirmed AND a confirmation link is sent
  emits: account.created(account)
  when: they open the link
  then: the account is confirmed AND they are on &&app(Dashboard)
  emits: account.confirmed(account)

scenario: @manual Welcome email reads well
  given: an account that is confirmed
  when: the welcome email arrives
  then: it names the person AND it links to &&docs(GettingStarted)@now
```

## The header

The first line is `story`, alone on its line. The fields start on the next line.

## Fields

A story is a list of fields, one to a line. A field is a keyword, a colon, and its text.

| Field | Says |
|-------|------|
| `persona:` | Who the story is for |
| `action:` | What they do |
| `benefit:` | What they get |
| `scenario:` | The name of a scenario. The fields after it are that scenario's |
| `given:` | What holds before anything happens |
| `when:` | What happens |
| `then:` | What holds once it has |
| `emits:` | An event that happens at the `then:` before it |

Keywords are lowercase. Indentation means nothing, and is there to be read.

A line that starts with no keyword carries on the text of the field before it, so a long text runs over as many lines as it needs. `scenario:` and `emits:` take one line each.

```dgrm
story
persona: Visitor
action: sign up with an email address and a password,
  and create a first project
benefit: start using it within a minute
```

## Persona, action, and benefit

`persona:` is who the story is for, `action:` is what they do, and `benefit:` is what they get. A story has each of them once, before its first scenario.

The three are drawn as a band across the top, each over the column it leads to: the persona over what is given, the action over what happens, and the benefit over what follows.

```dgrm
story
persona: Project owner
action: archive a project that is finished
benefit: keep the dashboard to live work
```

Their text is words and references. `AND`, `OR`, `NOT`, and parens are words in it.

## Scenarios

`scenario:` and a name start a scenario. The fields after it belong to it, up to the next `scenario:`. A story has any number of scenarios, and no two have the same name.

A tag before the name says how the scenario is verified: `@automated`, by a test, or `@manual`, by a person. A scenario with no tag is automated.

```dgrm
story
persona: Visitor
action: sign up
benefit: start using it within a minute

scenario: Sign up
  given: a person with no account
  when: they sign up
  then: an account exists

scenario: @manual Welcome email reads well
  given: an account
  when: the welcome email arrives
  then: it names the person
```

Each scenario is drawn under its name, with its verification at the right.

## Given, when, and then

A scenario is one `given:`, then one or more pairs of `when:` and `then:`. These are its steps.

Each step is drawn as a box with its name across the top. Given, when, and then are three columns, the same for every scenario, so each can be read down the page. An arrow leads from each step to the next.

```dgrm
story
persona: Visitor
action: confirm an account
benefit: sign in

scenario: Confirm
  given: an account that has a confirmation link
  when: the person opens the link
  then: the account is confirmed
```

A `when:` and the `then:` after it are an act. A scenario with several acts has them in order, each starting from where the one before it ended. A further act is drawn below the last, with an arrow from the `then:` before it to its `when:`.

```dgrm
story
persona: Visitor
action: sign up and create a first project
benefit: start using it within a minute

scenario: From sign-up to first project
  given: a person with no account
  when: they sign up
  then: a confirmation link is sent
  when: they open the link
  then: the account is confirmed
  when: they name a project
  then: the project exists
```

## Events

`emits:` after a `then:` names an event that happens at it. An event is a name, and in parens after it the fields it carries: `account.created(account, at)`. An event with no fields is its name alone. A name or a field is letters, digits, `_`, `.`, and `-`.

A `then:` takes any number of events, each in an `emits:` of its own. They are drawn at the foot of its box, under a rule.

```dgrm
story
persona: Visitor
action: sign up
benefit: start using it within a minute

scenario: Sign up
  given: a person with no account
  when: they sign up
  then: an account exists
  emits: account.created(account, at)
  emits: email.queued(account, template)
  emits: signup.finished
```

## AND, OR, and NOT

A step's text holds logic. `AND` joins conditions that all hold, `OR` joins alternatives, and `NOT` says that what follows it does not hold.

```dgrm
story
persona: Visitor
action: confirm an account
benefit: sign in

scenario: Confirm
  given: an account that is NOT confirmed AND a confirmation link
  when: the person opens the link OR enters its code
  then: the account is confirmed AND they are signed in
```

Conditions joined by `AND` are drawn one under the other, with `AND` on a rule between them. Alternatives joined by `OR` are drawn the same way, on a dashed rule. `NOT` is drawn as a badge where it is written.

`NOT` binds first, then `AND`, then `OR`: `a AND b OR c AND d` is two alternatives of two conditions each. Parens group. A group may stand as a condition, or sit in the text of one, as in `a person who is (an admin OR an owner)`. Groups nest.

```dgrm
story
persona: Project owner
action: archive a project that is finished
benefit: keep the dashboard to live work

scenario: Archive
  given: a person who is (an admin OR an owner) AND NOT (the project is archived OR the project is locked)
  when: they press Delete AND confirm OR they click Archive
  then: the project is archived
```

A group is drawn in a frame of its own inside its condition. An alternative that is several conditions joined by `AND` is framed the same way.

Only the capitals are operators: `and`, `or`, and `not` are words. An operator stands on its own, so `OR,` is text, and is reported as a warning.

Parens around text that holds no `AND` or `OR` are text, as in `a list (if any) of items`. Either way, a paren in a step is one of a pair, and one with no partner is an error.

## Quoted text

Text in double quotes or in a code span is text whatever it holds: `AND`, `OR`, `NOT`, or a paren with no partner. The quotes are drawn with it. A quote closes on the line it opens on.

```dgrm
story
persona: Listener
action: search for bands by what they play
benefit: find a band to see

scenario: Search with operators
  given: a person on the search page
  when: they type "drums AND (bass OR guitar)" AND press Enter
  then: the results match `drums AND (bass OR guitar)`
```

## How many times a scenario runs

An `OR` in a `given:` or a `when:` is a branch. The scenario's test runs once for every combination of the alternatives in its `given:` and in each `when:`.

```dgrm
story
persona: Project owner
action: archive a project that is finished
benefit: keep the dashboard to live work

scenario: Archive
  given: a person who is (an admin OR an owner)
  when: they press Delete OR click Archive
  then: the project is archived OR an error says why it is not
```

This scenario runs four times: two people, each archiving two ways. The number is drawn beside the verification when it is more than one, as `automated · 4 runs`.

- Alternatives add, and conditions joined by `AND` multiply.
- The `given:` and every `when:` of a scenario multiply.
- An `OR` in a `then:` is one check, which passes when either outcome holds.
- A group that `NOT` applies to is one state: none of its alternatives.

`storyRuns(scenario)`, which the library exports, is this number for a scenario of a story that has been read.

## References

A reference names something that is defined outside the story. `&type(id)` names an entity: `&persona(visitor)`, `&feature(projects.create)`. `&&interface(element)` names an element of an interface's definition: `&&app(Dashboard)`, or with a handle, `&&app(SignUp #submit)`.

```dgrm
story
persona: &persona(visitor)
action: sign up and create a first project
benefit: start using it within a minute

scenario: First project
  given: a person on &&app(Dashboard)
  when: they name a project at &&app(Dashboard #new-project)
  then: &feature(projects.create) runs AND they are on &&app(Project)
```

A type or an interface is a name: a letter, then letters, digits, `_`, and `-`. What is in the parens is written as its definition writes it, and may hold spaces and parens of its own, as in `&&api(Mutation.create(input))`. A reference starts a word, closes on the line it opens on, and may have punctuation against its end.

A reference is read in a persona, an action, a benefit, and a step. A scenario's name and an event hold none.

A reference is drawn as a chip that names both of its parts: `app · SignUp #submit`. A chip stays on one line, and its column widens to fit it.

## Qualifiers

A qualifier against the closing paren says which version of the thing is meant: `@now`, `@next`, or a version number, written `@2` or `@1.4.0`. It is drawn in the chip.

```dgrm
story
persona: &persona(developer)
action: search projects through the API
benefit: build on what the app knows

scenario: Search
  given: a key for &feature(api.search)@2
  when: the API receives &&api(Query.search(text))@next
  then: the matches are returned as &&docs(SearchResults)@now describes
```

Like a reference, a qualifier may have punctuation against its end.

## Links

A story says what a reference names, and whoever shows the drawing says where that lives. `render` takes a `link` option, a function from what a drawn thing is to its address. A reference, a scenario's name, or an event that is given an address is drawn as a link to it. [API](../guide/api.md#render) lists what `link` is asked about.

## Title

A title comes from front matter, the block between two `---` lines before the header.

```dgrm
---
title: Signing up
---
story
persona: Visitor
action: sign up
benefit: start using it within a minute
```

## Comments and blank lines

A line that starts with `%%` is a comment. A comment or a blank line may come anywhere, and neither changes the story. A `%%` after a field's text is part of the text.

```dgrm
story
persona: Visitor
action: sign up
benefit: start using it within a minute

%% the path most people take
scenario: Sign up
  given: a person with no account

  when: they sign up
  %% the link is checked in a scenario of its own
  then: an account exists
```

## What is an error

Each of these is reported with its line and column, and the rest of the story is still read and drawn. A scenario with an error in its steps is left out of the drawing.

| Written | Error |
|---------|-------|
| Text after `story` on its line | The fields start on the next line |
| A story with no `persona:`, `action:`, or `benefit:` | A story needs all three |
| One of the three a second time | It is written once |
| One of the three after a scenario | It comes before the scenarios |
| A persona, an action, a benefit, or a step with no text | Expected text after its keyword |
| A line with no keyword and no field to carry on: the first after the header, or one after a `scenario:` or an `emits:` | A line starts with a keyword |
| A step or an `emits:` before the first `scenario:` | It belongs to a scenario |
| `scenario:` with no name | Expected a scenario name |
| A name two scenarios share | Two scenarios are named the same |
| A tag other than `@automated` and `@manual` | It is not a verification |
| A scenario with no steps, steps out of order, or a `when:` with no `then:` | Steps must be given, then when and then in pairs |
| `emits:` anywhere but after a `then:` | It follows the `then:` it happens at |
| An event that is not `name(field, field)` | Expected an event as `name(field, field)` |
| `AND` or `OR` with no condition on one side | Expected a condition |
| `NOT` with nothing after it | Expected a condition after `NOT` |
| A `(` with no `)` | `(` is never closed |
| A `)` with no `(` | Unexpected `)` |

## Written out

`toPlaintext` writes `persona:`, `action:`, and `benefit:` in that order, then each scenario after a blank line, with its steps and events two spaces in. Each field is on one line. `@manual` is written and `@automated` is not, and an event with no fields is written `name()`.

## Mermaid

The story is the library's own type. Mermaid has no diagram of the kind.

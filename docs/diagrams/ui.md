# UI

A ui diagram describes an app's interface: its screens, what each is made of, what it shows, the data it reads and writes, what a person can do in it, and how it looks in each of its modes. It says what is there and what leads where. It does not say when, in what order, or how often anything happens.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Input, Button
  api "@notes/api" signIn

  screen Login route=/login
    out ~signIn(email=#email.value, password=#password.value)
      ready => go Notes
    end

    Stack
      Heading "Sign in"
      Input #email placeholder="Email"
      Input #password placeholder="Password"
      when ~signIn
        error { Text "Wrong email or password." }
      end
      Button "Sign in" primary $click => ~signIn
    end
  end

  screen Notes route=/
    Stack
      Heading "Notes"
      Text "Nothing here yet."
    end
  end
end
```

## The header

The first line is `ui`, alone on its line. After it come the document's declarations, and `end` at the margin closes the document. The closing `end` may be left out.

| Declaration | Declares |
|-------------|----------|
| `use "<module>" Name, …` | The elements and components the document draws with |
| `api "<module>" name, …` | The operations it reads and writes with |
| `in ~name` | Data every screen and component can read |
| `layout Name … end` | What several screens share |
| `screen Name route=/path … end` | A screen |
| `component Name … end` | A piece of interface that screens use |

Declarations come in any order. A screen may use a component that is declared after it.

A line with lines of its own opens a block. The lines of a block are written under it, two spaces further in, and `end` closes the block at the indent of the line that opened it. A short block may be written on one line in braces, with `;` between its lines: `Stack { Text "a"; Text "b" }`.

A name that starts with a capital letter is a type: an element, a component, a screen, or a layout. Data is named in lowercase. Four sigils mark the rest.

| Sigil | Marks | As in |
|-------|-------|-------|
| `#` | A handle: one instance in a tree | `Input #email`, `#email.value` |
| `@` | A mode of a screen or component | `@shows`, `=> @shows`, `when @` |
| `$` | An event | `$click => go Notes`, `=> $open(band)` |
| `~` | An operation | `in ~band(id)`, `=> ~signIn`, `when ~band` |

## The storyboard

A ui document is drawn as one storyboard, in four tiers from the top.

- **Flow.** Every screen as a small picture of itself, and an arrow for each move from one screen to another. An arrow's label says what causes the move: `click Start`, or `~signIn.ready`. The screen where the app opens has a heavier border.
- **Layouts.** Each layout, with an empty slot where the screen goes.
- **Screens.** Each screen as a row of frames, one frame for each of its views.
- **Components.** Each component the same way, in a narrower frame, with where it is first used beside its name.

A view is a mode, or a state of an operation, such as loading, that the tree has a case for. Under each frame is a numbered callout for everything a person can do there: a badge on the element, and a line that gives the event and what it leads to, as in `click → go Setup`. A tier with nothing in it is left out.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Button

  screen Home route=/
    Stack
      Heading "Welcome"
      Text "Two steps and you are done."
      Button "Start" primary $click => go Setup
    end
  end

  screen Setup route=/setup
    Stack
      Heading "Set up"
      Button "Back" $click => go Home
    end
  end
end
```

## Imports

`use` names a module in quotes and what the document takes from it. `@hello10/diagrams/ui` is the standard library, the module the elements come from. Nothing is in scope until a `use` names it.

```
use "@hello10/diagrams/ui" Stack, Heading, Text
use "@hello10/diagrams/ui" as Std
```

The first form imports names. The second imports the whole module under an alias, and each of its names is then written `Std.Name`. A module written `@scope/name` may go without its quotes.

```dgrm
ui
  use "@hello10/diagrams/ui" as Std

  screen Home route=/
    Std.Stack
      Std.Heading "Welcome"
      Std.Text "Every element is addressed through Std."
    end
  end
end
```

[The standard library](#the-standard-library) lists every element. A module may also be another ui document, which [Several documents](#several-documents) covers.

## Screens

`screen Name route=/path` declares a screen. Every screen has a route, a path that starts with `/`. A part of the path that starts with `:` is a route parameter, and inside the screen it is data by that name: the screen at `/notes/:id` has `id`.

The lines under the header are the screen's tree: what it shows, from the top down. The screen whose route is `/` is where the app opens.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text

  screen Notes route=/
    Stack
      Heading "Notes"
      Text "Pick a note to read it."
    end
  end

  screen Note route=/notes/:id
    Stack
      Heading "Note {id}"
      Text "The note with this id."
    end
  end
end
```

## The tree

A tree is a sequence of lines. A line is an element, a use of a [component](#components), a [`list`](#lists), a [`modal`](#modals), or a [`when`](#when). An element's line is its type, and after it any of these, in any order.

| Part | As in | Is |
|------|-------|-----|
| Content | `"Sign in"` | The text the element shows, in quotes. A line has one |
| Handle | `#email` | A name for this instance |
| Attribute | `placeholder="Email"` | A setting the element takes, as `key=value` |
| Flag | `primary` | A bare word the element takes, on where it is written |
| Handler | `$click => go Home` | What an event leads to |

An attribute's value is quoted text, a word, a number, or a ratio such as `16/9`. Text of more than one word is quoted. Each element takes its own attributes and flags, and [the standard library](#the-standard-library) lists them. `hidden` is a flag every element and component takes: what has it is not drawn.

`Stack` holds other elements. Its children are the lines of its block, laid out from top to bottom, or side by side with `direction=row`. A row that does not fit wraps onto further lines.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Input, Button

  screen Invite route=/
    Stack
      Heading "Invite a friend" level=1
      Text "They get a month free."
      Input placeholder="Their email" label="Email"
      Stack direction=row
        Button "Send" primary
        Button "Not now"
        Text "A draft, not drawn" hidden
      end
    end
  end
end
```

## Handles

`#name` on a tree line names that instance, so that the rest of its screen or component can refer to it. A handle is unique within its screen or component, and is needed only where something refers to it.

An instance has one thing to read, its value: `#name.value` is what `Input #name` holds. It is written wherever data is: in an operation's arguments, in a component's, and between braces in content.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Input, Text

  screen Greeting route=/
    Stack
      Input #name placeholder="Your name"
      Text "Hello, {#name.value}"
    end
  end
end
```

## Events and handlers

A handler is `$event => action`, on the line of the element that fires the event. `click` is an event of every element. The others belong to an element: an `Input` fires `change`, `submit`, `focus`, and `blur`. A line may carry several handlers: `Input #query $focus => @suggesting $blur => @idle`.

What follows `=>` is an action, one of four.

| Action | Does |
|--------|------|
| `go Screen(args)` | Goes to a screen |
| `@mode`, `@mode(value)` | Enters a mode of this screen or component |
| `~operation` | Runs an operation |
| `$event`, `$event(value)` | Emits an event to whatever uses this component |

`=>` is the only arrow. The sections on [navigation](#navigation), [modes](#modes), [operations](#operations), and [components](#components) take the actions one at a time.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Input, Button

  screen Search route=/
    Stack
      Input #query placeholder="Search" $submit => go Results
      Button "Search" primary $click => go Results
    end
  end

  screen Results route=/results
    Button "New search" $click => go Search
  end
end
```

A `disabled` element and a `selected` link fire nothing, and get no callout.

## Navigation

`go Screen` in a handler moves to that screen. A `Link` names where it leads with `to=Screen`, and needs no handler.

A screen with route parameters is given each of them by name, in parens directly after the screen's name: `go Note(id=picked.id)`, `to=Note(id=1)`. A name alone is short for the name given itself, so `Edit(id)` is `Edit(id=id)`.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Link, Button

  screen Notes route=/
    Stack
      Heading "Notes"
      Link "The first note" to=Note(id=1)
    end
  end

  screen Note route=/notes/:id
    Stack
      Heading "Note {id}"
      Button "Edit" $click => go Edit(id)
      Link "All notes" to=Notes
    end
  end

  screen Edit route=/notes/:id/edit
    Stack
      Heading "Editing note {id}"
      Button "Done" primary $click => go Note(id)
    end
  end
end
```

Each move is an arrow in the flow, labelled with the event and the element that fires it. A move from a screen to itself is not drawn.

## Modes

A mode is one of the appearances a screen or component has: the tab that is showing, a panel open or closed. Modes are declared on the header, each with `@`, and the first is where the screen starts. The action `@mode` enters one.

`when @` switches on the mode. Each of its cases is a mode's name and a block, and the tree draws the case of the mode it is in. A mode with no case draws nothing there.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Link

  screen Band route=/ @shows @albums
    Stack
      Heading "The Lanterns"
      Stack direction=row
        Link "Shows" $click => @shows
        Link "Albums" $click => @albums
      end
      when @
        shows { Text "No upcoming shows." }
        albums
          Text "Night Driving"
          Text "Small Hours"
        end
      end
    end
  end
end
```

A screen with modes is drawn with a frame for each, captioned `@shows` and `@albums`. Above the frames is a chart of the modes and what moves between them, drawn as a [state diagram](state.md).

A mode may take one parameter, in parens after its name on the header. The action that enters the mode supplies the value, and the parameter is data inside that mode's case.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Text, Button

  screen Player route=/ @stopped @playing(track)
    Stack
      when @
        stopped
          Text "Nothing is playing."
          Button "Play the first track" $click => @playing(1)
        end
        playing
          Text "Playing track {track}"
          Button "Stop" $click => @stopped
        end
      end
    end
  end
end
```

Modes are flat. Something with two independent sets of modes is two components.

## Operations

An operation is a request the interface makes: a read or a write. `api` declares operations by name, from the module that provides them.

A screen or component declares each operation it uses, before its tree. `in ~name` is a read, and `out ~name` is a write. A read runs when the screen is entered, and again whenever one of its arguments changes. A write runs when an action names it, as in `$click => ~save`. The action `~name` on a read runs it again.

Arguments are named, in parens: `in ~results(query=#query.value)`. A name alone is short for the name given itself, so `in ~band(id)` passes the route parameter `id` as `id`.

What an operation returns is data under the operation's name, without the sigil. `~band` is the request, and `band` is what came back.

An operation has four modes of its own, the io modes: `loading`, `error`, `ready`, and, for a read whose data is a list, `empty`. They are never declared. `when ~name` in the tree switches on the operation's state, with a case for each io mode the screen shows differently. At rest a read is `ready`, and a write is in none of the four until an action runs it.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Button
  api "@gigs/api" band

  screen Band route=/bands/:id
    in ~band(id)

    Stack
      when ~band
        loading { Text "Loading…" }
        error
          Text "Could not load this band."
          Button "Try again" $click => ~band
        end
      end
      Heading "{band.name}"
      Text "{band.bio}"
    end
  end
end
```

Each io mode the tree has a case for is a view, drawn as a frame of its own and captioned `~band.loading` or `~band.error`. In such a frame, what shows data that is not in hand is left out: while `~band` is loading, the heading that shows `band.name` is not drawn. The frame calls out only what that state adds, here the button that tries again. In a screen with modes of its own, the frame is of the mode the case sits in, and its caption has both: `@bands ~favorites.empty`.

An `in` or an `out` may have a block of outcomes under it. An outcome is an io mode, `=>`, and an action: what happens when the operation enters that mode. A write's result is in hand in its `ready` outcome, under the operation's name.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Input, Button
  api "@gigs/api" order

  screen Checkout route=/
    out ~order(quantity=#quantity.value)
      ready => go Ticket(id=order.id)
    end

    Stack
      Heading "Buy tickets"
      Input #quantity label="How many" value=2
      when ~order
        error { Text "Could not complete your order." }
      end
      when ~order
        loading { Button "Buying…" busy disabled }
        else    { Button "Buy" primary $click => ~order }
      end
    end
  end

  screen Ticket route=/tickets/:id
    Heading "You're going!"
  end
end
```

A block under an `in` or an `out` holds outcomes and nothing else. What the screen looks like in an io mode goes in the tree, under `when ~name`.

An `in` at the level of the document is app data: every screen and component can read it without declaring it.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text
  api "@gigs/api" session

  in ~session

  screen Home route=/
    Stack
      Heading "Home"
      Text "Signed in as {session.user.name}"
    end
  end
end
```

Every operation a document uses is named by one of its `api` lines. An `api` with no names, such as `api "openapi.yaml"`, stands for a source that lists its own operations, and with one in the document any operation is accepted.

## Data

Data is a lowercase name, or a path of names joined by dots: `band`, `band.name`, `session.user.name`. Inside a screen or component, these supply data.

| Supplies | As in |
|----------|-------|
| A route parameter | `route=/bands/:id` gives `id` |
| A parameter of a component or layout | `component BandCard(band)` gives `band` |
| An operation the screen declares | `in ~band(id)` gives `band` |
| App data | `in ~session` in the document gives `session` everywhere |
| A list's item | `list shows as show` gives `show` in the list's body |
| A mode's parameter | `@playing(track)` gives `track` in that mode's case |
| A handler's parameter | `$open(picked)` gives `picked` on that line |

Each name is declared once in a screen or component, and a path whose first name nothing supplies is an error. The language holds names only. Nothing says what `band` contains: `band.image` is a path the document uses.

`{path}` in content shows data, and so does `{#handle.value}`. Braces around anything else are text. A frame draws data as its path in braces, where the value would be. Content that is one piece of data and nothing else is drawn in grey.

Three attributes take data. `src=` and `options=` take a path. `value=` takes a path with a dot in it, or `#handle.value`, and anything else is the value as written. Quoted text is always text: `value="profile.name"` is those words.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Image, Input, Select, Text
  api "@gigs/api" profile, genres

  screen Account route=/
    in ~profile
    in ~genres

    Stack
      Heading "Hello, {profile.name}"
      Image src=profile.photo
      Input #name value=profile.name label="Name"
      Select #genre options=genres placeholder="Favourite genre"
      Text "Shown as {#name.value}"
    end
  end
end
```

## when

`when` is the one conditional, a switch. Its subject is one of three things.

| Subject | Switches on | Its cases |
|---------|-------------|-----------|
| `when @` | The mode of the screen or component | The modes on the header |
| `when ~name` | The state of one operation | The io modes: `loading`, `error`, `ready`, `empty` |
| `when path` | The value of data | A number, quoted text, `true`, `false`, or the name of a screen, layout, or component |

A case is a label and a block: `label { … }` on one line, or the label, its lines, and `end`. The first case that matches is drawn, and its lines sit where the `when` sits, with nothing around them. `else` matches whatever no other case did, and is the last case. With no match and no `else`, nothing is drawn.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Button
  api "@gigs/api" show

  screen Show route=/shows/:id
    in ~show(id)

    Stack
      Heading "{show.venue}"
      when show.soldOut
        true { Text "Sold out" }
        else
          Text "{show.price}"
          Button "Buy a ticket" primary
        end
      end
    end
  end
end
```

A drawing cannot know what data holds. Under `when path`, a frame draws the `else` case, unless the path is a parameter that was given a value: then it draws the case of that value.

## Overrides

A `when` written after the tree, at the level of the screen or component, holds overrides in place of tree lines. An override is a handle and what changes on that instance in that case: its content, attributes, flags, or handlers. An override adds nothing to the tree. Everything that can be drawn is in the tree, and an override changes how it is drawn.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Text, Link, Button

  screen Library route=/ @bands @tickets
    Stack
      Stack direction=row
        Link "Bands" #bandsTab $click => @bands
        Link "Tickets" #ticketsTab $click => @tickets
      end
      Text "Your bands" #title
      Button "Follow more bands" #more
    end

    when @
      bands { #bandsTab selected }
      tickets
        #ticketsTab selected
        #title "Your tickets"
        #more hidden
      end
    end
  end
end
```

Several overrides go on one line with `;` between them: `tickets { #ticketsTab selected; #more hidden }`. A handler in an override takes the place of the element's own handler for that event, in that case only. On an instance of a component, an override sets its mode: `#menu @open`.

A body is in this order: `in` and `out`, the tree, then the `when` blocks that hold overrides.

## Lists

`list data as item` draws its block once for each item of the data. The item's name is data inside the block. A frame draws three items. `direction=row` lays the items side by side.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Image
  api "@gigs/api" shows, albums

  screen Band route=/
    in ~shows
    in ~albums

    Stack
      Heading "Shows"
      list shows as show
        Stack direction=row
          Text "{show.venue}"
          Text "{show.date}"
        end
      end
      when ~shows
        empty { Text "No upcoming shows." }
      end
      Heading "Albums"
      list albums as album direction=row
        Image src=album.cover
      end
    end
  end
end
```

## Modals

`modal` draws its block over the screen or component it is in, which is dimmed behind it. While a modal is up, only what is in the modal can be acted on. In a case of a `when`, a modal is up in one mode and not in the others.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Button
  api "@gigs/api" cancel

  screen Ticket route=/tickets/:id @holding @confirming
    out ~cancel(id)
      ready => @holding
    end

    Stack
      Heading "Your ticket"
      Button "Cancel this ticket" $click => @confirming
      when @
        confirming
          modal
            Text "Cancel this ticket?"
            Button "Keep it" $click => @holding
            Button "Cancel it" primary $click => ~cancel
          end
        end
      end
    end
  end
end
```

## Components

`component Name(param, …)` declares a piece of interface that screens and other components use. Its body is a screen's body: operations, a tree, overrides. It may have modes, declared on its header as a screen's are. It has no route, and its parameters are data inside it.

A component is used as a tree line, by name, with its arguments in parens directly after the name. Arguments are named, and a name alone is short for the name given itself: `BandCard(band)` is `BandCard(band=band)`. A use takes a handle, handlers, and `hidden`. It takes no content, attributes, or children.

A component speaks to what uses it by emitting an event, with the action `$event` or `$event(value)`. The line that uses the component handles the event. An event carries at most one value, and the handler binds that value to a name in parens, which is data on that line.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Button
  api "@gigs/api" bands

  screen Search route=/
    in ~bands

    Stack
      Heading "Bands"
      list bands as band
        BandCard(band) $open(picked) => go Band(id=picked.id)
      end
    end
  end

  screen Band route=/bands/:id
    Heading "Band {id}"
  end

  component BandCard(band)
    Stack direction=row
      Heading "{band.name}"
      Text "{band.genre}"
      Button "View" $click => $open(band)
    end
  end
end
```

Every event a component emits is handled wherever the component is used. A use that leaves one out is an error. To pass an event further up, handle it by emitting it again: `Header(album) $close => $close`.

In a frame, an instance is drawn as the component's tree in its first mode, with its arguments in place of its parameters. The handler on the instance is called out on the element inside that fires it. The component is also drawn once on its own, in the components tier, in its own words: there `BandCard` lists `click → $open(band)`. A component that uses itself is drawn as a named box at that point.

Where a component reads into a parameter, as `{band.name}` does, each use gives that parameter data or `#handle.value`. Text, a number, or a name has nothing inside to read, and is an error there. A parameter that is only shown whole, as `{title}`, takes any value: `Card(title="Hello")` shows Hello.

## Layouts

`layout Name(param, …)` declares what several screens share: a navigation bar, a frame around the content. A layout is a component whose tree holds exactly one `Outlet`, the place where the screen goes.

A screen names its layout on its header, with `layout=Name`, and passes arguments as a use of a component does: `layout=Shell(current=Search)`. A screen that names no layout has none. A parameter the screen does not pass is not in hand, so a `when` on it matches no case.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Link, Outlet

  layout Shell(current)
    Stack
      Stack direction=row
        Link "Search" #search to=Search
        Link "Library" #library to=Library
      end
      Outlet
    end

    when current
      Search  { #search selected }
      Library { #library selected }
    end
  end

  screen Search route=/ layout=Shell(current=Search)
    Heading "Search"
  end

  screen Library route=/library layout=Shell(current=Library)
    Heading "Library"
  end
end
```

A layout is drawn in the layouts tier with its `Outlet` as an empty slot, and what a person can do in it is listed once, there. A screen's frame draws the screen inside its layout, with the layout dimmed and a dashed outline where the `Outlet` is. In the flow a layout is a box of its own, captioned `layout`, and the moves it offers leave from it once.

## Arguments

A list in parens belongs to the name directly before it, with no space between, and is written on one line. A list is written in these places.

| Where | As in |
|-------|-------|
| The parameters of a component or a layout | `component Card(title, size)` |
| The arguments of a use of a component | `Card(title="Hello", size=2)` |
| The arguments of an operation | `in ~results(query=#query.value)` |
| The route parameters of a screen, after `go` or `to=` | `go Band(id=picked.id)` |
| The arguments of a layout, after `layout=` | `layout=Shell(current=Search)` |
| The one parameter of a mode or a handler | `@playing(track)`, `$open(picked)` |
| The one value an action gives a mode or an event | `=> @playing(picked)`, `=> $open(band)` |

An item is a value, or `name=value`. Items have one comma between each two, spaces inside the list mean nothing, and an empty list, `Card()`, is no arguments.

| Value | As in |
|-------|-------|
| Data | `band`, `band.id` |
| What is read of an instance | `#quantity.value` |
| Quoted text | `"Hello"` |
| A number | `2`, `1.5` |
| A ratio | `16/9` |
| A boolean | `true`, `false` |
| A name that starts with a capital letter, such as a screen's | `Search` |

Quoted text may hold parens, commas, and `=`. An operation, a mode, and an event are not values.

## Several documents

An app's interface can be kept as several ui documents, each a file of its own. A `use` whose module is another ui document imports what that document declares: its screens, layouts, and components. What a module's name means is for whatever reads the documents to say. The examples here name each document by its file's name.

An imported name is in scope as if it were declared in the document. An imported screen is one to `go` to, or for a link's `to=` to name, with its route parameters checked. An imported layout is one a screen may name. An imported component is used in a tree, with its parameters checked. With the alias form, `use "shell" as Shell`, each is written `Shell.Name`.

`shell.dgrm` declares the layout and the sign-in screen:

```
ui
  use "@hello10/diagrams/ui" Stack, Heading, Link, Input, Button, Outlet
  use "notes" Notes
  api "@notes/api" signIn

  layout Shell
    Stack
      Link "Notes" to=Notes
      Outlet
    end
  end

  screen Login route=/login
    out ~signIn(email=#email.value)
      ready => go Notes
    end

    Stack
      Heading "Sign in"
      Input #email placeholder="Email"
      Button "Sign in" primary $click => ~signIn
    end
  end
end
```

`notes.dgrm` imports the layout, and declares the screen the first document goes to:

```
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text
  use "shell" Shell

  screen Notes route=/ layout=Shell
    Stack
      Heading "Notes"
      Text "Nothing here yet."
    end
  end
end
```

- An import is not passed on. Importing `Notes` brings in `Notes` alone, and not the components it uses.
- An imported declaration reads its own names in its own document: its `use` and `api` lines, its app data, its components.
- A name both imported and declared is an error.
- Documents may import each other in a cycle, as these two do.
- A document on its own need not have a screen at `/`. The documents drawn together have exactly one among them.

The documents are read and drawn together as a set, with [`parseUiApp` and `renderUiApp`](../guide/api.md#several-ui-documents). The storyboard of a set is one flow across every document, then each document in turn under its name, with its layouts, screens, and components.

A document read on its own cannot see the others. A `use` of a module that is neither a module of elements nor a document in reach is a warning, and its names are accepted as they are used. A component from it draws as a named box, a move to one of its screens ends in the flow at a dashed box with the screen's name, and a screen that names one of its layouts is drawn with no layout.

## Title and accessibility

`title` gives the storyboard a title, drawn at the top. `accTitle` and `accDescr` give the drawing a name and a description for a screen reader, and are not drawn. Each is a line of its own among the declarations. The text is the rest of the line as written, and a `:` after the keyword is not part of it.

```dgrm
ui
  title Notes: the first run
  accTitle: The first run of the notes app
  accDescr: One screen, with nothing on it yet.
  use "@hello10/diagrams/ui" Stack, Heading, Text

  screen Notes route=/
    Stack
      Heading "Notes"
      Text "Nothing here yet."
    end
  end
end
```

A title may also come from front matter, the block between two `---` lines before the header. The `title` line wins where a document has both.

## Theme

A ui document is drawn in the theme variables every diagram is drawn in, and sets its own in its front matter, under `config.themeVariables`. Two of them belong to this type. `uiInk` is the colour of the interface itself: frame borders, buttons, headings, text, and the outlines of screens in the flow. `uiAccent` is the colour of the callout badges. The numeral on a badge is in `primaryTextColor` or in the ink, whichever stands out from the accent.

```dgrm
---
config:
  themeVariables:
    uiInk: "#002676"
    uiAccent: "#FDB515"
---
ui
  use "@hello10/diagrams/ui" Stack, Heading, Button

  screen Home route=/
    Stack
      Heading "Welcome"
      Button "Start" primary $click => go Tour
    end
  end

  screen Tour route=/tour
    Button "Back" $click => go Home
  end
end
```

`uiInk` is `#1f2937` and `uiAccent` is `#3299f6` unless a document says otherwise. The greys come from `uiInkSoft` for secondary text, `uiMuted` for placeholders, and `uiLine` for rules and light borders. `uiScrim` is what dims a screen behind a modal, and `uiShadow` is the shadow the modal casts.

## Comments and directives

A line that starts with `%%` is a comment. A comment is a line of its own: `%%` after a statement is an error.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text

  %% the screen the app opens at
  screen Home route=/
    Stack
      Heading "Home"
      %% copy still to come
      Text "Welcome back."
    end
  end
end
```

`%%{init: { … }}%%` on a line of its own after the header is a directive. It holds the same `config` as front matter, written as JSON, and its theme variables are laid over the front matter's. A ui document takes no other directive.

```dgrm
ui
  %%{init: {"themeVariables": {"uiAccent": "#e11d48"}}}%%
  use "@hello10/diagrams/ui" Stack, Heading, Button

  screen Home route=/
    Stack
      Heading "Welcome"
      Button "Start" primary $click => go Tour
    end
  end

  screen Tour route=/tour
    Button "Back" $click => go Home
  end
end
```

## What is checked

A ui document is checked as a whole once it is read. Each of these is an error, reported with its line and column. One mistake is one error: the line it is on is given up, and the next line is read on its own.

| Checked | An error when |
|---------|---------------|
| Names | An element or component is neither imported nor declared. A name is declared twice, or both imported and declared. A screen or a layout is used in a tree. A screen, layout, or component has no tree |
| Routes | A screen has no route. A `go` or a `to=` names something that is not a screen, leaves out a route parameter, or gives one the route does not have |
| Operations | An operation is in no `api`. An action or a `when` names one the screen neither declares nor has as app data. An `in` or `out` comes after the tree. An `out` has an `empty` outcome. The document itself declares an `out` |
| Data | Nothing supplies the first name of a path. An instance's value is written bare, as `query.value` for `#query.value`. Anything but `.value` is read of a handle |
| Handles | Two instances of one screen or component share a handle. An override names a handle the tree does not declare |
| Events | An element or component does not fire the event a handler names. A handler binds a name to an event that carries no value. A component emits an event that a use of it does not handle |
| Modes | An action or a case names a mode that is not on the header. A mode with a parameter is entered without a value, or one without is given a value. `when @` is used where no modes are declared |
| `when` | It has no subject or no case. A case is not a label of its subject. `else` is not the last case. One `when` holds both tree lines and overrides |
| Elements | An element is given a flag or an attribute it does not take, or arguments in parens. A component is given content, attributes, or children, or an argument for a parameter it does not declare |
| Layouts | A layout does not hold exactly one `Outlet`. An `Outlet` is outside a layout. `layout=` names something that is not a layout, or passes a parameter the layout does not declare |
| Blocks | A block has no `end`, or there is an `end` too many. A tree line comes after the `when` blocks that hold overrides |
| Arguments | Items are not separated by one comma each. A `(` is never closed. A mode, an event, or a handler is given more than one value |
| Characters | A character the language has no use for, such as `[` or `&`. An arrow that is not `=>`. A comment after a statement on its line. A directive other than `init` |

## Statements

| Statement | Meaning |
|-----------|---------|
| `use "<module>" Name, …` | Imports names from a module |
| `use "<module>" as Alias` | Imports a module, its names written `Alias.Name` |
| `api "<module>" name, …` | Declares operations by name |
| `api "<source>"` | Accepts any operation |
| `in ~name(args)` | A read. In the document, app data |
| `out ~name(args)` | A write |
| `ready => action` | Under an `in` or `out`: an outcome. Also `loading`, `error`, and `empty` |
| `screen Name route=/path` | A screen. Also `layout=Layout(args)` and `@mode` on its header |
| `layout Name(params)` | A layout, with one `Outlet` in its tree |
| `component Name(params)` | A component. Also `@mode` on its header |
| `@mode`, `@mode(param)` | On a header: a mode, and a mode with a parameter |
| `Type "content" #handle key=value flag` | A tree line: an element |
| `Name(args) #handle` | A tree line: a use of a component |
| `$event => action`, `$event(param) => action` | On a tree line or in an override: a handler |
| `go Screen(args)`, `@mode(value)`, `~name`, `$event(value)` | The actions |
| `list data as item` | Draws its block for each item. Also `direction=row` |
| `modal` | Draws its block over what it is in |
| `when @`, `when ~name`, `when path` | A switch on the mode, on an operation's state, on data |
| `label { … }`, `else { … }` | A case of a `when`. Also the label, its lines, and `end` |
| `#handle "content" key=value flag @mode $event => action` | In a case of a `when` after the tree: an override |
| `title Text`, `accTitle Text`, `accDescr Text` | The title, and the accessible name and description |
| `%% text` | A comment |
| `%%{init: { … }}%%` | A directive: the document's config |
| `end` | Closes a block, and the document |

The keywords are `ui`, `use`, `api`, `in`, `out`, `screen`, `layout`, `component`, `list`, `as`, `modal`, `when`, `else`, `end`, `go`, `title`, `accTitle`, `accDescr`, `loading`, `error`, `ready`, and `empty`. A keyword is not a flag, the name of a mode a case is for, the subject of a `when`, or the data or the item of a `list`.

## The standard library

`@hello10/diagrams/ui` holds the elements. It is imported like any module. Each element follows the HTML element it stands for, cut down to what a frame needs. `click` is an event of every element and `hidden` a flag of every element, and neither is listed.

| Element | HTML | Content | Attributes | Events | Flags |
|---------|------|---------|------------|--------|-------|
| `Stack` | `div` | | `direction` | | |
| `Heading` | `h1` to `h6` | Its text | `level` | | |
| `Text` | `p` | Its text | | | |
| `Link` | `a` | Its text | `to` | | `selected` |
| `Button` | `button` | Its label | | | `primary`, `busy`, `disabled` |
| `Input` | `input` | | `placeholder`, `value`, `label` | `change`, `submit`, `focus`, `blur` | `disabled`, `invalid` |
| `Select` | `select` | | `options`, `value`, `placeholder`, `label` | `change` | `disabled` |
| `Checkbox` | `input[type=checkbox]` | Its label | | `change` | `checked`, `disabled` |
| `Radio` | `input[type=radio]` | Its label | | `change` | `checked`, `disabled` |
| `Image` | `img` | | `src`, `alt`, `aspect` | | |
| `Audio` | `audio` | | `src` | `play`, `pause`, `ended` | `controls` |
| `Video` | `video` | | `src`, `aspect` | `play`, `pause`, `ended` | `controls` |
| `Table` | `table` | | `columns`, `rows` | | |
| `Dialog` | `dialog` | Its heading | | `close` | `open` |
| `Outlet` | `slot` | | | | |

`Stack` and `Dialog` hold children. Every other element is a line with no block. `Stack` takes `direction=`, which is `column` or `row`, and is a column without it.

`Heading` takes `level=`, a number: 1 is drawn largest, 2 smaller, and 3 or more smallest. A heading without one is drawn at level 2. `Link` takes `to=`, the screen it leads to, and `selected` marks the link to where a person already is: it is drawn bold, and fires nothing. `Button` is filled with `primary`, carries a spinner with `busy`, and is dimmed and fires nothing with `disabled`. A case that draws a busy button gives it a label that says so, and `disabled` with it.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Heading, Text, Link, Button

  screen Plans route=/
    Stack
      Heading "Plans" level=1
      Heading "Monthly"
      Heading "Billed on the first" level=3
      Text "Change or cancel at any time."
      Stack direction=row
        Link "Plans" selected
        Link "Billing" to=Billing
      end
      Stack direction=row
        Button "Choose" primary
        Button "Compare"
        Button "Saving…" busy disabled
      end
    end
  end

  screen Billing route=/billing
    Link "Plans" to=Plans
  end
end
```

`Input` and `Select` are fields. `label=` is drawn above the field, `placeholder=` inside it in grey, and `value=` inside it as what the field holds. `options=` is the data a `Select` chooses from. `Checkbox` and `Radio` show their content beside the mark, and `checked` fills it. A `disabled` field is greyed, and fires nothing.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Input, Select, Checkbox, Radio
  api "@gigs/api" genres

  screen Preferences route=/
    in ~genres

    Stack
      Input #name label="Name" placeholder="Your name"
      Input #email label="Email" value="ada@example.com" invalid
      Input #code label="Invite code" disabled
      Select #genre label="Genre" options=genres placeholder="Any genre"
      Checkbox "Email me about new shows" checked
      Radio "Every week" checked
      Radio "Every month"
    end
  end
end
```

`Image`, `Video`, and `Audio` are drawn as placeholders. `src=` is the data the media comes from. `aspect=` is the shape of an image or a video, as a ratio, written `16/9`, `4:3`, or `1x1`, or as a number. `Table` is drawn as a head and empty rows: `columns=` is the column names between commas, in quotes, and `rows=` is how many rows to draw. `Dialog` is drawn as a bordered box, with its content as a heading and its children under it.

```dgrm
ui
  use "@hello10/diagrams/ui" Stack, Image, Video, Audio, Table, Dialog, Text, Button

  screen Album route=/
    Stack
      Stack direction=row
        Image alt="The cover" aspect=1/1
        Video aspect=16/9 controls
      end
      Audio controls
      Table columns="Track, Length, Plays" rows=3
      Dialog "Remove this album?" open
        Text "It leaves your library."
        Button "Remove" primary
      end
    end
  end
end
```

`Outlet` is valid in a [layout](#layouts) and nowhere else.

`alt`, `invalid`, `open`, and `controls` say what the element is, and do not change how it is drawn.

A project's own elements come from a module of its own, which an adapter registers with the library, saying how each element is drawn. A name from a module the library does not know is accepted with a warning, and is drawn as a dashed box with its name.

## Written out

`toPlaintext` writes a document in one form: two spaces to a level, blocks closed by `end`, a case whose block is one line in braces, the title as a `title` line, and each body as its operations, its tree, then its overrides. What it writes reads back as the same document.

## Mermaid

The ui diagram is the library's own type. Mermaid has no diagram for an app's interface, and nothing here is read from Mermaid's syntax. The front matter and the `init` directive are written as Mermaid writes them, and [Mermaid compatibility](../guide/mermaid.md) covers what holds for every type.

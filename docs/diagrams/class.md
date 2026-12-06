# Class

A class diagram shows the types of a system: what each one holds, what it does, and how it relates to the others.

```dgrm
class
  class Order {
    +UUID id
    -List~LineItem~ items
    +submit() Receipt
  }
  class LineItem {
    +int quantity
    +subtotal() decimal
  }
  Customer "1" o-- "*" Order : places
  Order "1" *-- "1..*" LineItem : contains
```

## The header

The first line is `class`, alone on its line. After it comes one statement to a line. Indentation means nothing, and is there to be read. A statement may end with a `;`.

## Classes

`class Name` declares a class. A class also exists once a relationship or a member names it, so a diagram need not declare the classes it only joins.

A class is drawn as a box, with its name on a strip across the top.

```dgrm
class
  class Customer
  class Order
  Order --> Invoice
```

A name is letters, digits, and `_`, with single `-` and `.` inside it: `Wheel_1`, `Ca-r`, `com.acme.User`. A name in backticks holds anything.

`class Name["Text"]` gives a class a label, which is drawn in place of its name. Every other statement still calls the class by its name.

```dgrm
class
  class `Order line`
  class Customer["A paying customer"]
  Customer --> `Order line`
```

A word that starts a statement, such as `note` or `link`, is a class where an arrow or a `:` follows it: `note --> Pad` joins two classes.

## Members

The members of a class are written in a body in braces, one to a line. A member with a parameter list is a method, written `name(parameters) returnType`. Any other member is an attribute, and is drawn as it is written.

```dgrm
class
  class Account {
    String owner
    decimal balance
    deposit(decimal amount)
    withdraw(decimal amount) bool
  }
```

Attributes are drawn in one compartment and methods in the next, with a line between, whatever order they are written in. A method's return type is drawn after a colon, and may be written after one: `balance() : decimal`.

`Name : member` adds one member to a class with no body, or to one that has a body already. It declares the class if nothing has. A member written this way has no `:` or `;` in it.

```dgrm
class
  class Account
  Account : String owner
  Account : deposit(decimal amount)
  Ledger : record(Account account) bool
```

A body may be empty, `class Account {}`, and may sit on one line with one member in it, `class Account { String owner }`. A body holds no `{` or `}` of its own.

## Visibility

A mark before a member says who can see it.

| Mark | Visibility |
|------|------------|
| `+` | Public |
| `-` | Private |
| `#` | Protected |
| `~` | Package |

```dgrm
class
  class Session {
    +String user
    -String token
    #refresh() void
    ~expire() void
  }
```

## Abstract and static members

`*` after a member marks it abstract, and it is drawn in italics. `$` marks it static, and it is drawn underlined. On a method the mark follows the parameter list or the return type. The mark itself is not drawn.

```dgrm
class
  class Shape {
    int count$
    area()* float
    draw()*
    create()$ Shape
    unit() Shape$
  }
```

## Generics

`~T~` after a class's name is its type parameter, and is drawn in angle brackets: `class Repository~T~` is drawn `Repository<T>`. The name alone is the class, so `Repository~Order~` in a relationship is the same class as `Repository~T~`.

A member holds generics the same way, nested to any depth: `List~List~int~~` is drawn `List<List<int>>`. A type parameter comes before a label: `class Repository~T~["A store"]`.

```dgrm
class
  class Repository~T~ {
    +find(UUID id) Optional~T~
    +all() List~T~
    -Map~UUID, List~T~~ cache
  }
  Repository~Order~ <|.. OrderRepository
```

## Annotations

An annotation says what kind of thing a class is: `<<interface>>`, `<<enumeration>>`, `<<service>>`. It is drawn in « » above the class's name.

It is written in one of four places:

- In the body, on a line of its own.
- Beside the name, before the body: `class Shape <<interface>>`.
- On a line of its own, before the class it is for: `<<interface>> Shape`.
- After a colon: `Shape : <<interface>>`.

```dgrm
class
  class Shape <<interface>> {
    area() float
  }
  class Colour {
    <<enumeration>>
    Red
    Green
    Blue
  }
  class Canvas
  <<service>> Canvas
  Order : <<aggregate root>>
```

An annotation in a body or after a colon may be several words. Beside a name, or on a line of its own, it is one word. A class may have several annotations, and the first is the one drawn.

## Relationships

`A arrow B` is a relationship between two classes. An arrow is a line with a marker, or none, at each end. `--` is a solid line and `..` a dashed one.

| Marker | Drawn | Says |
|--------|-------|------|
| `<\|` before the line, `\|>` after it | A hollow triangle | Inheritance on a solid line, realization on a dashed one |
| `*` | A filled diamond | Composition |
| `o` | A hollow diamond | Aggregation |
| `<` before the line, `>` after it | An arrowhead | Association on a solid line, dependency on a dashed one |
| `()` | A circle | A [lollipop interface](#lollipop-interfaces) |

A marker is drawn at the end of the line it is written at: before the line, where it meets the first class, and after the line, where it meets the second. These are the arrows used most:

```dgrm
class
  Animal <|-- Dog
  Shape <|.. Circle
  Car *-- Engine
  Team o-- Player
  Order --> Customer
  Report ..> Printer
  Desk -- Chair
  Draft .. Review
```

| Arrow | Relationship |
|-------|--------------|
| `A <\|-- B` | Inheritance: `B` is a kind of `A` |
| `A <\|.. B` | Realization: `B` implements `A` |
| `A *-- B` | Composition: `A` is made of `B` |
| `A o-- B` | Aggregation: `A` has `B` |
| `A --> B` | Association: `A` refers to `B` |
| `A ..> B` | Dependency: `A` uses `B` |
| `A -- B` | A solid link |
| `A .. B` | A dashed link |

Every arrow may be written from either class: `Dog --|> Animal`, `Engine --* Car`, `Customer <-- Order`. An arrow may also have a marker at both ends, as in `A <--> B` and `A *--o B`.

The class written first is drawn above the second, whichever way the arrow points. `Animal <|-- Dog` puts `Animal` on top, and `Dog --|> Animal` puts `Dog` on top.

```dgrm
class
  Dog --|> Animal
  Engine --* Car
  Author <--> Book
  Node --> Node : next
```

An arrow needs no spaces around it. `o` beside the line is a marker unless it starts a name, so `A --o B` ends in a diamond and `A -- order` ends at the class `order`. A class may relate to itself.

## Cardinality and labels

A cardinality is text in quotes beside either class, and is drawn at that class's end of the line: `"1"`, `"0..1"`, `"1..*"`, `"many"`.

The text after a `:` is the relationship's label. A label has no `:` or `;` in it.

```dgrm
class
  Customer "1" --> "*" Order : places
  Order "1" *-- "1..*" LineItem : contains
  LineItem "*" --> "1" Product
  Order ..> Mailer : notifies through
```

## Lollipop interfaces

`Name ()-- Class` says that `Class` provides the interface `Name`. So does `Class --() Name`. The interface is drawn as a small circle at the end of its line, with its name. It is not a class, and has no box.

```dgrm
class
  class Order {
    +submit() Receipt
  }
  Serializable ()-- Order
  Order --() Auditable
```

A `()` opposite another marker, as in `A ()--> B`, joins two classes.

## Namespaces

`namespace Name { … }` groups classes, and is drawn as a frame around them with its name at the top. The `{` is on the line of the name. A namespace holds `class` statements, notes, and further namespaces. Relationships are written outside it, and may join classes in different namespaces.

```dgrm
class
  namespace Catalog {
    class Product {
      +String sku
    }
    class Category
  }
  namespace Ordering {
    class Order
    class LineItem
  }
  Category o-- Product
  Order *-- LineItem
  LineItem --> Product
```

A namespace inside another is written inside its braces, or with a dotted name: `namespace Platform.Auth { … }` is `Auth` inside `Platform`. `namespace Name["Text"] { … }` gives a namespace a label, which is drawn in place of its name.

```dgrm
class
  namespace Platform {
    namespace Auth["Authentication"] {
      class UserService
    }
    class Gateway
  }
  namespace Platform.Data {
    class Repository
  }
  Gateway --> UserService : delegates
  UserService --> Repository
```

A namespace is named as a class is, backticks included, and may be written on one line: `namespace Shapes { class Circle }`. It has at least one statement in it. A class declared in two namespaces belongs to the second.

## Notes

`note "text"` is a note for the whole diagram. `note for Class "text"` is a note for one class: it carries the class's name, and is drawn beside the class where there is room, joined to it by a dashed line.

```dgrm
class
  class Order {
    +submit() Receipt
  }
  Order *-- LineItem
  note for Order "Only the Order<br>changes its LineItems."
  note "Entities know nothing of storage."
```

A note's text is in quotes. `<br>`, `\n`, and a line break inside the quotes each start a new line.

## Direction

`direction` sets which way the diagram flows: `TB` from top to bottom, `BT`, `LR` from left to right, or `RL`. `TD` is read as `TB`. A diagram flows from top to bottom unless it says otherwise. The class written first in a relationship comes first along the flow.

```dgrm
class
  direction LR
  Customer "1" --> "*" Order
  Order *-- LineItem
  LineItem --> Product
```

`direction` is written outside any namespace, and sets the flow of the whole diagram.

## Styling

`classDef` names a set of style declarations. `:::name` after a class's name in a `class` statement gives the class that set, and so does `cssClass "Class" name`, which takes several classes with commas between them. `style` sets declarations on one class directly. The class named `default` applies to every class.

```dgrm
class
  classDef storage fill:#eef,stroke:#336
  classDef default stroke:#475569
  class Order
  class OrderRepository:::storage
  class Cache
  class Customer
  cssClass "Cache,Customer" storage
  style Order fill:#fef3c7,stroke:#b45309,color:#78350f
  Order <-- OrderRepository
  OrderRepository --> Cache
  Customer --> Order
```

`fill` colours the box, `stroke` its outline and the strip the name is on, and `color` the members. The name is coloured to stay readable on its strip.

`classDef` takes several names with commas between them, and a second `classDef` of a name adds to the first. A `class` statement takes `:::name` or an annotation beside its name, and not both. `style`, `cssClass`, and the link statements may name a class that is declared further down.

## Links

`link` makes a class a link: `link Class "url"`, with a second string for a tooltip. `click Class href "url"` is the same statement. Either may end with where the link opens: `_self`, `_blank`, `_parent`, or `_top`.

```dgrm
class
  class Order
  class Customer
  Customer --> Order
  link Order "https://example.com/orders" "See the orders"
  click Customer href "https://example.com/customers" "See the customers" _blank
```

`callback Class "function"` names a function for the page to run, and `click Class call function(arguments)` names one with its arguments. Each takes a tooltip as well. The drawing runs nothing itself: the class carries the name as `data-callback` and the arguments as `data-callback-args`, for the page to act on.

```dgrm
class
  class Order
  class Customer
  Customer --> Order
  callback Order "showOrder" "Open the order"
  click Customer call showCustomer(42, true)
```

## Title and accessibility

A title comes from front matter, the block between two `---` lines before the header. `accTitle` and `accDescr` give the drawing a name and a description for a screen reader, and are not drawn.

```dgrm
---
title: Order model
---
class
  accTitle: The classes of an order
  accDescr: A customer places orders, and an order is made of line items.
  Customer "1" o-- "*" Order
  Order *-- LineItem
```

A description of several lines is written `accDescr {`, its lines, and `}`.

## Text

In a class's label, a relationship's label, and a note, `<br>` or `\n` starts a new line. In text in quotes, an entity code is its character: `#quot;` is a quotation mark and `#9829;` a heart. Text in quotes may run over several lines of the source.

```dgrm
class
  class Customer["A customer<br>#40;paying#41;"]
  Customer --> Order : places<br>and pays for
```

## Comments

`%%` starts a comment that runs to the end of its line. A comment on a line of its own may come anywhere, a class body included. A comment may also follow a statement that ends in a name or in quotes.

```dgrm
class
  %% the part that ships
  class Order {
    %% set when the order is placed
    +UUID id
  }
  Order *-- LineItem %% an order owns its items
```

After a label, a member, a style declaration, or `accTitle` and `accDescr`, `%%` is part of the text.

## Statements

| Statement | Meaning |
|-----------|---------|
| `class A` | A class |
| `` class `Any name` `` | A class whose name holds anything |
| `class A["Text"]` | A class that shows `Text` |
| `class A~T~` | A class with a type parameter |
| `class A { … }` | A class with its members, one to a line |
| `A : member` | One member of `A` |
| `+`, `-`, `#`, `~` before a member | Public, private, protected, package |
| `*`, `$` after a member | Abstract, static |
| `class A <<interface>>`, `<<interface>> A`, `A : <<interface>>` | An annotation. Also `<<interface>>` on a line of a body |
| `A --> B` | A relationship. A line, `--` or `..`, with `<\|`, `\|>`, `*`, `o`, `<`, `>`, `()`, or nothing at each end |
| `A "1" --> "*" B` | A relationship with a cardinality at each end |
| `A --> B : text` | A relationship with a label |
| `Name ()-- A`, `A --() Name` | An interface that `A` provides |
| `namespace N { … }` | A namespace. Also `namespace N.M { … }` and `namespace N["Text"] { … }` |
| `note "text"` | A note for the diagram |
| `note for A "text"` | A note for a class |
| `direction LR` | The flow: `TB`, `TD`, `BT`, `LR`, `RL` |
| `classDef name property:value,…` | A named set of style declarations |
| `class A:::name` | A class that takes it |
| `cssClass "A,B" name` | The classes that take it |
| `style A property:value,…` | Declarations on a class directly |
| `link A "url" "tooltip" _blank`, `click A href "url" "tooltip" _blank` | A link on a class |
| `callback A "function" "tooltip"`, `click A call function(arguments) "tooltip"` | A function for the page to run |
| `accTitle: text`, `accDescr: text`, `accDescr { … }` | The accessible name and description |

Keywords are lower case.

## Mermaid

The library reads Mermaid's class diagram syntax, as of Mermaid 12.4.0, and means the same by it. Mermaid's first lines, `classDiagram` and `classDiagram-v2`, are read as `class` is, each alone on its line. [Mermaid compatibility](../guide/mermaid.md) covers what holds for every type.

It differs on purpose in one place:

- Two bare words where a class name goes, as in `Foo Bar --> Baz`, are an error. Mermaid joins them into `FooBar`.

These are read and change nothing:

- A class name on a line of its own. It is reported as a warning, where Mermaid is silent.
- A `style`, `cssClass`, `link`, `callback`, or `click` for a class that is never declared. Each is reported as a warning, where Mermaid is silent.
- An annotation after a class's first. It is not drawn, as in Mermaid.

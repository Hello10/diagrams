# Sankey

A Sankey diagram shows where a quantity goes: pay into a budget and out to its costs, visitors through the steps of a funnel. Each flow is a band as thick as its value.

```dgrm
sankey
Salary,Budget,3000
Freelance,Budget,500
Budget,Rent,1200
Budget,Food,600
Budget,Savings,1700
```

## The header

The first line is `sankey`, alone on its line. The rows start on the next line.

## Rows

A row is one line of three fields with commas between them: `source,target,value`. It is a flow of `value` from the node named `source` to the node named `target`.

```dgrm
sankey
Orders,Shipped,80
Orders,Cancelled,20
```

A node exists once a row names it, as a source or as a target. Nothing else declares one. A node that is the target of one row and the source of another has flows in and flows out.

```dgrm
sankey
Orders,Shipped,80
Orders,Cancelled,20
Shipped,Delivered,74
Shipped,Returned,6
```

The same source and target in two rows are two flows, and each is drawn as a band of its own.

```dgrm
sankey
Solar,Grid,40
Solar,Grid,10
Wind,Grid,60
```

## Names

A name is the text of its field: everything up to the next comma, less the spaces at either end. It keeps the spaces inside it. A name holds printable ASCII: unaccented letters, digits, spaces, and punctuation. A name with a `,` or a `"` in it goes in quotes.

```dgrm
sankey
Card payments, Net revenue, 9200
Bank transfers (EU & UK), Net revenue, 2800
Net revenue, Payroll, 7000
Net revenue, Tools + hosting, 5000
```

A name is drawn as it is written. `<br>`, entity codes, and markdown are text like any other.

A field with nothing in it names a node with no name.

## Quoted names

A name that holds a comma goes in double quotes. The quotes take in the whole field: the opening quote is the first character after the comma, or the first of the line, and the closing quote comes straight before the next comma.

```dgrm
sankey
Income,"Rent, utilities",1250
Income,"Food, drink",520
Income,Savings,1200
```

Inside the quotes, a quote is written twice.

```dgrm
sankey
Budget,"""Fun"" money",450
Budget,Savings,1200
```

A quoted name may run over several lines, and is drawn on one. Any field may be quoted, the value too.

## Values

A value is a number, zero or more: `7`, `0.597`, `.5`, `1e3`.

```dgrm
sankey
Grid,Homes,70.5
Grid,Industry,1.2e2
Grid,Losses,.5
```

Every value is drawn at one scale, so the thickness of a band is its value anywhere in the diagram. A band too thin to see at that scale is drawn as a hairline.

Text after the number is passed over, and is reported as a warning: `12 units` is 12.

## Columns

The nodes stand in columns, and a flow runs from left to right. A node's column is as far along as the longest run of flows that reaches it. A node with no flow out of it stands in the last column, so the ends of the flow line up.

```dgrm
sankey
Visits,Signed up,400
Visits,Left,600
Signed up,Trial,300
Signed up,Left,100
Trial,Paid,120
Trial,Left,180
```

A band whose target is more than one column on runs level through the columns between, clear of the nodes there.

A Sankey flows one way. A row from a node to itself is an error, and so is a row that closes a loop, such as `B,A,5` after `A,B,5`.

## Nodes and totals

A node is drawn as a bar, with its name and its total beside it. The total is the larger of what flows into the node and what flows out, to two decimals. The bar is as tall as the total.

```dgrm
sankey
Salary,Budget,3000
Budget,Rent,1200
Budget,Food,600.5
Budget,Savings,1100
```

Here 3000 flows into `Budget` and 2900.5 flows out, so its total is 3000.

Each node takes the next of the theme's `series` colours, in the order the nodes are first named. A band is in the colour of its source, and see-through, so one band shows through another where they cross. Names and totals are in the text colours.

## Title

A title comes from front matter, the block between two `---` lines before the header.

```dgrm
---
title: Where a month's pay goes
---
sankey
Salary,Budget,3000
Budget,Rent,1200
Budget,Food,600
Budget,Savings,1200
```

Front matter is the one place a title is written. After the header, every line that is not blank or a comment is a row, so a line that starts with `title`, `accTitle`, or `accDescr` is read as a row.

## Comments and blank lines

A line that starts with `%%` is a comment. A comment or a blank line may come anywhere among the rows, and neither changes the diagram.

```dgrm
sankey
%% what comes in
Salary,Budget,3000

%% what goes out
Budget,Rent,1200
Budget,Savings,1800
```

A comment takes a line of its own. After a row's value, `%%` is text after the number.

## What is an error

Each of these is reported with its line and column. A row that is an error is left out, and the rest of the diagram is still read and drawn.

| Written | Error |
|---------|-------|
| Text after `sankey` on its line | The rows start on the next line |
| No rows | A Sankey diagram has at least one row |
| `A,B` or `A` | The row stops after the target, or after the source |
| `A,B,1,2` | A row is three fields and no more |
| `A, "B",1`, `A,"B" ,1`, or `A,B"C",1` | A quoted field is quoted whole |
| `A,"B,1` | The quote is never closed |
| `A,"",1` | An empty field is left empty |
| `Café,B,1`, or a tab | A row holds printable ASCII only |
| `A,B,lots` or `A,B,` | The value is not a number |
| `A,B,-3` or `A,B,Infinity` | A value is zero or more, and finite |
| `A,A,1` | A flow goes from one node to another |
| `A,B,1` and later `B,A,1` | The second row closes a loop |

## Statements

| Line | Meaning |
|------|---------|
| `source,target,value` | A flow of `value` from `source` to `target` |
| `"a, b",target,value` | A name that holds a comma, in quotes |
| `"a ""b"" c",target,value` | Inside quotes, `""` is one quote |
| `%% text` | A comment |

## Written out

`toPlaintext` writes `sankey`, a blank line, and one row to a flow. A name goes in quotes when it holds a comma, a quote, or a line break, or starts with `%%`. A title is written as front matter.

## Mermaid

The library reads Mermaid's Sankey syntax, as of Mermaid 12.4.0, and means the same by it. Mermaid's first line, `sankey-beta`, is read as `sankey` is. [Mermaid compatibility](../guide/mermaid.md) covers what holds for every type.

It differs on purpose in these places:

- A row from a node to itself, and a row that closes a loop, are errors at that row. Mermaid reads them and then stops in its layout with "circular link".
- A value that is not a number, is negative, or is infinite is an error. Mermaid reads it and hands its layout a number it cannot place.
- A line of nothing but spaces is a blank line, and spaces may follow the header and the closing quote of a row's last field. Mermaid strips such space only at the two ends of the whole source, and rejects it anywhere else.
- A front matter title is drawn. Mermaid reads it and does not draw it.
- A node's total is always drawn beside its name. In Mermaid, `showValues` decides it.
- A band takes its source's colour. Mermaid's default blends from the source's colour to the target's.
- The size of the drawing follows what it holds. Mermaid draws every Sankey 600 by 400 unless `config` says otherwise.

These are read and change nothing:

- `config.sankey` in front matter: `width`, `height`, `linkColor`, `nodeAlignment`, `showValues`, `prefix`, `suffix`, `labelStyle`, `nodeWidth`, `nodePadding`, and `nodeColors`.

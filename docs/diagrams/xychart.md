# XY Chart

An XY chart shows values as bars and lines over two axes: sales by month, latency by release, a plan and what came of it.

```dgrm
xychart
  title "Signups against plan"
  x-axis [Jan, Feb, Mar, Apr]
  y-axis "Signups" 0 --> 400
  bar "Signups" [120, 180, 260, 340]
  line "Plan" [100, 200, 300, 400]
```

## The header

The first line is `xychart`. `vertical` or `horizontal` may follow it on that line, and sets which way the chart runs. The statements come after it, one to a line and in any order. Indentation means nothing, and is there to be read.

A chart has at least one `bar` or `line`. Everything else is optional.

## Bars and lines

`bar` and `line` each take a list of values in square brackets, with commas between them, on one line. Each is a series: a bar for every value, or a line through them with a dot on each.

```dgrm
xychart
  bar [42, 45, 51, 58, 60, 66]
```

A value is a number with an optional sign and an optional fraction: `23`, `-4.5`, `+1.3`, `.5`. A negative bar grows the other way from zero.

```dgrm
xychart
  bar [2.5, 1.2, -0.8, -1.5, .4, +3]
```

A chart holds any number of series, bars and lines together. Every series is drawn against the same y-axis. The bars of several series stand side by side at each place, and the lines are drawn over them.

```dgrm
xychart
  bar [42, 45, 51, 58]
  bar [18, 16, 20, 15.5]
  line [40, 44, 48, 52]
```

Each bar and each dot carries its place and its value as a tooltip, with the name of its series when there are several.

## Series titles

Text between the keyword and the bracket is the title of the series, and names it in the legend.

```dgrm
xychart
  bar "Subscriptions" [42, 45, 51, 58]
  bar "Services" [18, 16, 20, 15.5]
  line "Plan" [40, 44, 48, 52]
```

The legend is drawn above the plot when the chart has two or more series, or one series with a title. A series with no title is named by its kind and its number among that kind: `Bar 1`, `Bar 2`, `Line 1`.

## The x-axis

`x-axis` says what the places along the axis are. With no `x-axis`, the values of the first series are numbered from 1.

A list in square brackets names each place. These are categories. The first value of every series stands at the first category, the second at the second, and so on.

```dgrm
xychart
  x-axis [Mon, Tue, Wed, Thu, Fri]
  bar [12, 19, 15, 22, 9]
```

A category is a bare word or a string in quotes. Inside the brackets digits are text, so `[2024, 2025]` is two categories. The categories stay on the line of their axis.

```dgrm
xychart
  x-axis [2024, 2025, "2026 (est.)"]
  bar [310, 420, 560]
```

A series with more values than there are categories is reported as a warning, and the values past the last category are not drawn.

`min --> max` makes the axis a numeric range. Each series is spread evenly from `min` to `max`, however many values it has, and the axis has its ticks at round values.

```dgrm
xychart
  x-axis 0 --> 60
  line [20, 34, 51, 62, 68, 71, 72]
```

Text before the categories or the range is the title of the axis.

```dgrm
xychart
  x-axis "Minutes after launch" 0 --> 60
  line [20, 34, 51, 62, 68, 71, 72]
```

An `x-axis` with categories or a range replaces any before it. An `x-axis` with a title alone gives the axis that title and keeps its categories or range.

## The y-axis

`y-axis` takes a title, a range, or both. It is numeric, and takes no categories.

```dgrm
xychart
  x-axis [Jan, Feb, Mar, Apr]
  y-axis "Revenue ($K)" 0 --> 100
  bar [42, 45, 51, 58]
```

The range is the least the axis covers. The axis widens to hold every value drawn, and in a chart with a bar it reaches zero, since bars grow from zero. A chart of lines alone keeps to its values and its range.

```dgrm
xychart
  y-axis "Latency (ms)"
  line [128, 121, 117, 109, 104]
```

The axis has its ticks at round values, with a grid line across the plot at each. A tick's label is written in full under 10,000, as in `2,000`, and in thousands, millions, billions, or trillions on an axis that reaches it, as in `10K` and `1.5M`.

A `y-axis` with a range replaces any before it. A `y-axis` with a title alone gives the axis that title and keeps its range.

## Orientation

`xychart vertical` puts the x-axis along the bottom and the values up the left. It is what a chart is unless it says otherwise. `xychart horizontal` puts the x-axis down the left, with the first place at the top, and the values along the bottom. Its bars grow to the right.

```dgrm
xychart horizontal
  x-axis [Docs, Search, Checkout]
  bar "Trial" [42, 18, 30]
  bar "Paid" [30, 25, 12]
```

## Point labels

In a `line`, a string in quotes after a value is a label for that point. It is drawn beside the point, in the nearest place that is clear of the bars, the lines, and the other labels. A label that has to sit away from its point is joined to it by a leader, a thin grey line.

```dgrm
xychart
  x-axis [v1, v2, v3, v4, v5]
  y-axis "Latency (ms)"
  line [120, 95 "Cache added", 60, 58, 40 "New region"]
```

A label on a value of a `bar` is read and not drawn, and is reported as a warning.

## Title

`title` gives the chart a title, drawn above it.

```dgrm
xychart
  title "Weekly active users"
  line [310, 340, 372, 401]
```

A title also comes from front matter, the block between two `---` lines before the header. The `title` statement is the one drawn when a chart has both.

```dgrm
---
title: Weekly active users
---
xychart
  line [310, 340, 372, 401]
```

## Text

A title, a category, or a series title is a string in double quotes or a bare word. A bare word holds letters, digits, and `+ = * . # - _ &`. Text of more than one word goes in quotes, and so does a keyword used as text, such as `bar`. Bare words with spaces between them are joined into one word, and that is reported as a warning.

```dgrm
xychart
  title "Revenue by quarter"
  x-axis Quarter ["Q1 2026", "Q2 2026", Q3, Q4]
  y-axis Revenue 0 --> 100
  bar Actual [42, 58, 71, 97]
```

On an `x-axis` or `y-axis` line, a number outside the brackets starts a range, so a bare title ends at its first digit. A title with a digit in it goes in quotes: `x-axis "Q1"`.

In a string, an entity code is its character: `#quot;` is a quotation mark and `#9829;` a heart. A string may run over several lines, and is drawn on one. A markdown string, `` "`text`" ``, is read as a string, and drawn as plain text without its markers.

```dgrm
xychart
  title "Profit #amp; loss, 2026"
  x-axis [Q1, Q2, Q3, Q4]
  bar [12, -4, 9, 21]
```

A point's label is a plain string in double quotes.

## Accessibility

`accTitle` and `accDescr` give the drawing a name and a description for a screen reader, and are not drawn.

```dgrm
xychart
  accTitle: Signups by month
  accDescr: Signups rise every month, from 120 in January to 340 in April.
  x-axis [Jan, Feb, Mar, Apr]
  bar [120, 180, 260, 340]
```

A description of several lines is written `accDescr {`, its lines, and `}`.

## Colours

Each series takes the next of the theme's `series` colours, in the order the series are written, bars and lines counted together. Titles and labels are in the text colours, never in the colour of a series.

## Comments

`%%` starts a comment that runs to the end of its line. It may take a line of its own or follow a statement.

```dgrm
xychart
  %% figures from the March report
  x-axis [Jan, Feb, Mar]
  bar [42, 45, 51] %% thousands of dollars
```

## Statements

| Statement | Meaning |
|-----------|---------|
| `title "Text"` | The chart's title |
| `x-axis [a, "b c", d]` | The categories along the x-axis |
| `x-axis min --> max` | A numeric range along the x-axis |
| `x-axis "Text"` | The x-axis title, alone or before categories or a range |
| `y-axis "Text" min --> max` | The y-axis title, its range, or both |
| `bar [1, 2, 3]` | A series drawn as bars |
| `line [1, 2, 3]` | A series drawn as a line |
| `bar "Text" [1, 2, 3]`, `line "Text" [1, 2, 3]` | A series with a title, which names it in the legend |
| `line [1 "label", 2, 3]` | A label on a point of a line |
| `accTitle: text`, `accDescr: text`, `accDescr { … }` | The accessible name and description |

Keywords are read in any case. A statement ends at the end of its line, at a `;`, or where the keyword of the next one begins.

## Mermaid

The library reads Mermaid's XY chart syntax, as of Mermaid 12.4.0, and means the same by it. Mermaid's first line, `xychart-beta`, is read as `xychart` is. [Mermaid compatibility](../guide/mermaid.md) covers what holds for every type.

It differs on purpose in these places:

- The bars of several series stand side by side. Mermaid draws them over one another.
- A series is read the same before or after the axis statements. Mermaid places a series by the `x-axis` written above it.
- A chart with no `line` or `bar` is an error. Mermaid reads it and fails when it draws.
- A second `xychart` line is an error. Mermaid reads any number of them before the first statement.

These are read as Mermaid reads them, and each is reported as a warning:

- Bare words with spaces between them, which are joined into one word.
- A label on a value of a `bar`, which is not drawn.
- More values than categories. The values past the last category are not drawn.

These are read and change nothing:

- `config.xyChart` in front matter: `width`, `height`, `showDataLabel`, `showDataLabelOutsideBar`, `showTitle`, `showLegend`, `chartOrientation`, the font sizes and paddings, and the `xAxis` and `yAxis` settings.
- `config.themeVariables.xyChart` in front matter: `plotColorPalette`, `titleColor`, and its other colours.

Mermaid writes each value on its bar under `showDataLabel`. Here a bar has its value in its tooltip.

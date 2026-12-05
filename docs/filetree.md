# File Tree

A file tree shows the files and directories of a project, with a few words beside the ones that need them.

```dgrm
filetree
my-library/
  package.json        # name, version, and what the package exports
  README.md
  src/                # the library
    index.ts          # everything the package exports
    parser.ts
    renderer.ts
  docs/               # one page to a topic
    <topic>.md
```

## The header

The first line is `filetree`, alone on its line. The entries start on the next line.

## Entries

An entry is one line: a name. A name that ends in `/` is a directory, and any other name is a file. A directory is drawn in bold.

```dgrm
filetree
src/
README.md
```

A name is drawn as it is written. It may be a path of several parts, hold spaces, or stand for many files:

```dgrm
filetree
features/<capability>/<name>.md
My Documents/
...
```

## What a directory holds

The entries a directory holds are written under it, one level further in. A level is two spaces, or one tab.

```dgrm
filetree
app/
  src/
    main.ts
    routes/
      home.ts
  package.json
```

A file tree may start with more than one entry. Only a directory can hold entries: a name with entries under it ends in `/`.

## Descriptions

The text after a `#` says what the entry is, and is drawn beside it. Every description starts in the same column of the drawing, whatever the length of its entry.

```dgrm
filetree
src/              # the library
  index.ts        # everything the package exports
  parser.ts
docs/             # one page to a topic
```

The `#` that starts a description has a space before it. A `#` with none is part of the name, so `notes#2.md` is one name.

## Title

A title comes from front matter, the block between two `---` lines before the header.

```dgrm
---
title: The repository
---
filetree
src/
  index.ts
README.md
```

## Comments and blank lines

A line that starts with `%%` is a comment. A comment or a blank line may come anywhere, and neither changes the file tree.

```dgrm
filetree
%% the part that ships
src/
  index.ts

%% the part that does not
test/
  index.test.ts
```

## What is an error

Each of these is reported with its line and column, and the rest of the file tree is still read and drawn.

| Written | Error |
|---------|-------|
| Text after `filetree` on its line | The entries start on the next line |
| No entries | A file tree has at least one entry |
| An odd number of spaces before an entry | Indent an entry two spaces, or a tab, a level |
| An entry two or more levels further in than the one above it | An entry sits one level under its directory |
| An entry under a file | The name it sits under is a directory: end it with `/` |
| A line that starts with `#` | A description follows the entry it describes |
| A `#` with nothing after it | Expected a description after `#` |

## Written out

`toPlaintext` writes a file tree with two spaces to a level and every `#` in one column, two spaces past the longest entry.

## Mermaid

The file tree is the library's own type. Mermaid's `treeView-beta` diagram is a different syntax, and the library does not read it.

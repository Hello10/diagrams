# Git Graph

A git graph shows the history of a repository: the commits on each branch, where a branch leaves another, and where it is merged back.

```dgrm
gitgraph
  commit id: "init"
  commit id: "docs" tag: "v0.1.0"
  branch develop
  commit id: "api"
  commit id: "store"
  checkout main
  merge develop tag: "v1.0.0"
  commit id: "notes"
```

## The header

The first line is `gitgraph`. A direction and a colon may follow it, as in `gitgraph TB:`, and set which way the commits run. The colon may also be written with no direction: `gitgraph:`.

After the header comes one statement to a line. A statement may also follow the header on its line. Indentation means nothing, and is there to be read.

The statements are git commands, and they are run in the order written. The graph starts on the branch `main`, and at every statement one branch is the current one. A graph with no statements is the lane of `main` alone.

## Commits

`commit` makes a commit on the current branch. A commit is drawn as a disc on the lane of its branch, in the branch's colour, and the commits stand along the graph in the order they are made.

```dgrm
gitgraph
  commit
  commit
  commit
```

`id:` and a string give a commit its id, which is drawn beside it. A commit with no `id:` gets one of seven hex digits, worked out from its place in the graph, so the same source always draws the same ids.

```dgrm
gitgraph
  commit id: "init"
  commit
  commit id: "add sign-in"
```

A commit that takes the id of an earlier commit takes its place in the graph, and is reported as a warning.

A commit takes `id:`, `msg:`, `tag:`, and `type:`, in any order. Of an option written twice the last one counts, except `tag:`, where every one counts.

## Messages

`msg:` and a string give a commit a message. A string with no key before it is the message too. The message is the commit's tooltip.

```dgrm
gitgraph
  commit id: "init" msg: "Set up the repository"
  commit "Add the sign-in form"
```

## Tags

`tag:` and a string put a tag on a commit, drawn as a tag shape on the other side of the lane from the id. A commit takes any number of tags, stacked in the order written.

```dgrm
gitgraph
  commit id: "init"
  commit id: "docs" tag: "v1.0.0"
  commit id: "fix" tag: "v1.0.1" tag: "latest"
```

## Commit types

`type:` sets how a commit is drawn. `NORMAL` is a disc, and is what a commit is unless it says otherwise. `REVERSE` is a disc with a cross, for a commit that undoes another. `HIGHLIGHT` is a square, for a commit to draw the eye to.

```dgrm
gitgraph
  commit id: "form"
  commit id: "typo" type: REVERSE
  commit id: "session" type: HIGHLIGHT
  commit id: "tests" type: NORMAL
```

## Branches

`branch` and a name make a branch at the current commit, and make it the current branch. `checkout` and the name of a branch make that branch the current one. `switch` is `checkout` under another name.

```dgrm
gitgraph
  commit id: "init"
  branch develop
  commit id: "api"
  checkout main
  commit id: "docs"
  switch develop
  commit id: "store"
```

Each branch is a lane, in a colour of its own, with its name on a label where the lane starts and a dotted line along it. The line to a branch's first commit leaves the commit the branch was made at, and is in the new branch's colour. A branch with no commits has its lane all the same.

## Branch names

A name written bare is letters, digits, and `_`, with `-`, `.`, and `/` inside it: `develop`, `feature/sign-in`, `v1.2-rc`. A name in quotes may be anything.

```dgrm
gitgraph
  commit id: "init"
  branch feature/sign-in
  commit id: "form"
  checkout main
  branch "release 2.0"
  commit id: "notes"
```

Three kinds of name are written in quotes wherever they are used:

- One of the words `gitgraph`, `gitGraph`, `commit`, `branch`, `merge`, `checkout`, `switch`, `cherry-pick`, `NORMAL`, `REVERSE`, `HIGHLIGHT`, `LR`, `TB`, and `BT`.
- A name that starts with a digit: `42`, `2024-release`, `0.1.0`. One digit from 1 to 9 and then a `.` may start a bare name, as in `1.0.1`.
- A name that starts with `title`.

## Lane order

Lanes are drawn in the order their branches are made, `main` first. `order:` and a whole number after a branch's name place its lane: lanes run from the lowest order to the highest. `main`, and a branch that gives no order, have order 0, and branches of one order keep the order they were made in.

```dgrm
gitgraph
  commit id: "init"
  branch develop
  commit id: "api"
  branch feature order: 2
  commit id: "form"
  checkout develop
  branch hotfix order: 1
  commit id: "fix"
```

## Merges

`merge` and a branch name make a merge commit on the current branch, which joins it with the last commit of the named branch. A merge is drawn as a disc with a ring. The line from the merged branch is in that branch's colour.

```dgrm
gitgraph
  commit id: "init"
  branch develop
  commit id: "api"
  checkout main
  commit id: "docs"
  merge develop
```

A merge takes `id:`, `tag:`, and `type:`. Its id is drawn only when it is written. With a `type:`, the merge is drawn as a commit of that type.

```dgrm
gitgraph
  commit id: "init"
  branch develop
  commit id: "api"
  checkout main
  commit id: "docs"
  merge develop id: "release" tag: "v1.0.0" type: HIGHLIGHT
```

## Cherry-picks

`cherry-pick` makes a commit on the current branch that copies a commit from another branch. `id:` names the commit it copies. A cherry-pick is drawn as a disc with a pair of cherries, and a dashed grey line joins it to the commit it copied.

```dgrm
gitgraph
  commit id: "init"
  branch develop
  commit id: "api"
  commit id: "fix"
  checkout main
  commit id: "docs"
  cherry-pick id: "fix"
```

A cherry-pick is tagged with what it copied: `cherry-pick:fix`. A `tag:` of its own takes the place of that tag, and `tag: ""` leaves the cherry-pick with no tag.

To copy a merge commit, `parent:` names the one of its parents that the copy follows: the commit the merge was made on, or the commit it merged. Its tag names both, as in `cherry-pick:patch|parent:docs`, unless it has a `tag:` of its own.

```dgrm
gitgraph
  commit id: "init"
  branch release
  commit id: "notes"
  checkout main
  branch hotfix
  commit id: "fix"
  checkout main
  commit id: "docs"
  merge hotfix id: "patch"
  checkout release
  cherry-pick id: "patch" parent: "docs" tag: "backport"
```

## Direction

The direction in the header says which way the commits run: `LR` from left to right, `TB` from top to bottom, or `BT` from bottom to top. It is followed by a colon. A graph runs from left to right unless it says otherwise.

```dgrm
gitgraph TB:
  commit id: "init"
  branch develop
  commit id: "api"
  checkout main
  commit id: "docs"
  merge develop id: "release" tag: "v1.0.0"
```

From left to right, the lanes are stacked, with ids under a lane and tags over it. In `TB` and `BT` the lanes stand side by side, with ids to the left of a lane and tags to the right. The branch labels are where the commits start.

```dgrm
gitgraph BT:
  commit id: "init"
  branch develop
  commit id: "api"
  checkout main
  merge develop tag: "v1.0.0"
```

## Strings

An id, a message, a tag, and a quoted branch name are strings. A string is written in double quotes or in single quotes, on one line or several, and one kind of quote may stand inside the other. A backslash makes the character after it part of the string, so `\"` is a quotation mark, and `\n` is a line break.

```dgrm
gitgraph
  commit id: 'the "big" one'
  commit id: "it's done" tag: "say \"when\""
```

In an id, a tag, and a branch name, an entity code is drawn as its character: `#rarr;` is an arrow and `#9829;` a heart. In a branch name, `<br>` starts a new line of the label.

```dgrm
gitgraph
  commit id: "v2 #rarr; v3"
  branch "release<br>2.0"
  commit id: "notes"
```

## Title and accessibility

`title` and the text after it, to the end of the line, give the graph a title, drawn above it. The text is written without quotes. A title also comes from front matter, the block between two `---` lines before the header, and the `title` statement is the one drawn when a graph has both.

`accTitle` and `accDescr` give the drawing a name and a description for a screen reader, and are not drawn.

```dgrm
gitgraph
  title Release flow
  accTitle: How a release is made
  accDescr: Work is done on develop and merged into main for a release.
  commit id: "init"
  branch develop
  commit id: "api"
  checkout main
  merge develop tag: "v1.0.0"
```

A description of several lines is written `accDescr {`, its lines, and `}`.

```dgrm
---
title: Release flow
---
gitgraph
  accDescr {
    Work is done on develop.
    It is merged into main for a release.
  }
  commit id: "init"
  branch develop
  commit id: "api"
  checkout main
  merge develop tag: "v1.0.0"
```

## Comments

`%%` starts a comment that runs to the end of its line. It may take a line of its own or follow a statement. Inside a string, `%%` is text.

```dgrm
gitgraph
  %% main starts the graph
  commit id: "init"
  branch develop %% everyday work
  commit id: "100%% done"
```

## What is an error

A statement that cannot be run is an error at that statement. It makes nothing, and the statements after it are still run and drawn. These errors are reported once the whole source reads as git graph syntax.

| Statement | An error when |
|-----------|---------------|
| `branch` | The branch exists |
| `checkout`, `switch` | The branch does not exist |
| `merge` | The named branch is the current one, does not exist, or has no commits |
| `merge` | The current branch has no commits |
| `merge` | The two branches end at the same commit |
| `merge` | The last commit of the current branch was made on the named branch |
| `merge` | Its `id:` is the id of a commit |
| `cherry-pick` | It has no `id:`, or no commit has that id |
| `cherry-pick` | The commit was made on the current branch |
| `cherry-pick` | The commit is a merge, and no `parent:` is given |
| `cherry-pick` | `parent:` names a commit that is not a parent of the commit |
| `cherry-pick` | The current branch has no commits |

## Statements

| Statement | Meaning |
|-----------|---------|
| `commit` | A commit on the current branch |
| `commit id: "text"` | A commit with an id |
| `commit msg: "text"`, `commit "text"` | A commit with a message |
| `commit tag: "text"` | A commit with a tag. `tag:` may be written several times |
| `commit type: REVERSE` | How the commit is drawn: `NORMAL`, `REVERSE`, `HIGHLIGHT` |
| `branch name` | A branch at the current commit, made the current branch |
| `branch name order: 2` | The same, with the place of its lane |
| `checkout name`, `switch name` | Makes a branch the current one |
| `merge name` | A merge of the named branch into the current one. Takes `id:`, `tag:`, `type:` |
| `cherry-pick id: "text"` | A copy of that commit on the current branch. Takes `tag:` |
| `cherry-pick id: "text" parent: "text"` | A copy of a merge commit |
| `title text` | The graph's title |
| `accTitle: text`, `accDescr: text`, `accDescr { … }` | The accessible name and description |

Keywords, option names, types, and directions are read in the case shown.

## Mermaid

The library reads Mermaid's git graph syntax, as of Mermaid 12.4.0, and means the same by it. Mermaid's first line, `gitGraph`, is read as `gitgraph` is. [Mermaid compatibility](../guide/mermaid.md) covers what holds for every type.

It differs on purpose in these places:

- A message is the commit's tooltip. Mermaid reads it and draws nothing.
- A commit written without an id gets the same id every time, from its place in the graph. Mermaid's are random.
- Commit ids are drawn level. Mermaid turns them 45° by default.
- Text after `accTitle:` or `accDescr:` runs to the end of its line, so a `%%` there is part of the text. Mermaid ends the text at it.

What Mermaid refuses, the library refuses: every row of the table of errors above is a case Mermaid stops at. A commit id used twice is read as Mermaid reads it, and reported as a warning.

These are read and change nothing:

- `config` in front matter and in an `init` directive: `showBranches`, `showCommitLabel`, `rotateCommitLabel`, `mainBranchName`, `mainBranchOrder`, and `parallelCommits`. The first branch is `main` and has the first lane, branch labels and commit ids are always drawn, and each commit has a place of its own along the graph. A graph that renames its first branch with `mainBranchName` is an error at the first statement that uses the new name.
- The theme variables `git0` to `git7`. Lanes take the theme's `series` colours.

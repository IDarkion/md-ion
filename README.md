# md-ion

Live Markdown for [Pulsar](https://pulsar-edit.dev). Notes open already rendered and you write right there: only the line under the cursor shows its Markdown, the rest stays rendered.

![md-ion showing a note in Pulsar](https://raw.githubusercontent.com/IDarkion/md-ion/main/docs/screenshot.png)

Part of the Ion family, and it also works in [Ion Code](https://github.com/IDarkion/ion-code).

## Features

- **Rendered while you write.** `.md` files open in their own tab, built on [CodeMirror 6](https://codemirror.net). Headings, lists, quotes, tables, images and code blocks stay rendered; the line you are on shows its Markdown so you can edit it. `Esc` renders everything again.
- **Preview | Source.** One click (or `Ctrl+Alt+M`) shows the whole note as plain Markdown, and back.
- **Toolbar** with what you use every day: headings, bold, italic, strikethrough, inline code, clear formatting, links, `[[wikilinks]]`, bullet, numbered and task lists, quotes, code blocks, tables, rules, today's date and find.
- **Status bar:** words, characters, lines and reading time (of the selection when there is one), encoding and line endings.
- **Wikilinks.** `[[Note]]`, `[[Note|alias]]` and `[[Note#Heading]]` open the note. They are looked up inside the folders of the open project; a link to a note that doesn't exist offers to create it.
- **Callouts:** `> [!note] Title`, `> [!tip]`, `> [!warning]`… with an icon and a color for each type. `> [!warning]-` starts folded.
- `==highlight==`, `%%hidden comments%%` and footnotes (`[^1]`, click to jump to the note and back).
- **Typing helpers:** brackets and quotes close by themselves, and typing `*`, `_`, `=` or `~` with text selected wraps it.
- **Right-click menu** with Format, Paragraph (headings 1–6, lists, quote) and Insert (table, callout, footnote, code block, rule, date).
- **Images:** paste a screenshot or drop an image file and it is saved next to the note (in `Resource/` by default) and linked. Images can be resized from their corner and zoomed.
- ```` ```csv ```` blocks are drawn as tables, with a color per column.
- Keeps the file as it was: Windows-1252 notes are saved back in Windows-1252, line endings and BOM are kept, and saving without changes doesn't rewrite the file.

## Install

In Pulsar: **Settings → Install**, search for `md-ion`. Or from a terminal:

```
ppm install md-ion
```

md-ion opens every `.md`, `.markdown` and `.mdown` file. To edit one as plain text in Pulsar's own editor, use **md-ion: Open As Text** from the command palette.

## Settings

| Setting | Default | What it does |
|---|---|---|
| Rainbow csv blocks | on | Colors each column of ```` ```csv ```` blocks |
| Image folder | `Resource` | Folder, next to the note, where pasted or dropped images are saved |
| Image link style | `markdown` | `![](Resource/img.png)` or `![[Resource/img.png]]` |
| Page view | on | Shows the note as a page with a border and shadow |
| Maximum text width | 820 | In pixels; 0 = no limit |

## Commands

| Command | Shortcut |
|---|---|
| `md-ion:toggle-code` | `Ctrl+Alt+M` |
| `md-ion:find` | `Ctrl+F`, `Ctrl+H` |
| `md-ion:bold`, `md-ion:italic`, `md-ion:inline-code` | `Ctrl+B`, `Ctrl+I`, `Ctrl+E` |
| `md-ion:comment` | `Ctrl+/` |
| `md-ion:strikethrough`, `md-ion:highlight`, `md-ion:clear-formatting` | |
| `md-ion:heading-1` … `md-ion:heading-6`, `md-ion:body` | |
| `md-ion:bullet-list`, `md-ion:numbered-list`, `md-ion:task-list`, `md-ion:quote` | |
| `md-ion:insert-table`, `md-ion:insert-callout`, `md-ion:insert-footnote`, `md-ion:insert-code-block`, `md-ion:insert-horizontal-rule`, `md-ion:insert-date` | |
| `md-ion:open-as-text` | |
| `md-ion:reindex-links` | |

## Compatibility

Every release is tested, hidden and with only md-ion installed, on these five builds before it is published:

- **Pulsar 1.133.1** (the current stable release, Electron 32)
- **Pulsar rolling 1.133.2026120923** (Electron 37)
- **Ion Code 0.1.5** (Pulsar 1.133.1 on Electron 45)
- **Ion Code Lite** (Pulsar 1.133.1 on Electron 45)
- **Ion Code Nightly 0.1.5** (Pulsar rolling on Electron 46)

The checks: the package activates, a note opens rendered, highlights, comments, footnotes and callouts render, brackets close and selections wrap, the toolbar, right-click menu and commands edit the text as expected, settings apply, wikilinks are found inside the project and not outside it, and there are no warnings or console errors. Version 0.9.0 passes all of them on all five.

## Related

- [pdf-ion](https://github.com/IDarkion/pdf-ion): lightweight PDF viewer.
- [html-ion](https://github.com/IDarkion/html-ion): live viewer for self-contained HTML pages.
- [Ion Code](https://github.com/IDarkion/ion-code): a portable editor based on Pulsar.

## Credits

Built on [CodeMirror 6](https://codemirror.net) and [Lezer](https://lezer.codemirror.net) by Marijn Haverbeke and contributors (MIT).

## License

MIT. See [LICENSE](LICENSE).

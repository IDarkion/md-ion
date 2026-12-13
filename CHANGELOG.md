# Changelog

## 0.9.1

- Fix: `[[wikilinks]]` to notes in the project were not found when Pulsar started with no folder open (the file index never rebuilt after a folder was added).

## 0.9.0

First release on the Pulsar package registry.

- `.md` files open rendered in their own tab, built on CodeMirror 6. Only the line under the cursor shows its Markdown; the rest stays rendered while you type.
- Toolbar: line type, headings, bold, italic, strikethrough, inline code, clear formatting, links, `[[wikilinks]]`, lists, tasks, quotes, code blocks, tables, rules, today's date, find, and a **Preview | Source** switch (`Ctrl+Alt+M`).
- Status bar: words, characters, lines, reading time, encoding and line endings.
- `==highlight==`, callouts (`> [!note]`, `> [!warning]-` folded, 8 colors with icons), hidden `%%comments%%`, and clickable footnotes (`[^1]`).
- `[[wikilinks]]` to other notes, looked up only inside the folders of the open project. A link to a note that doesn't exist offers to create it.
- Brackets and quotes close by themselves; typing `*`, `_`, `=` or `~` with text selected wraps it.
- Right-click menu with **Format**, **Paragraph** and **Insert** submenus.
- Paste or drop images: they are saved next to the note (in `Resource/` by default) and linked.
- ```` ```csv ```` blocks are drawn as tables, with a color per column.
- Windows-1252 notes are detected and saved back in the same encoding.
- Tested on Pulsar 1.133.1 (Electron 32), Pulsar rolling 1.133.2026120923 (Electron 37), Ion Code and Ion Code Lite (Electron 45) and Ion Code Nightly (Electron 46): all checks pass on all five. See *Compatibility* in the README.

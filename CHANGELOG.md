# Changelog

All notable changes to Slate are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Import CSV, in the toolbar. Pick a `.csv`, `.tsv` or `.txt` file and it becomes a new table on the current canvas, named after the file (with a number added if a table already has that name), its first row the header. Commas, semicolons and tabs are recognised, and a quoted field may hold any of them or a line break. Each field is read as if it had been typed, so numbers, dates and TRUE or FALSE get their types, numbers by the file's own convention: 1,234.5 in a comma-separated file, 1.234,5 in a semicolon-separated one, as spreadsheets in Italy, Germany or France save them, whatever region the computer is set to. Dates are read day-first or month-first by their column: one date such as 25/12/2026, which can only be day-first, settles the whole column, and the computer's region decides when no date in it does. A field starting with `=` stays text rather than becoming a formula. One undo removes the table. A file over 20 MB or 250,000 cells, an empty file, or one with a quoted field that is never closed is refused with the reason. A file saved as UTF-8 or UTF-16 is read as such, and any other file as Windows-1252, the encoding Excel on Windows uses, so accented letters, curly quotes and € come through.
- A CSV can be opened like a Slate file: from Open (Ctrl+O), by double-clicking it, or with Open with. It opens as a new, unsaved document holding the file as one table, and the first save offers a `.slate` file of the same name beside it, so the CSV itself is never overwritten. Slate is listed under Open with for `.csv` and `.tsv` files, without making itself their default app.
- Dates can be typed or imported with the month named, in English or the computer's language (4 March 2026, March 4, 2026, 4 marzo 2026, 4-Mar-26), with Japanese, Chinese or Korean labels (2026年3月4日), or with a two-digit year (04/03/26), read as Excel reads it: 00 to 29 as 2000 to 2029, 30 to 99 as 1930 to 1999.

### Changed

- Large tables stay quick. A table draws only the rows on screen, plus a few either side, so one of thousands of imported rows pans and zooms as smoothly as a small one. A screen reader still reads each row by its real number and the table's full row count, not by its place among the rows drawn.
- Undo keeps fewer steps for a very large document. It still goes back up to 100 steps, but once those steps take more than 256 MB of memory the oldest are dropped, so editing a table of hundreds of thousands of cells cannot run Slate out of memory. The latest step is always kept.
- Moving the active cell with the arrow keys, Tab or Enter past the top or bottom of the window pans the canvas to keep it in view.
- The release schedule in the README says what happens when a quarter has nothing new: there is no release, rather than one with nothing in it.
- The Open and Save dialogs no longer offer All Files. It only listed files Slate would refuse to open or save, so each dialog now shows just the files it can use.

### Fixed

- Opening a file, from Open or by double-clicking it, now asks first when the current document has unsaved changes. It used to replace the document and lose them without a word.
- A new window no longer says "Unsaved changes" before anything is done in it, and New only asks for confirmation when there is something unsaved to lose.
- A row whose cells are all empty is as tall as the rows around it. It used to be 1 px shorter.
- A file handed to Slate as a link (`file:///home/you/Q1%20book.slate`), as some Linux file managers do when a file is double-clicked, now opens. Only a plain path used to work.
- A workbook too large to save now says so, and that the limit is 50 MB. It used to say Slate could only read and write .slate files.
- Decimals follow the region the computer is set to. Where a decimal is written with a comma, as in Italy, Germany or France, typing or pasting 1,5 now gives the number 1.5 instead of text, 12,5% a percent, and decimals show and edit as 1,5. Numbers grouped in thousands, such as 1,234,567 in the US or 1.234.567 in Italy, are numbers too, and so are numbers grouped the way India writes them, such as 1,23,456. Euro and dollar amounts keep their own convention everywhere, and a saved file opens with the same values in any region.
- Opening a cell to edit it and pressing Enter no longer changes its type. A $12.50 came back as a plain 12.5, 50% as 0.5, TRUE as 1 and 2.0 as 2.

## [2.1.0] - 2026-11-17

### Added

- The release schedule in the README: a feature release every quarter, and fixes for urgent bugs within 7 days.
- Show all, beside the zoom controls, or ⌘1 (Ctrl+1 on Linux). It brings every table, text box and chart on the canvas into view, zooming out as far as 50% to fit them. Content still too big at 50% is shown from its top-left corner. Show all is not an edit: it leaves nothing to undo or save.
- Stepper cells. Choose Stepper from the cell type menu and each selected cell holds a number from 0 to 100. Select one and two buttons appear beside its number: click them to step it down or up by 1, or press Alt+Down or Alt+Up to step every stepper in the selection. A button turns off at the end of the range, and an empty stepper's first step takes it to its minimum. A panel beside the table sets the selected steppers' minimum, maximum and step; a value the new range leaves out moves to its nearer end, and one undo puts it all back. Typing any number within the range keeps it, decimals included; typing anything else, such as 150 in a 0 to 100 stepper, keeps what was typed and makes the cell an ordinary one. Formulas read a stepper as its number and skip empty ones. Making a cell a stepper keeps a number within its range, makes an empty cell an empty stepper, and leaves anything else as it is. A formula cell set to Stepper shows its result as a plain number. Copying, pasting and filling keep steppers as steppers; a fill repeats them rather than counting on. Files that contain stepper cells cannot be opened by earlier versions of Slate.
- Star rating cells. Choose Star rating from the cell type menu and each selected cell shows five stars. Click a star to give that many, and click the same star again to clear the rating. With star ratings selected, type 1 to 5 to rate them all, or 0 or Delete to clear them. Clicking elsewhere in the cell only selects it. Formulas read a rating as its number, and skip cells nobody has rated, so `=AVERAGE` gives the average of the ratings actually given. Making a cell a star rating turns a whole number from 1 to 5 into that many stars, an empty cell or 0 into an unrated one, and leaves anything else as it is. A formula cell set to Star rating shows its result as stars that cannot be clicked, or as a plain number when it is not a whole number from 0 to 5. Files that contain star rating cells cannot be opened by earlier versions of Slate.
- Checkbox cells. Choose Checkbox from the cell type menu and each selected cell shows a box; an empty cell starts unticked. Click the box to tick or untick it, or select checkboxes and press Space to set them all to the opposite of the active one. Clicking elsewhere in the cell only selects it. A checkbox holds TRUE or FALSE, so formulas such as `=IF(B2, "Done", "To do")` can read it, and typing TRUE or FALSE into one ticks or unticks it. Deleting a checkbox's contents unticks it rather than removing the box; change the cell's type to remove it. Making a cell a checkbox ticks it for TRUE or any number other than 0, and leaves other text as it is. A formula cell set to Checkbox shows its result as a box that cannot be clicked. Typing TRUE into an ordinary cell still gives plain TRUE, not a checkbox. Files that contain checkbox cells cannot be opened by earlier versions of Slate.
- Move cells by dragging, the way Numbers does it. Press and hold a selection until it lifts, drag it, and let go where it should land; Escape puts it back. Moved formulas keep pointing at the cells they used, references to the moved cells follow them (from other tables and charts too), and a reference to a cell the block lands on becomes `#REF!`. Merged cells move whole: a selection that covers part of one takes in all of it, and a merged cell the block lands on is unmerged.
- A date cell type. Type `2026-03-04`, or a date written in your system's day/month order such as `04/03/2026`, and the cell holds a date: shown in that same order, right-aligned, and usable in arithmetic. A date plus 7 is a week later, and one date minus another is the number of days between them. Files that contain date cells cannot be opened by earlier versions of Slate.
- The fill handle continues series. Drag a single date and it counts on a day per cell, or back when filling up or left. Two or more numbers or dates with a constant step carry on that step, so 1 and 3 continue 5, 7, 9 and two dates a week apart continue weekly. A single number, or values with no steady step, still repeat as before.
- `DATE(year, month, day)`, `YEAR`, `MONTH` and `DAY` formula functions. `TODAY()` now returns a date rather than text.
- Chart labels are shown the way their cells are, so a date axis reads as dates and a price axis carries its currency.
- New rows extend calculated columns. When the two rows above a new row hold the same formula, relative to their rows, the new row gets it too, along with its formatting. This works for rows added with the add-row handle and rows inserted between others.
- Double-click the fill handle to fill the selection down to the bottom of the data beside it, or to the bottom of the table if there is none.
- Absolute references. `$A$1`, `A$1` and `$A1` anchor the column, the row, or both, so they stay fixed when a formula is filled or pasted elsewhere.

### Changed

- New colours in both themes. The greys have a slight blue tint, the highlight colour is a deeper blue, and each layer has its own shade: the canvas sits behind tables and charts, and menus sit above them. In the light theme, tables no longer sit white on a white canvas. All text now meets the WCAG AA contrast minimum (4.5:1) on every background it appears on.
- The cell type tag in the formula bar and in the cell type menu is grey for every type. Its label already names the type, and the six colours it had meant nothing on their own.
- The "Unsaved changes" notice in the tab bar is grey instead of amber, so yellow now only ever marks a note.
- Menus, toolbars and cells use 13px text, up from 12px, and the spacing around controls follows one 4px grid.
- The toolbar has two rows. The top row creates, opens and saves files, adds tables, text boxes and charts, and switches the theme. The row below formats what is selected, with the controls in the same order for cells and text boxes, so Bold is in the same place for both. With nothing selected the formatting controls stay in place, turned off, so selecting a cell no longer moves anything. With a text box selected the row shows only the controls that apply to text boxes. The font box keeps one width whatever font is chosen. New, Open, Save, Merge and Unmerge show as icons, with their names on hover. Toolbar buttons now have names that screen readers announce, and bold, italic and alignment report whether they are on. The text and fill colour buttons remember the last colour you used, on cells and text boxes alike.
- A range a formula or chart refers to is outlined once around its outside, instead of with a box around every cell in it.
- Tables have a plain title bar instead of a coloured one, and no drop shadow; the table you are working in is outlined in the highlight colour. Selected row and column headers are tinted rather than filled, and the add-row and add-column handles show a plus.
- Menus, dropdowns and pop-ups share one shadow and one row height, and menu items are in sentence case ("Insert row above"). Charts and the current canvas tab no longer have a shadow, and colour swatches are outlined on hover instead of growing.
- An empty canvas offers Add table and Add text box buttons instead of telling you where to click.
- The add-canvas button sits right after the last tab, and the tab bar's icon buttons have names screen readers announce.
- Charts use the app's font, lighter gridlines and round legend keys. An empty chart shows a chart icon instead of an emoji, and the delete buttons on charts and text boxes, and the chart panel's add and remove buttons, have names screen readers announce.
- Decimal and percent numbers show at most two decimals, so `=AVERAGE` of three cells shows 0.67 rather than 0.6666666667, and a typed 3.14159 shows 3.14. The full number is kept and used in formulas, and the toolbar's decimal buttons show more or fewer digits.
- Filling or pasting a formula now shifts its references into other tables as well, so `=Sales::B2` filled down becomes `=Sales::B3`. Anchor the reference with `$` to keep it fixed.

### Fixed

- Save As (⇧⌘S) overwrote the open file without asking once it had been saved, so there was no way to save a copy. It now always asks where to save, starting from the open file's name and folder, and you carry on working in the copy. Cancelling leaves everything as it was.
- ⌘Z while typing in a cell, the formula bar, a name or a text box now takes back the typing. Before, it undid the last change to the spreadsheet instead, leaving the typing in place. Outside a text field, ⌘Z still undoes the spreadsheet.
- Undo could wipe out a file you had just opened. Undo went on past the moment the file was opened and brought back whatever was on screen before it, usually the empty table Slate starts with, so every table seemed to vanish; saving then wrote that empty canvas over the file. Opening a file or starting a new one now begins a fresh undo history.
- A file saved while the canvas was panned away from its tables opened looking empty, as if the tables had been deleted. The tables were in the file all along, only out of view. A file now opens with its tables in view whenever none would be on screen; a file whose saved view shows any of them still opens exactly as it was saved.
- The arrow beside the text, fill and border colour buttons had no name, so screen readers announced it only as "button". It is now named, for example "Fill color options", and says whether its palette is open.
- The formula bar, chart title and chart reference fields showed a pointing hand instead of a text cursor, so they looked like buttons rather than places to type.
- Toolbar buttons that do nothing yet, such as the colour buttons before a cell is selected or the decimal buttons on a text cell, now look turned off. Before, they looked the same as working buttons and lit up on hover.
- In a narrow window the right end of the toolbar, the theme switch included, was cut off with no way to reach it. Both toolbar rows now fit the smallest window.
- The cells a chart reads were outlined, and its series marked in the chart panel, in colours that did not match the lines it drew: the second series' cells were red while its line was orange. Each series is now outlined in its own line colour.
- Typing a new name for a table while one of its cells is selected now types into the name. Before, each key went to the selected cell instead, opening it for editing and leaving the name unchanged.
- Adding up TRUE/FALSE values gives a number. `=SUM` over a column of checkboxes now shows how many are ticked, and `=AVERAGE` the share that are, where before both showed TRUE. `=TRUE+TRUE` is 2 and `=-TRUE` is -1. A checkbox that has never been ticked now counts as FALSE in formulas, the same as one that was ticked and unticked. A formula that only refers to a checkbox, such as `=B2`, or compares values, such as `=A1>5`, still shows TRUE or FALSE.
- Copying, pasting and filling cells keeps their type. Before, `$5` pasted as `5` and `50%` as `0.5`, and a number in a cell set to Text pasted as a number again. A formula cell given a type, such as a percentage, keeps it too.
- On macOS, opening a `.slate` file after closing Slate's last window now brings the window back with the file in it. Before, Slate stayed in the Dock without a window, and the file only appeared after clicking the Dock icon.
- On macOS, saving a file kept in Desktop, Documents or Downloads no longer fails with "Slate does not have permission to use that file", and no longer leaves a `.slate.tmp` file beside it. macOS can allow Slate to change the file you opened without allowing it into the rest of that folder. Slate could then create the safe-save temporary file but never use or remove it, so it stayed beside the file until moved to the Bin. Slate now checks the folder first and, when macOS refuses it, saves directly to the file without creating one. A crash in the middle of that save can leave the file incomplete, which the temporary file otherwise prevents. A `.slate.tmp` left behind by an earlier save holds that save's contents and can be deleted.
- Dates are read and shown in the day/month order of your system's region, not its language. On a Mac set to English (US) with a European region, `13/11/2026` was not recognised as a date and `12/11/2026` was read as 11 December. Dates entered that way before this fix are still held as the wrong day, and now show as such (11/12/2026), so they can be found and retyped.
- Choosing a type from the toolbar now applies it to every selected cell in one step, and one undo puts them all back. Before, only the active cell changed. Text that holds a number or date converts to it; other text, such as a header row in the selection, stays text, and empty cells are left alone.
- Recalculation no longer slows down exponentially as chains of dependent formulas get longer. A chain of 25 formulas used to freeze the app.
- Filling up or left from a multi-cell selection now continues the pattern backwards from the source. Before, the cell next to the source could repeat the source's own first value.
- Inserting or deleting a row or column now updates every formula and chart that points into the table. References past the change move with their cells, a range grows or shrinks to match, and a reference to a deleted cell becomes `#REF!`. Before, references kept their old coordinates and silently read different cells.
- Reordering or sorting rows and columns now updates references from other tables and from charts as well, so they keep pointing at the same cells.
- Filling or pasting a formula no longer rewrites a table name that looks like a cell reference: `Q1::A1` used to become `Q2::A1`. The same went for the end of a cross-table range and for names with underscores, such as `my_table1`.
- Shift-clicking cells no longer highlights the text of every column in between, and dragging a selection to move it no longer fails midway. Cells were open to the browser's own text selection, which ran across the table and turned the drag into a text drag.
- Two release runs can no longer overlap, so a release's installers always come from the commit its tag points at.
- A failed release can only be finished by re-running it. A later commit with the same version now stops with an error instead of shipping its own installers under the earlier commit's tag.

## [2.0.1] - 2026-08-28

### Removed

- macOS binaries. Releases now carry Linux packages only. macOS users can still build from source with `npm run build:mac`.

## [2.0.0] - 2026-08-28

### Changed

- Updated Electron to 44.

### Removed

- Windows builds.
- Intel Mac builds. macOS releases are Apple Silicon only.

### Security

- Updated the security reporting policy.

## [1.3.1] - 2026-06-05

### Added

- A warning before closing with unsaved changes, since Slate does not autosave.

### Security

- Updated dependencies, including Vitest 4.1.0.

## [1.3.0] - 2026-03-27

### Changed

- The window size scales with the screen instead of using a fixed size.
- The custom title bar was replaced by the native one.
- New icons.

## [1.2.9] - 2026-03-17

### Changed

- Rewrote the app in TypeScript on electron-vite, as part of a large internal refactor.

### Fixed

- Corrupted text in the toolbar.

### Security

- Updated dependencies to fix vulnerabilities.

## [1.2.8] - 2026-03-08

1.2.0 to 1.2.8, released from 2026-02-23 to 2026-03-08. Before 1.2.9, the version was bumped on almost every
commit, so these releases are written as one, and each line names the version it came in.

### Added

- Undo (1.2.0).
- The OS recognizes `.slate` files and can open them with Slate by default (1.2.0), with a custom file icon (1.2.1) and a Windows file icon (1.2.8).
- Percentage format and configurable decimal places (1.2.2).
- Row and column reordering by drag and drop (1.2.4).
- Column sorting in ascending and descending order (1.2.7).
- URL and link support in cells (1.2.8).
- Slate is now open source under the MIT license (1.2.8).

### Changed

- Reduced cell opacity and removed the default text color on result cells (1.2.2).
- Multi-selecting rows and columns now uses Shift + click only, to make room for reordering (1.2.4).
- New icons (1.2.3, 1.2.5).

### Fixed

- Renaming a table no longer resets the chart series that use it (1.2.3).
- Empty rows and columns can be removed by dragging, not only created (1.2.4).
- Formulas across external tables (1.2.6).
- Formula bar styling (1.2.6).

### Security

- Security fixes (1.2.2).

## [1.1.9] - 2026-02-23

1.1.0 to 1.1.9, released from 2026-02-16 to 2026-02-23, written as one in the same way.

### Added

- Charts, initially unstable (1.1.0). Individual cells can be selected as chart data (1.1.5), and radar charts were added (1.1.8).
- Copy, cut and paste across multiple cells (1.1.1).
- Small sticky notes on cells (1.1.2).
- Cross-table and cross-canvas cell references, with a button for easier formula selection (1.1.3).
- Automatic sum when selecting cells for a formula (1.1.4).
- Highlighting of the cells a formula uses (1.1.7).
- Selecting and deleting several rows and columns at once, and handles on the bottom and right of tables that add rows and columns by dragging (1.1.9).

### Changed

- Better styling (1.1.4).
- Smaller minimum cell width (1.1.7).

### Fixed

- Cross-canvas formulas (1.1.6).
- The chart grid in dark mode, and series and dataset issues in charts (1.1.8).

## [1.0.9] - 2026-02-16

1.0.0 to 1.0.9, released from 2026-02-09 to 2026-02-16, written as one in the same way.

### Added

- Initial release (1.0.0).
- Merging and unmerging rows and columns (1.0.2).
- Cell types (1.0.3).
- Cell and text colors (1.0.4).
- Multiple canvases, up to 10 per `.slate` file (1.0.5).
- Zoom (1.0.6).
- Multi-selection of rows and columns (1.0.7).
- Text boxes outside of tables, with bold and italic styling (1.0.8).
- Font selection (1.0.9).

### Changed

- Style changes (1.0.2).

[Unreleased]: https://github.com/larrydarko1/Slate/compare/v2.1.0...HEAD
[2.1.0]: https://github.com/larrydarko1/Slate/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/larrydarko1/Slate/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/larrydarko1/Slate/compare/v1.3.1...v2.0.0
[1.3.1]: https://github.com/larrydarko1/Slate/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/larrydarko1/Slate/compare/v1.2.9...v1.3.0
[1.2.9]: https://github.com/larrydarko1/Slate/compare/v1.2.8...v1.2.9
[1.2.8]: https://github.com/larrydarko1/Slate/releases/tag/v1.2.8

## Owlet Editor🦉 ![Owlet CI and CD](https://github.com/mattgodbolt/owlet-editor/workflows/Owlet%20CI%20and%20CD/badge.svg)
A simple, intuitive creative coding tool for BBC BASIC inspired by [BBC Micro Bot](https://mastodon.me.uk/@bbcmicrobot)


Try it now at [bbcmic.ro](https://bbcmic.ro) and get coding! Type a program in the editor, press the run button,
and it runs on an emulated BBC Micro beside it.

## A modern editor for a classic language

* Fast, intuitive web-based editor (autocomplete, highlighting)
* Linked to 1000 BBC BASIC code examples from the [bbcmicrobot community](https://www.bbcmicrobot.com/)
* Based on Monaco editor

## BBC Micro emulator for instant feedback

* Integrated with JSbeeb emulator
* Sound, off at first: the Sound button under the emulator turns it on
* A BBC Micro Model B (with the GXR graphics ROM, or without), or a BBC Master 128: choose with the menu under the
  emulator
* Share your entire program as a URL
* Export to external emulator for interactive use

The Share dialog also opens the program in [Archimedes Live](https://archi.medes.live/), which runs BBC BASIC V on
emulated Acorn Archimedes machines. A program whose lines all have numbers is used as it is. One that mixes numbered
and unnumbered lines is renumbered (as 10, 20, 30 and so on, with `GOTO` targets updated), so its line numbers there can
differ from the editor's. BASIC V allows line numbers up to 65279, so a program with one
above 32767 still opens there, though it won't run in Owlet or open in the BBC Micro emulators.

### Links that ask for sound

Browsers allow sound only after a click or key press, so a link can't turn it on by itself. With `?sound` in the
address (`https://bbcmic.ro/?sound#...`) the Sound button flashes, and the first click or key press on the page turns
sound on; without it, links stay quiet as they always have. The Share dialog adds `?sound` when sound was on. The
setting isn't remembered between visits.

### Machines

The menu under the emulator runs the program on a Model B or a Master 128 (BASIC IV, shadow screen modes such as
`MODE 128`, `PAGE` at `&E00`), and the editor checks it against that machine's BASIC (see
[BASIC IV on the Master](docs/highlighting.md#basic-iv-the-master)). The choice is kept with the program in the
browser and in a shared link; a link made before there was a choice runs on the Model B. The GXR graphics ROM is
fitted only to the Model B: "Model B" has it, as it always has, and "Model B (no GXR)" leaves it out, to check what a
program does without it. The GXR doesn't change BASIC, so the editor reads both Model Bs the same. `?experimental`
still only shows the send to beebjit button, which works on either Model B.

### Debug: watching BASIC run

The Debug button under the emulator opens a panel showing BASIC's variables (the resident integers the program has
written to, then every other variable, then the procedures and functions it has found), and marks in the editor the
statement BASIC is running. Both follow the program as it runs and stay put while the emulator is paused, so pausing
shows where the program had got to. It works on the Model B and the Master 128 alike.

The panel says what the program is doing: running line N; waiting at line N for a key (`GET`, `INPUT` and the like),
vsync (`*FX19`), the sound queue, Shift (paged mode, after `VDU 14`), the printer (`VDU 2`) or the filing system (for ever, as Owlet has no disc in the drive); or stopped with an
error, such as **No such variable (ERR 26) at line N**, with the statement marked in red until the program runs again,
which helps when the message isn't on the screen after `VDU 5` or a `CLS`. An error reading an item of `DATA` also
says where the item is, as in **Too big (ERR 20) at line 50 reading DATA on line 40**; BASIC reports only the
`READ`'s line, and so does an error in the arguments of a `PROC` or `FN`, which BASIC reports at the `DEF`, as in
**Too big (ERR 20) at line 20 from FNX arguments at line 40**. Escape is shown in amber, as people press
Escape on purpose. Under that, the panel lists the errors that `ON ERROR` handlers took, which are otherwise easy to
miss.

Tick **Show VDU positions** in the panel to mark the graphics cursor, the previous graphics point (which the triangle
`PLOT` codes use), the graphics origin and window, and the text cursor and window on the emulator's screen, with their
values listed in the panel in the units `MOVE`, `VDU 24`, `VDU 28`, `VDU 29` and `VDU 31` take (the text cursor as
`VDU 31`, `TAB` and `POS` take it, from the text window's corner; the text window as `VDU 28` does, from the screen's).
It answers "why did my triangle go there?", works on the Model B and the Master, running or paused, and is off at
first.

Switch Debug on before running the program (the run button runs it again): it can't know what happened before it was
on. While Debug is off it costs nothing.

![The Debug panel on a Model B, with the running statement marked in the editor](docs/images/debugger-model-b.png)

![A program stopped with an error that BASIC printed in black, after VDU 5: the panel shows it, and the statement is marked in red](docs/images/debugger-hidden-error.png)

Every status, what each VDU mark means and how Debug works it all out is in [docs/debugger.md](docs/debugger.md).

### Printer: what the program prints

The Printer button above the emulator shows what the program has sent to the printer, which `VDU 2` turns on and `VDU 3`
turns off. The program carries on while it is open, so output appears as it is printed. The button pulses when there is output not yet looked at, and Run
starts afresh. Copy puts the text on the clipboard, so a program can write `DATA` lines for another. Line ends become
new lines, and any other byte that isn't text is shown as the character the editor uses for it. The last 64K characters
are kept.

### Memory: browsing it, and copying bytes into a program

The Memory tab in the Debug panel shows the emulated machine's memory in hex and as text, live as the program runs, and
scrolls through all 64K. Give a range as BASIC expressions: after assembling with `DIM D% 99:P%=D%:[...]`, `D%` to
`P%-1`, or `D%` length `P%-D%`. The dump goes to its start and shades it, and Copy puts its bytes on the clipboard as
text for a program line, such as machine code or a data table to keep in a `REM`; Save .bin downloads them as a file.
Each &0A and &0D, which can break a program line, is picked out, so the code or data can be changed to avoid them. The
sideways ROMs can be looked at too, and on the Master 128 shadow RAM, where the screen is in a shadow mode. More in
[docs/debugger.md](docs/debugger.md#memory-browsing-it-and-copying-bytes-into-a-program).

### Loading and saving a file

The Load button, or dropping a file on the page, replaces the program with the file's, and Ctrl+Z brings the old one
back. The file can be BASIC as text, or tokenised as `SAVE "MYPROG"` writes it (from a disc image, say, you need to
extract the file first). Tokens are listed as the BASIC of the chosen machine reads them.

The Save button downloads the program as `program.bas`, a UTF-8 text file that Load reads back as it was. For a file a
real machine can load, use the Disc button in the Share dialog.

### Disc export

The Disc button in the Share dialog downloads `owletExport.ssd`, a DFS disc with the program as `PROGRAM`, a `!BOOT`
that runs it on SHIFT+BREAK, and `SCREEN`: the screen as the emulator was showing it when the button was pressed.
`MODE 5:*LOAD SCREEN` (in the mode the disc was taken in) shows the picture again.

Only the screen's contents are saved, not the mode, the palette (`VDU 19`) or the scroll position. On a Master in a
shadow mode, load it in the matching non-shadow mode instead (`MODE 1` for `MODE 129`). The details are in
[docs/disc-export.md](docs/disc-export.md).

## Share your creations with the BBC Micro Bot Mastodon community

* Post a program: copy it from the editor, paste it into a new Mastodon post and add `#bbcmicrobot`. Add a rocket or
  clapperboard emoji for the 3 hour run time. [#393](https://github.com/mattgodbolt/owlet-editor/issues/393) is about
  making this easier.
* Automatic code golfing tools - byte token encode/decode

## Highlighting: what red means

Red means the real BBC BASIC in the machine's ROM (BASIC II on a Model B, BASIC IV on a Master 128) would stop with an
error there, and no more typing at the end of the line could change that. BASIC stops at the first thing that cannot
continue a statement and never reads the rest, so the red runs to the end of the statement (a colon, an `ELSE`, or the
end of the line): `I am a badger` is `I` as a variable and `am a badger` red, and in `GOTO 20 30:PRINT 5` only the `30`
is red.

- **A line you are still typing is not red.** `FOR I=1 TO`, `PRINT "HI` and `A$=LEFT$()` (the editor closes the
  bracket for you) keep their ordinary colours. A line left unfinished gets a warning squiggle once the cursor leaves
  it, just after its last token where the line ends too soon (F8 puts the cursor there). A statement you type in
  front of a `:` or an `ELSE` (`FOR I=1 TO` in front of `:PRINT I:NEXT`), a condition you type in front of a `THEN`
  (`IF X AND` in front of ` THEN 100`) or a statement in front of a `)` the editor closed for you (`IF (X A`) is not
  red either while the cursor is on its line; once the cursor leaves, or you stop typing for three seconds, it is red if it
  is still wrong.
- **Hover over red text for the reason.** About half a second after you stop typing, red text gets an error squiggle,
  with BASIC's own message where Owlet knows it (`Mistake`, `Syntax error`, `No TO`, `Missing ,`...). F8 goes to the
  next one.
- **The lightbulb offers a fix** where there is an obvious one (Alt+Enter does the same), such as "Insert : before ]"
  or "Replace x with X".
- **A command that only works at the prompt is red in a program**: `LIST`, `NEW`, `OLD`, `AUTO`, `DELETE`, `RENUMBER`,
  `LOAD`, `SAVE` (and `EDIT` on a Master), and a name that starts with one such as `LISTED=1`, which BASIC reads as `LIST`
  then `ED=1`. The hover suggests a rename (`_LISTED`, `ELISTED` or `listed`).
- **Line numbers are checked**: a `GOTO`, `GOSUB`, `THEN`, `ELSE` or `RESTORE` to a line the program does not have
  gets an error squiggle (BASIC's `No such line`), as does a line number above 32767.
- **Line numbers are optional**: the editor numbers a program without them 10, 20, 30... and rewrites each `GOTO`,
  `GOSUB`, `THEN`, `ELSE` and `RESTORE` as lines are added and removed.
- **Code that cannot run is still checked**: the branch of an `IF` whose condition is false, the body of a `DEF PROC`
  or `DEF FN`, and statements after a `GOTO` or `END` on the same line are red if BASIC would stop there.
- **Text that is not code is never red**: a comment after `REM`, the items after `DATA`, and a `*` command.

The full rules are in [docs/highlighting.md](docs/highlighting.md).

### Deliberate deviations from the ROM

Owlet never shows red on code the real BASIC accepts, except a few things BASIC runs that are almost always a mistake.
Each has a hover saying what BASIC actually does. They include:

- anything but a `\` comment after a complete assembler instruction, as in `[LDA #1]`, where the `]` does not close
  the block (a `:` is probably missing before it), or a comment started with `;`, which later BASICs take as a comment
  but BASIC II just ignores;
- a mnemonic with something other than a letter in it, as in `LD89`, which BASIC reads as `LDX 9`;
- an `ELSE` that no `IF` is waiting for, as in `PRINT 1 ELSE PRINT 2`, where BASIC skips the rest of the line;
- text after a target in an `ON X GOTO` list, as in `ON X GOTO 20E1,30`, where the first target is line 20 and BASIC
  never reads the `E1`;
- an empty target in an `ON X GOTO`, `GOSUB` or `PROC` list, as in `ON X GOTO 10,,30`, which BASIC stops at only if the
  value picks it;
- a `DEF` at the start of a line that is not followed by `FN` or `PROC`, as in `DEFtick`, which BASIC skips and so defines
  nothing;
- a `DEF PROC` or `DEF FN` with no name, which BASIC skips but nothing can call, and a `PROC` with no name in an
  `ON ... PROC` list, which BASIC stops at only if the value picks it;
- a string where BASIC wants a number, or the other way round, as in `X=1+"A"` or the assignment `A=B$`, which BASIC only
  rejects (`Type mismatch`) when it runs the line.

One goes the other way: on a Model B, `COLOR` (the US spelling, which the Master's BASIC accepts) is read as `COLOUR`
where that is all it can be, so a program written for the Master still works.

The full list is in [docs/rom-deviations.md](docs/rom-deviations.md).

## To develop

```
$ make run   # Starts the Vite development server
$ npm run build   # Build for production
$ npm run preview   # Preview the production build locally
$ npm run e2e   # Build, then drive the built page in a browser (first: npx playwright install chromium)
```

Then visit http://localhost:8080

`make test` runs the tests and `make ci-check` runs what CI does. Both fetch the GXR ROM first (`make roms`, which
`npm test` also runs); with `npx vitest run` on a fresh checkout, run `make roms` yourself. More in
[docs/development.md](docs/development.md), and how the highlighter is checked against the real ROM in
[docs/highlighting.md](docs/highlighting.md#checking-against-the-rom).

## More documentation

- [docs/debugger.md](docs/debugger.md): the Debug panel, with its Memory tab, in full.
- [docs/highlighting.md](docs/highlighting.md): what is red and why, BASIC IV on the Master, and how the highlighter is
  checked against the ROM.
- [docs/rom-deviations.md](docs/rom-deviations.md): every place Owlet is stricter or more lenient than the ROM on
  purpose.
- [docs/disc-export.md](docs/disc-export.md): what the exported disc's `SCREEN` file holds, mode by mode.
- [docs/development.md](docs/development.md): building, testing, and changing Owlet.

## Known Issues

- In assembler, anything but a `\` comment after a complete instruction is red on purpose; see
  [deliberate deviations](docs/rom-deviations.md#deliberate-deviations-from-the-rom).

## License

Owlet is free software, licensed under the GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE).

The cassette icon on the Tape button is `cassette-fill` from [Bootstrap Icons](https://icons.getbootstrap.com/),
copyright the Bootstrap Authors, used under the [MIT License](https://github.com/twbs/icons/blob/main/LICENSE).

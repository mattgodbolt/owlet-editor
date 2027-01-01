# Debug: watching BASIC run

Owlet's Debug panel in full: what each status means, how the errors that `ON ERROR` handlers took are listed, and how
Debug works them out from the emulated machine; the Show VDU positions box, which marks the VDU driver's cursors and
windows on the screen; and the Memory tab, which shows the machine's memory and copies bytes from it.
The [README](../README.md#debug-watching-basic-run) has the short version; for red in the editor's highlighting, as
opposed to the Debug panel's red mark, see [highlighting](highlighting.md).

The Debug button under the emulator opens a panel under the screen with BASIC's variables (the resident integers
`@%` and `A%` to `Z%` that the program has written to, then every other variable, then the names of the procedures
and functions it has found), and marks the statement BASIC is running in the editor: its line faintly, the
statement itself more strongly, and the line in the scroll bar. Both follow the program as it runs, many times a
second, and stay put while the emulator is paused, so pausing shows where the program had got to.

![The Debug panel on a Model B, with the running statement marked in the editor](images/debugger-model-b.png)

Everything is read from the emulated machine's memory, using jsbeeb's reading of BASIC's workspace, the same way on
the Model B (BASIC II) and the Master 128 (BASIC IV). The statement is the one BASIC's text pointer is in: a
line `IF A=1 THEN B=2:C=3 ELSE D=4` has the statements `IF A=1 THEN`, `B=2`, `C=3`, `ELSE` and `D=4`, a `REPEAT`,
`DEF PROC` or `ON ERROR` is a statement apart from the one after it, and `REM` and `DATA` run to the end of the line.
An abbreviation such as `P.` is marked as it is written. The panel says:

- **Running line N**: the program is running (or paused in) line N, which is marked in the editor.
- **Waiting for keyboard input (GET) at line N**: the program is waiting in line N for a key (`GET`, `GET$`, or
  `INKEY` or `INKEY$` with a time limit) or a typed line (`INPUT` or `INPUT LINE`); the brackets say which (for
  `PRINT GET;GET$`, which of the two), and are left out for anything else, such as machine code that calls OSRDCH. A
  key (and Return, for `INPUT`) takes it back to running. A program that reads the keyboard without waiting, as
  `INKEY(0)` and `INKEY(-n)` do, is running.
- **Waiting for vsync at line N**: the program is in `*FX19`, which waits for the next vertical sync, at most a
  fiftieth of a second. It is shown whenever an emulator frame ends in the wait, so a program that waits for vsync
  alternates between this and running, about as often as it waits.
- **Waiting for room in the sound queue at line N**: a `SOUND` whose channel already has its queue of notes waits for
  one to finish.
- **Waiting for Shift (paged mode) at line N**: output is paged (`VDU 14`, until `VDU 15`) and a screenful has been
  printed, so the MOS waits for Shift before it prints more. Pressing Shift takes it back to running. A paged
  program that still has room on the screen is running.
- **Waiting for the printer at line N**: output is going to the printer (`VDU 2`) and its buffer is full, so the MOS
  waits for room. It is for ever with a printer type nothing answers (`*FX5,3`, `4` or `5`). Heavy printing to Owlet's
  virtual printer really does wait for it to drain, so a long `PRINT` shows this briefly, between frames of running.
- **Waiting for the filing system at line N**: a `CHAIN`, `OPENIN`, `*CAT` or the like is waiting for the disc
  filing system. Owlet has no disc in the drive, so these wait for ever: Escape stops them on the Master 128,
  BREAK on either.
- **Running line N, which is not as in the editor**: the editor's line N is not what BASIC has, as after an edit
  since the program ran. Nothing is marked until the program runs again, though the variables still update; unedited
  lines are still marked, so an edit to one line does not lose the others.
- **No such variable (ERR 26) at line N**: the program stopped with that error in line N, which is marked in red:
  the statement the error was in, or the whole line where that is not known (see below). The variables are as the
  program left them, as on a real BBC Micro. This stays through anything typed at the prompt until the program runs
  again (the run button, or a `RUN`, `GOTO` or `PROC` at the prompt; not a `LIST`), because the message is often not on
  the emulated screen: after `VDU 5` with the graphics cursor off the screen or in the background colour, after a
  `CLS`, or once a mistyped `REPORT` has replaced it.
- **Too big (ERR 20) at line N reading DATA on line M**: an error in a `READ` whose item is in a `DATA` statement
  in line M. BASIC reports the `READ`'s line, as `ERL` does, and that is what is marked; M is
  where it found the item, so `RESTORE`, and `DATA` a long way from the `READ`, need no hunting. It is shown only
  where Debug can tell the error is in the item: an `Out of DATA` has no item, and an error in the `READ`'s own
  expression (`READ A(11)`) is not the `DATA`'s fault, so neither names a `DATA` line. The same is added to the errors
  `ON ERROR` handlers took.
- **Too big (ERR 20) at line N from FNX arguments at line M**: an error raised while BASIC evaluated the arguments of
  a call of `FNX` (or `PROCx`) in line M. BASIC reports the `DEF`'s line, as `ERL` does, and that is what is marked, so
  M saves hunting for the caller. It is shown only for an error in the arguments, which is one raised at the `DEF`'s
  name and parameters: an error in the body of a `PROC` or `FN` (`DEFFNy(Y)=SQRY` called as `PRINTFNy(-1)`) is
  reported at the `DEF` alone. A call typed at the prompt has no line to name, and nor does a call in an `EVAL` in
  the arguments of another call (see below). The same is added to the errors `ON ERROR` handlers took.
- **STOP at line N** is shown the same way: the program stopped where it should not have gone on.
- **Escape (ERR 17) at line N** is shown the same way but in amber, as people press Escape on purpose.
- **..., which has changed since the error**: the editor's line N is not what BASIC ran, so nothing is marked.
- **Mistake (ERR 4) in a command typed at the prompt**: an error in a command typed at BASIC's prompt, shown only
  until the next command, and never in place of the error the program stopped with. BASIC gives such an error line
  0, as it does an error in a line numbered 0, so Debug tells them apart by whether a statement of the program had
  started since the last command; switched on after the error, it takes line 0 to be the prompt.
- **At BASIC's prompt**: the program has ended, without an error, or not started; its variables stay as it left them.
- **Not BASIC**: another language ROM has taken over.

![A program stopped with an error that BASIC printed in black, after VDU 5: the panel shows it, and the statement is marked in red](images/debugger-hidden-error.png)

![A guessing game waiting at GET: the panel says which keyword and line, and the statement is marked](images/debugger-waiting.png)

![The Debug panel on a Master 128, running a procedure, with its statement marked in the editor](images/debugger-master.png)

## Errors that ON ERROR handlers took

Under the status, the panel lists the errors that `ON ERROR` handlers took in this run, which are otherwise easy to
miss: once a handler runs, BASIC's own state no longer shows the error, and the handler may print nothing, or clear
the screen. The latest is first, each as `No such variable (ERR 26) at line 140, 3 times, taken by the ON ERROR at
line 20`, under the number taken in all. The last eight different errors are kept (an error is the same if it has the
same number, message, line, statement and handler, statements being told apart at colons, `THEN`, `ELSE`, `REPEAT`,
`IF` and the end of a `DEF`'s name and parameters, though not at an implicit `THEN` before anything but an `IF`, as in
`IF X Y=1`); a handler that loops on its own error, thousands of times a second, is one row with a growing count. The
latest one's statement is marked in the editor with a dashed box, which fades after about a second of the program
running on without another; the error the program stopped with, if any, keeps its solid red mark and the status
line, and is not counted among the handled ones. Escape taken by a handler is listed in amber. The list starts afresh
when the program runs again. The line is the one `ERL` gives, but found from BASIC's text pointer as the error is
raised, so an error in a line numbered 0 is at line 0, and one in a command typed at the prompt has no line.

An error numbered 0 (`STOP`) never goes to an `ON ERROR` handler, so it is never listed: BASIC's own handler takes it.
Only plain `ON ERROR` exists in BASIC II and BASIC IV; `ON ERROR LOCAL` is BASIC V's, and on these machines sets a
handler that runs `LOCAL`, which fails with `Not LOCAL` and so loops forever, as the list then shows. Handled errors
are caught as they are raised, so only those raised while Debug is on are listed.

![A program whose ON ERROR handler silently skips a division by zero: the panel lists it, three times, and the statement is marked with a dashed box](images/debugger-handled-error.png)

## How Debug tells waiting, running and stopped apart

A program is waiting when BASIC has not moved on to another statement for a whole frame of the emulator (a sixtieth of
a second or so) and the machine is in the OS's routine that reads the keyboard, in the filing system's ROM, or in a
`SOUND` statement; and in any frame that ends in `*FX19`'s wait, which is never longer than a frame. jsbeeb works out
which of these the machine is in. Anything else that holds a program up, such as a long `PRINT`, or machine code that
waits in a loop of its own, is shown as running. The waiting line and statement are marked as the running ones are, and
`..., which is not as in the editor` is added in the same way.

A program has stopped with an error when the last text BASIC read is its own error handler (BASIC text in its ROM);
the number and message are those `ERR` and `REPORT` give, and the line is `ERL`. BASIC keeps no note of where in the
line the error was, as its error handler moves the text pointer to the `ON ERROR` text, so the statement is known only
if Debug was on to catch the pointer as the error was raised; switched on later, Debug marks the whole line. An error
inside an `EVAL` marks the statement the `EVAL` is in, as `X=EVAL("x")` in `IF 1 THEN X=EVAL("x")`. BASIC raises an
error in a `PROC`'s or `FN`'s arguments, inside an `EVAL` or not, at its `DEF`, so that is what is marked: the `DEF`'s
name and parameters, in the line `ERL` gives. (An `EVAL` leaves BASIC's text pointer in the same place whether it is in
the arguments or in a statement straight after the parameters with no colon, as in `DEFPROCp(a)Y=EVAL"x"`; that
statement is what is marked, and no caller is named.)

The `DATA` line of an error in a `READ` is found from BASIC's expression pointer as the error is raised, which BASIC
leaves on the item it was reading when that item is the trouble, and in the `READ` itself when the trouble is in what
the `READ` stores into. (BASIC's `DATA` pointer, at &1C, is of no use: it is only moved on once an item has been read,
so at the error it is still on the end of the item before, in another line if the item is the first in its line. Both
BASIC II and BASIC IV reset it to `PAGE` once the error is reported.) So the pointer is looked at only if the
statement is a `READ`, and only counts if it is in a `DATA` statement. Switched on after the error, Debug has no
pointer to look at and says nothing of the `DATA`.

The caller of an error in a call's arguments is found from BASIC's expression pointer as the error is raised, which is
on the argument it was reading, in the caller's line. (BASIC's text pointer is on the `DEF`, where the error is reported.)
BASIC keeps the 6502's stack in page 1 for the newest call only, moving the rest to its own stack (at &04) as each call
is made. The newest call's frame is the last four bytes of page 1: the base of the text pointer of its caller, its
offset, and the marker (the `FN` or `PROC` token). That pointer is of the statement the call is in, which for a `FN`
in an expression is not the call itself, and for a call in the arguments of another is the statement pointer of that
other call, on its `DEF`, so it is used only for an `EVAL` in the arguments, where the expression pointer is in the
`EVAL`'s string, and only if it is not on a `DEF`. Both BASIC II and BASIC IV behave alike. Like the `DATA` line, the
caller is looked up as the error is raised, so editing the program before the error is read does not move it, and
switched on after the error Debug says nothing of it.

## Resident integers

A resident integer is shown once the program has written to it, even if it wrote the value BASIC starts it with, so
after `X%=1:X%=0` the panel shows `X%` as `0`. Running the program again starts afresh, with nothing written. Debug
notes writes only while it is on; for earlier ones, a resident integer is shown only if it is not as BASIC starts it
(`@%` other than `&90A`, `A%` to `Z%` other than 0).
Switch Debug on before running the program (the run button runs it again) to see them all.

## Show VDU positions: the cursors and windows on the screen

The **Show VDU positions** box in the Debug panel, beside Show beam, marks on the emulator's screen where the VDU
driver has its cursors, origin and windows, which is where `MOVE`, `DRAW`, `PLOT`, `PRINT` and `CLS` will act next, and
says what their values are, in the panel. It is off at first, and remembered between visits like Show beam, though
nothing is marked unless Debug is on. It is for answering "why did my triangle go there?".

| Mark | Drawn as | Colour |
|---|---|---|
| Graphics cursor, where the last `MOVE` or `DRAW` ended | a plus | rose, `#ff6b8a` |
| Previous graphics point, the one before it, which `PLOT 85` and the other triangle and parallelogram codes use | a cross | amber, `#e69a2e` |
| Graphics origin, from `VDU 29` | an L along the x and y axes, with a ring at the origin | blue, `#4f9cf0` |
| Graphics window, from `VDU 24` | a dashed box | lime, `#8fd44a` |
| Text cursor | a box round its cell | violet, `#b48cff` |
| Text window, from `VDU 28` | a dashed box | teal, `#2fbfa8` |

The colours are deliberately none of the BBC Micro's eight, and are all well apart from each other, so a mark is never
mistaken for what the program drew or for another mark. Each has a black edge to show on any colour. Under the marks' names the panel gives their values in the units the VDU
commands take: graphics positions and the graphics window as `MOVE`, `DRAW` and `VDU 24` take them now, in OS units from
the graphics origin; the origin as `VDU 29` takes it, from the bottom left of the screen; the text window in character
cells from the top left of the screen, as `VDU 28` takes it; and the text cursor in character cells from the top left of
the text window, as `VDU 31`, `PRINT TAB`, `POS` and `VPOS` take it. The MOS itself keeps the cursor from the top left of
the screen, and the mark is drawn at that cell, so after `VDU 28,10,20,60,5` and `PRINT "HELLO";` in MODE 3 the panel
says `Text cursor 5,0` and `Text window 10,20,60,5` while the box is at column 15 of the screen. With no text window
set the two are the same.
For instance, after `VDU 29,640;512;` and `MOVE 100,50:DRAW -200,100` it says `Graphics cursor -200,100`,
`Previous point 100,48` and `Graphics origin 640,512`.

What is and is not marked:

- The origin and the previous point are always marked, the origin sitting in the bottom left corner until a program
  moves it.
- A window that is the whole screen is not drawn, and the panel says `whole screen`. The text cursor is not drawn after
  `VDU 5`, when text goes at the graphics cursor, and the panel says `(VDU 5)` after its value (hover it for the
  meaning). It is drawn even when the flashing cursor is
  hidden by `VDU 23,1,0`, as it is where the next character will go.
- A position that is off the screen is not drawn, and no arrow or marker is put at the edge instead; the panel still
  gives its value, with `(off)` after it (hover it, or read it out, for `off the screen`). Adding or removing that
  note, or the `(VDU 5)` one, never moves anything in the panel: its columns are as wide as the longest a position
  (36 characters with its name), the text cursor or a window with the default range
  (`Graphics window -1280,-1023,1279,1023`, 37) can be. A graphics window whose four numbers take more than 21
  characters between them, commas included, is on a row of its own, as one at the extremes of what `VDU 24` can
  set (47 characters) is.
- MODEs 3, 6 and 7 have no graphics, so only the text cursor and window are marked, and the panel says `none in MODE n`
  for the rest. The text window and cursor are in character cells in MODE 7 as in any other mode.
- The MOS keeps the previous point only to the pixel, so the panel can show it only to the pixel (in
  MODE 1 a y of `-250` comes back as `-252`). The graphics window's edges are shown as the
  pixel they were rounded to.
- If the 6845's registers do not fit the MODE the MOS thinks it is in, because a program has reprogrammed the number of
  characters across or down (R1 or R6), or switched teletext on or off, the panel says so under the values, and the marks
  may not line up with the picture. Moving the picture, as `*TV` does, is allowed for and gives no warning.

The marks are read as each frame of the emulator is painted, so they match the picture rather than wherever the program
has got to since. A frame is built over a whole field and the marks are one instant, so a program that moves something
within a frame shows where it was when the frame ended: the text cursor, for one, can be marked where a `PRINT TAB(0,0)`
left it while the flashing cursor in the picture is still after the text. While the emulator is paused it paints no more,
so the marks stay as they were at its last paint (the machine is read directly only if it has not painted since the box
was ticked). With Show beam on, pausing shows the picture down to the beam, and the marks are read again then.

How it works: the values are the MOS's VDU variables in main RAM, `&300` to `&319`, `&324` to `&327` and `&355`, and
VDU status at `&D0`, which are at the same addresses on OS 1.20 and the Master's MOS 3.20, shadow modes included
(MODE 129 reads as 1). They are read with jsbeeb's `memory.peek`, as the rest of Debug reads the machine, which has
no effect on it. They are at those fixed addresses, so with a language or ROM that does not keep its VDU variables
there, the marks are meaningless. Where the picture lands in jsbeeb's framebuffer is worked out from the 6845's registers as jsbeeb moves
the beam, and the mapping from there to the screen's canvas follows the canvas as it is resized, moved by the panel or the
phone layout, or the machine is changed. A graphics pixel is the mode's pixel, so the marks are exact to the pixel, which
the tests check against the emulator's framebuffer in MODEs 0, 1, 2, 4 and 7 on a Model B and MODE 129 on a Master.

## What Debug costs

While Debug is off nothing is read from the machine and nothing is hooked, so it costs nothing. While it is on, the
emulator notes, through jsbeeb's write hook, writes to the resident integers, where BASIC was and which handler was set
when the OS takes an error, and when a statement of the program starts or BASIC moves on; that adds a little work to
each write the program makes. Debug is not remembered between visits. Show VDU positions adds, while it is ticked and
Debug is on, a read of nine VDU variables (32 bytes) as each frame is painted, and on each
animation frame three `getBoundingClientRect` calls and the comparison of a `JSON.stringify` of what it would draw with
what it last drew. The small transparent canvas is painted again only when that changes; unticked, nothing is read or
painted.

## Memory: browsing it, and copying bytes into a program

The Memory tab in the Debug panel shows the emulated machine's memory in hex and as text, 16 bytes to a row (8 where the
panel is too narrow, as on a phone held upright, where the tab also takes the whole pane). It follows the machine on
every frame as the program runs, stays put while the emulator is paused, and scrolls through all 64K.
Bytes that are not ASCII text are in blue in the text: &00 is `·`, &FF is `■`, as MODE 7 shows it, and any other is `▫`.

![The Memory tab showing 23 bytes a program assembled, with two &0A and two &0D picked out](images/memory-tab.png)

The boxes above it give a range, which is shaded in the dump: a start and either an end (`to`, the last byte) or a
length, each a BASIC numeric expression worked out as BBC BASIC would, from the machine's memory as it is now:

- numbers, in decimal or hex: `&1900`, and also `$1900` and `0x1900`;
- the program's numeric variables, including labels set by the assembler (`D%`, `buf`, `msg`), the resident integers
  `A%` to `Z%` (0 until set, as in BASIC), and `PAGE`, `TOP`, `HIMEM` and `LOMEM`;
- `+`, `-`, `*`, `/`, `DIV`, `MOD`, `AND`, `OR` and `EOR` at BASIC's precedences, brackets and unary minus;
- indirection: `?A` is the byte at `A`, `!A` the four bytes there, and `A?3` and `A!3` those at `A+3`, so
  `!&70 AND &FFFF` follows a pointer in zero page.

So after `DIM D% 99:P%=D%:[...]`, `D%` to `P%-1`, or `D%` length `P%-D%`, is what was assembled. The result is
truncated to a whole number, and the range must lie in &0000 to &FFFF: one that runs past &FFFF is refused rather
than wrapped round to &0000. A mistake is shown as BASIC would say it (`Start: No such variable: Q`), and Copy and Save
.bin wait until there is none. The range starts as the BASIC program (`PAGE` length `TOP-PAGE`).

The dump goes to the start address when it is typed, and again when Return is pressed in its box. If the start has no
value yet, as when the program has still to run its `DIM`, the dump goes there as soon as it has one, unless it has been
scrolled meanwhile. After that it stays where it is, even if the address the start gives moves. So typing an address
in the start box is also how to go to it, whatever is in the other box.

Under the boxes the tab says how many bytes the range covers and how many of them are &0A (orange in the dump) or &0D
(red), which can break a program line; Next goes to each in turn.

**Copy** puts the range on the clipboard as text that can go in a program line, such as machine code or a data table to
keep in a `REM` or a string. Each byte is the character BBC BASIC shows it as, with a control code (0 to 31), 127 to 160
and &AD as the character 256 higher (&0A is U+010A), which is how Owlet takes such bytes in program text. **Save .bin**
downloads the bytes as they are. Both take the whole range at one moment, between two frames, so the bytes are
consistent with each other, but a running program may be part of the way through changing them: pause it first to be
sure of copying what is shown.

### Which memory

The menu beside the range chooses what is shown. **As the program sees it** is the memory a BASIC program reads with `?`
and `!`. The other choices show what is not paged in:

- **Bank N (...)**: a sideways bank at &8000 to &BFFF, named by the ROM in it, such as BASIC or the DFS; banks with
  nothing in them are left out.
- On the Master 128 only, as the Model B has no shadow RAM: **ANDY** (&8000 to &8FFF), **Main RAM** and **Shadow
  RAM** (both &3000 to &7FFF). In a shadow screen mode such as `MODE 135` the screen is in shadow RAM, while the
  program reads and writes main RAM at the same addresses, so the tab says so when the range covers part of the mode's screen
  memory (&7C00 to &7FFF in MODE 7 and `MODE 135`, down to &3000 in a 20K mode) and Shadow RAM is not chosen.

Outside the addresses a choice covers, it reads as the program sees memory. Nothing is read with side effects: a
hardware register that cannot be read without changing it (in &FC00 to &FEFF) reads as &FF.

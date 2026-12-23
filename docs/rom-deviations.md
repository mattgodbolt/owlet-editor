# Where Owlet differs from the ROM on purpose

Owlet shows BBC BASIC in red where the ROM would stop with an error
([what red means](highlighting.md#what-red-means)), and never on code the ROM accepts, except for what is on this page:
a few things that are red on purpose because they are almost always a mistake, and one thing a Model B's ROM rejects
that Owlet accepts. The [README](../README.md#deliberate-deviations-from-the-rom) has the short version; how the tests
and the ROM oracle treat these is in [checking against the ROM](highlighting.md#checking-against-the-rom). Each entry
is one bullet that stands alone, with related cases as bullets under it.

## Deliberate deviations from the ROM

Text the ROM runs without error that is red because it is almost always a mistake. Each has a hover that says what
BASIC does, and shows as an error.

- **Anything but a comment after a complete assembler instruction** (`NOP PRINT`, `LDA #1 hello`, `NOP 5`,
  `LDA #1 ,X`, `LDA #1]`). BASIC ignores the rest of the statement up to the next `:`; the first token there that is
  not a `\` comment is red, as it is probably a comment missing its `\`. That includes `;`: BASIC II ignores it like
  any other junk, but later BASICs (such as the ARM assembler in BASIC V) take it as a comment, so its fix replaces the
  `;` with a `\`. The commonest case is a `]`, which does not close the block: BASIC ignores it and goes on
  assembling, so after `[LDA #1]` the next line `tax=1` is assembled as `TAX` and ignored junk, not run as an
  assignment (`[OPT0:NOP]:tax=1` assembles `EA AA`). A `]` after a colon does close it, as in `[LDA #1:]`
  (`[OPT0:NOP]:]:P%=P%+5` runs the assignment); the hover for a `]` says a `:` is probably missing before it. The
  fixes are "Insert : before ]" for a `]`, "Replace ; with \" for a `;` and "Insert \ before the junk" for the rest;
  Olly Betts suggested the marks and fixes on #174 and #327. The oracle cannot test these marks (cutting the statement
  there changes nothing), so it takes them on trust as ignored text and lists them as STRICTER.
  - **A keyword straight after a mnemonic** (`STAH.,X`, `LDAUSR@%+GET`). BASIC does not read a name straight after a
    mnemonic as a keyword, so `STAH.` is `STA`, then the variable `H` (an undefined one reads as `P%` unless `OPT` has
    bit 1 set, when it is "No such variable"), and `.,X` is ignored; with a space, `STA H.,X` is `STA HIMEM,X`. Where a
    space would leave nothing red, the junk is still red but the hover says so, and the fix is "Insert a space after
    STA" in place of the generic junk fix. A mnemonic that takes no operand (`NOPPAGE`) keeps the `\` fix. Suggested by
    Olly Betts on #174.
  - **An operand that BASIC reads as the accumulator and ignores the rest of** (`ASL A2`, `ASL AB(1)`, `ROL AX,X` on
    BASIC II; `ASL a%` and `ASL a(1)` on BASIC IV; `ASL A%/0`, `ASL A$`, `ASL A(1)`, `ASL A?1`, `ASL A!1`, `ASL A+1` and
    `ASL A,X` on both). `ASL`, `LSR`, `ROL` and `ROR` (and `DEC` and `INC` on BASIC IV) take `A` as their operand, and
    BASIC decides that from the first characters only. BASIC II takes any operand that starts with a capital `A`, so
    `ASL A2` is `ASL A` (`ASL a` and `ASL a%` are the variables, and `ASL AB` is `ASL A`). BASIC IV takes an `A` or `a`
    that is not followed by a letter, digit, `_` or backtick, so `ASL a%` and `ASL A$` are `ASL A`, while `ASL A2` and
    `ASL AB(1)` are the variables, which BASIC II reads as `ASL A`. The rest is ignored, so it is a probable mistake, and
    its first token is red with a hover that says which of the two BASICs does this and that the instruction is `ASL A`,
    not what was written. Where the operand and what follows it form an operand that `LDA` would take (all of the
    above, with `A AND 1` and `A +1`), the program may mean it as an address, so the hover does not say a `\` is
    probably missing, advises a rename and has no quick fix; anything else (`ASL A hello`, `ASL A+1 hello`) is the junk mark above,
    with its "Insert \ before the junk" fix. A plain `ASL A` and `ASL A \ comment` are not marked, nor is an operand
    the BASIC in use reads as an address (`ASL a%` and `ASL a(1)` on BASIC II, `ASL A2` and `ASL AB(1)` on BASIC IV).
    Recorded on both ROMs in `asm-accumulator-422`, except `ASL AB(1)` on BASIC IV and `ASL a(1)` on BASIC II, which
    read an array the recorder does not define (the ROM stops with `Array`, which says nothing about syntax); those two
    were assembled by hand after a `DIM`, and read the array element (`06 2B` with the element 43). The oracle cannot test these marks (the
    statement is cut at the first junk and still runs) and lists them as STRICTER. The hover advises renaming
    the variable to start with another letter, which works on both BASICs, and does not suggest parentheses or a leading
    `+` (#422).
  - **An operand that starts with a keyword spelled in full, straight after a mnemonic** (`STAPAGE`, `LDAGET`,
    `ASLTOP,X`, `LDATOPX`, `LDAPAGE%`). The name is a variable, which no program can define (BASIC would tokenise its
    own definition as the keyword), so BASIC uses `P%` in its place, or stops with "No such variable" if bit 1 of `OPT`
    is set (`[OPT0:STAPAGE:]` assembles `8D E8 19`, `[OPT3:STAPAGE:]` stops, as do `[OPT3:LDATOPX:]` and
    `[OPT3:LDAPAGE%:]`, on both ROMs). It is red where a space would read the keyword, with the fix "Insert a space
    after" the mnemonic (`STA`, `LDA`), even where the rest is then ignored junk (`LDA TOPX` and `LDA PAGE%` are `LDA TOP` and `LDA PAGE`, and
    red for the junk). A keyword that cannot start an operand at all (`LDAPRINT`, `LDATOX`, `LDALEN%`, `LDAEND`) is
    red too, without the fix, as a space would not mend it. A name that is not read as a keyword, a conditional one
    such as `PAGE` or `HIMEM` followed by a letter, digit, `_` or backtick (`STAPAGEX`, `LDAPAGE1`, `LDAHIMEMX`, with
    the variable defined), or a name such as `LDAP`, which a program can define, is not red. Suggested by Olly Betts on
    #278 and #433; the oracle lists these as STRICTER.
- **A character in a mnemonic that is not a letter** (`LD89`, `ST89`, `CP8 5`, `SEC` spelt `3EC`). BASIC compares only
  the low five bits of each character, so it reads `8` as `X`, `9` as `Y`, `!` as `A` and so on: `LD89` is `LDX 9`, but
  is an easy typo for `LDA89`, `LDX89` or `LDY89`. The `LD` is red (in `LD89`, `ST!76`, `CP8 5`) rather than the
  character, since `LD` alone is not an instruction and the register letter was probably left out; the hover says what
  BASIC reads the character as and which letters were probably meant (both suggested by Olly Betts on #174). Where the
  character is not the third (`J-P`, `3EC`, `O2A`), no prefix is to blame, so just the character is red. Letters in
  either case stay valid, and so does `LDA89` (`LDA` and the number 89). A control character (below 32) is read by its
  low five bits too, so U+0101 (byte 1) is an `A`. A byte of 0x80 or above is not: the ROM rejects it in a mnemonic
  (`ST` and byte 0x81), except the tokens AND (0x80), EOR (0x82) and OR (0x84) as the first, second or third
  character, which it reads as that mnemonic, dropping what comes before (`ST` and byte 0x80 assembles `AND`). The
  dropped characters are red, with a hover that says so (recorded for #202).
- **`GCOL` with one argument** (`GCOL C`, `GC.1`). BASIC II and IV stop with `Missing ,` at the end of the statement
  (recorded on both ROMs); the hover says that BASIC V, which is not emulated here, accepts one argument, with
  `GCOL C` meaning `GCOL 0,C` (from #340). The fix, "Insert 0, before the argument", is offered only where the
  statement then has no error (so not for `GCOL 1 2`). `GCOL 1,2,3` is a different error and has no fix.
- **BASIC V statements** (`OFF`, `ON`, `WAIT`, `MOVE BY`, `DRAW BY`, `POINT`, `POINT BY`, `ORIGIN`, `LINE`, `CIRCLE`,
  `CIRCLE FILL`). BASIC II and IV stop at each with the error it has always had (`Syntax error`, `No such variable`,
  `Missing ,` or `Mistake`; recorded on both ROMs). The hover says that BASIC V accepts it (BASIC V is not emulated here)
  and the quick fix replaces the statement with the one that does the same, as listed in #348: `OFF` and `ON` become
  `VDU 23,1,0;0;0;0;` and `VDU 23,1,1;0;0;0;`, `MOVE BY X,Y` becomes `PLOT0,X,Y`, `ORIGIN X,Y` becomes `VDU29,X;Y;`,
  `LINE X,Y,X2,Y2` becomes `MOVE X,Y:DRAW X2,Y2`, and so on (the table is in `src/parser/basic-v.js`). The fix is
  offered only where the arguments split at commas outside brackets into the right number, and the line with the
  replacement has no error. `CIRCLE` and `CIRCLE FILL` use the circle codes of PLOT (`&91` and `&99`), which the Master
  has and a Model B has with the GXR ROM fitted (checked by drawing on both, as on the Master), so they have a fix on
  BASIC IV and on a Model B with the GXR (the machine menu's default), and none on a Model B without it, where nothing
  is drawn. `ModelBDialect` is the Model B with the GXR and `ModelBNoGxrDialect` is without it; `dialectFor` picks one.
  - `WAIT` waits for the next vertical sync in BASIC V. BASIC II and IV read it as a variable, so a `WAIT` that starts a
    statement stops with `Mistake` (`WAIT:P."HELLO"`, `IF X% WAIT`, `X=1:WAIT`, `ELSE WAIT`; recorded on both ROMs in
    `basic-v-wait-390`, as is `WAIT=1:PRINT WAIT`, which runs). The fix is `OSCLI"FX19"`, which both ROMs run and which
    waits for the sync (five of them in a loop took 8 to 12 centiseconds), not the shorter `*FX19`: a `*` command runs
    to the end of the line, so `WAIT:P."HELLO"` would lose the `PRINT`, and `IF X% WAIT` would become the product of
    `X%` and a variable `FX19` (#390). It is offered only where the line with it has no error, so not for
    `REPEAT WAIT UNTIL 1` (BASIC needs a `:` before `UNTIL` after `OSCLI"FX19"`), and not where `WAIT` has something
    after it (`WAIT 5`) or is part of a longer name (`WAITING`, `WAIT%`). A program that assigns `WAIT` gets the fix
    on a bare `WAIT` statement all the same, which stops whatever the variable holds.
  - `BY` is the BASIC V word only where the ROM stops. In BASIC II and IV it is a variable, so `MOVE BY -1,2`,
    `MOVE BY+1,2`, `MOVE BY!1,2`, `MOVE BY?1,2`, `MOVE BY(1),2` (an array element) and the same with `*`, `/`, `^`, `<`,
    `>`, `=`, `AND`, `OR`, `EOR`, `DIV` or `MOD` run on both ROMs, as does `DRAW BY`; they have no error and so no fix (but see the warning for `-` below).
    A space before `!`, `?`, `$` or `(`, or a number or name after a space, makes the ROM stop with `Missing ,`, and
    the fix is offered. `BY1` and `BY$` are other variables. `POINT` is no statement of either ROM (`Mistake`), so
    `POINT BY -1,2`, `POINT BY+1,2` and `POINT -1,2` have the fix whatever follows `BY`. Each is a recorded row in
    `basic-v-fixes-348`.
  - `MOVE BY-40,40` and `DRAW BY-40,40` (a `-` right after `BY`, with or without a space) are ROM-valid but stop at run
    time with `No such variable` on both ROMs unless the program sets `BY`, which most programs do not, and a relative
    move is very often negative (suggested by Olly Betts on #354). So, as an extension, they get a warning (never an
    error, and not counted against the ROM) with the same fix, "Replace MOVE BY-40,40 with PLOT0,-40,40", but only when
    nothing in the whole program may give the numeric variable `BY` a value: a `BY=` anywhere, whatever comes before
    it (a statement can start after a line number, `:`, `THEN`, `ELSE`, `REPEAT`, `ON ERROR`, an
    `IF` condition with no `THEN`, as in `IF1BY=1`, and an `ON ... GOTO ... ELSE`, each checked in the ROM, so the scan
    does not look at what precedes), which also means a comparison such as `IF BY=1 THEN` or `PRINT BY=1` counts as
    setting it, as do `LET BY=` and `FOR BY=1TO3`; `LOCAL`, `INPUT`, `READ`, `DIM` or a `DEF` parameter naming `BY`; and
    an assembler label `.BY`. (`[LDA#BY=1]` sets nothing, but is a `BY=` too, so it counts.)
    Where it cannot tell it does not warn, since a missed warning costs less than a false one. The other operators
    (`BY+1`, `BY!1`, `BY AND 1` and so on) get none, and neither does `BY(1)`. An array `BY(`, `BY%`, `BY$` and `BYE`
    are other variables, so they do not count as setting `BY`. The program is searched once, and only when it has such
    a move.
  - `ELLIPSE`, `FILL` and `RECTANGLE` have none, as they cannot be written without repeating
  an argument or leaving the graphics cursor elsewhere.
- **BASIC V operators** (`<<`, `>>`, `>>>`, `+=`, `-=`, as in `A=1<<3` and `A+=1`). BASIC II and IV stop at each with
  the error they have always had (`No such variable` at the second `<` or `>` of a shift, `Mistake` at the `+` or `-`
  of an assignment; recorded on both ROMs in `basic-v-operators-364`), and they are still red as errors. The hover
  says that BASIC V accepts the operator (BASIC V is not emulated here) and what it does, then gives the ROM's error.
  It does so only where the operator's characters touch: `A=1< <3` and `A+ =1` keep the plain message, as do `*=`,
  `/=`, `^=`, `<<=` and `>>=`, which are a `Mistake` on BASIC V too. On a string (`A$`, `A$(1)` or `$D`, with or
  without `LET`), the hover says that `+=` appends to it and that `-=` is for numbers only: BASIC V 1.05 appends with
  `A$+="x"` and stops with `Type mismatch` at `A$-="x"` (Olly Betts on #365, who ran `A$` with and without `LET`). The
  right side's type is not looked at, so `A$+=1`, also a `Type mismatch` on BASIC V, still says that `+=` appends; only
  the hover's words change, not what is red. There is no quick fix, since `A=A+1` is not the same as `A+=1` (Olly
  Betts on #364, from BASIC V): it reads the left side twice, so its side effects happen twice (`!FNX=!FNX+1` calls
  `FNX` twice, `!FNX+=1` once); `+=` takes the whole expression after it, which `+` does not (from 1, `A+=1OR1` makes
  2 and `A=A+1OR1` makes 3); and `A=A+1` runs where `A` has no value yet, which `A+=1` does not. The shifts have no
  operator in BASIC II or IV to be written with.
- **An `ELSE` that no `IF` is waiting for** (`X%=6ELSE7`, `PRINT 1 ELSE PRINT 2`, and the second `ELSE` of
  `IF0ELSEPRINT"X"ELSEPRINT"Y"`). BASIC skips the rest of the line at any `ELSE` it runs into: right at the end of the
  `THEN` part of an `IF` (or after an `ON` list), a quirk anywhere else. The `ELSE` is red; the text after it is not,
  since BASIC does not read it. BASIC does not nest `IF`: it scans forward for the first `ELSE`, so an `IF` or `ON`
  waits for one `ELSE` and the first it meets is its own. `IF A THEN IF B THEN x ELSE y ELSE z` has its second `ELSE`
  marked, as `IF0ELSEELSEPRINT"x"` does, but an `IF` or `ON` after an `ELSE` waits for another, so
  `IF A THEN x ELSE IF B THEN y ELSE z` is not marked. Suggested by Olly Betts on #319.
- **Text after a target in an `ON ... GOTO`, `GOSUB` or (BASIC IV) `PROC` list** (`ON X GOTO 20E1,30`,
  `ON X GOTO 10,A+1JUNK`, `ON X PROCa JUNK`). BASIC counts commas to find the target it wants, evaluates it and jumps,
  so the text after a target, up to the next comma, the `ELSE` or the end of the statement, is never read and is not an
  error. Its first token is red, with a hover that says what BASIC does. A number straight after `GOTO` or `GOSUB`, or
  after a comma while every target so far has been a bare line number, is a line number token and ends the target:
  `20E1` is line 20, not 200, and `5+5` is line 5, not 10. A target after an expression or after ignored text is read
  as an expression (`20E1,20,+.2E2JUNK` has two line numbers and two expressions), so BASIC's RENUMBER does not touch
  it. A keyword that runs into an exponent number (`ERL+2E1ELSE30`) is part of a name there, so the `ELSE` is not read
  and is red as the first ignored token; where a space before it leaves nothing ignored (an `ON` or `IF` is waiting for
  the `ELSE`), the fix is "Insert a space before ELSE". In a `PROC` list, a target after the first that does not start
  with `PROC`, or does not parse, is left alone, as BASIC reads it only if it is the one it counts to. BASIC II counts
  commas in the raw text, so a comma inside a string splits a target there (`ON 3 GOTO 10,"x,y",30` reads `y"` as the
  third), and nothing after it is marked; BASIC IV reads a string as one item. Suggested by Olly Betts on #335; its
  recorded rows include ones that must stay unmarked (`ON 5 GOTO 10ELSE30`, where the `ELSE` is read). As with the
  assembler's, the oracle takes these marks on trust as ignored text and lists them as STRICTER.
- **An empty target in an `ON ... GOTO`, `GOSUB` or (BASIC IV) `PROC` list** (`ON X GOTO 10,,30`, `ON X GOTO ,20`,
  `ON X PROCp,,PROCq`). BASIC counts commas to the target the value picks and reads only that one, so an empty target
  stops it (`No such variable`, or `ON syntax` in a `PROC` list) only if the value picks it, and is otherwise never
  read (`ON 1 GOTO 10,,30` runs; recorded on both ROMs in `on-empty-target-387`). It is an error, as BASIC's, where it is the
  only target and no `ELSE` follows, so every value stops. Anywhere else it is red as a probable mistake, whatever the
  value, on the token that ends the empty target (a comma, the `ELSE` or the `:`), with a hover that says BASIC stops
  there if the value picks it. At the end of the line (`ON 2 GOTO 10,`) the target may still be typed, so the mark is
  a warning, as for any line that ends too soon, on the empty span after the last comma, which is where the target
  goes. It is there for every value, including the ones BASIC runs (`ON 1 GOTO 10,`). For an `ON ... PROC` list the
  oracle takes it as stricter than the ROM where the ROM runs the line (for `GOTO` and `GOSUB` it never reads the empty
  target, so the oracle leaves it out).
- **`DEF PROC` or `DEF FN` with no name** (`DEF PROC`, `DEF FN(X)=X`, `DEF PROC:X=1`). BASIC skips a `DEF`, so these run
  without error on BASIC II and IV (recorded on both ROMs), but a call needs its name straight after `PROC` or `FN`
  (without one it stops with `Bad call`), so nothing can call the definition. The `PROC` or `FN` is red, with a hover
  that says so. Where the line ends there and the cursor is at its end nothing is red yet, as the name may still be
  typed. Text that only looks like a `DEF` (in a string, after `REM`, `DATA` or `*`) is left alone. The oracle lists
  these as STRICTER.
- **A `DEF` that is not followed by `FN` or `PROC`** (`DEFFModd(x)=x MOD2`, `DEF PROVtock:PRINT"Tock"`, `DEFtick`,
  `DEFEATS=DEFEATS+1`, `DEF `, `DEF GOSUB30:RETURN`). BASIC skips the rest of a line that starts with a `DEF`, whatever
  follows it, so a mistyped, missing or absent `FN` or `PROC` runs without error on BASIC II and IV (recorded on both
  ROMs as `def-not-fn-proc-411`; the tokeniser reads `DEFEATS` as `DEF` and `EATS`, and `DEFFModd` as `DEF` and
  `FModd`) and defines nothing. The `DEF` at the start of a line (after any spaces and an explicit line number) is red,
  with a hover that says it should be followed by `FN` or `PROC`; what follows is skipped, as BASIC does, so it is
  not marked. Where the line ends after `DEF`, spaces or the start of `FN` or `PROC` (`DEF`, `DEF `, `DEF P`, `DEF PRO`)
  and the cursor is at its end nothing is red yet, as the word may still be typed. A `DEF FN` or `DEF PROC` is
  marked only for having no name (above), and a `DEF` further along a line only for where it is (below). Text that only
  looks like a `DEF` (in a string, after `REM`, `DATA` or `*`) is left alone. The oracle lists these as STRICTER.
- **A `DEF` that does not start a line** (`X=1:DEFPROCa`, `IF X THEN DEFFNa=1`, `REPEAT DEF PROCa`). BASIC looks for the
  `DEF` of a `PROC` or `FN` only at the start of each line, after any spaces (Owlet drops tabs, and an explicit line
  number does not count, as every stored line has one), so a `DEF` anywhere else defines nothing and a call to it stops
  with `No such FN/PROC`. A `DEF` that BASIC runs skips the rest of its line, `ELSE` included, and one in a branch an
  `IF` does not take leaves the rest up to the `ELSE` to be read, so neither stops, on BASIC II and IV (recorded on both
  ROMs as `def-not-at-start-392`; the calls need a program, so are probed with a script rather than recorded). The
  `DEF` is red, with a hover that says so, and what follows it up to an `ELSE` or the end of the line is not read as
  the definition (it is never read by BASIC as one), so a mistake there is not marked. A `DEF PROC` or `DEF FN` with no
  name in that place gets this mark alone, and the mark is there as soon as `DEF` is typed. Text that only looks like
  a `DEF` (in a string, after `REM`, `DATA` or `*`) is left alone. The oracle lists these as STRICTER.
- **A `PROC` with no name in an `ON ... PROC` list** (BASIC IV; `ON X PROC,PROCb,PROC ELSE END`, `ON 2 PROC ELSE Y=1`).
  BASIC reads only the target it counts to, so a bare `PROC` stops with `Bad call` only if the value picks it:
  `ON 1 PROC,PROCp,PROC ELSE END` and `ON 3 PROC,PROCp,PROC ELSE END` stop, `ON 2 PROC,PROCp,PROC ELSE END` and
  `ON 2 PROC ELSE Y=1` run (recorded on the Master). Every bare `PROC` of the list is red wherever a `PROC` could be
  valid, as `IF0PROC` is ([red even where it cannot run](highlighting.md#what-red-means)), since it is a latent bug.
  Where every value stops (one target and no `ELSE` after it on the line) it is the ordinary `Bad call` error; in the
  other lists it is marked as stricter than the ROM, on the `PROC`, and the text after it is not also marked as
  ignored. As above, the last `PROC` of a line being typed is not red until the cursor leaves. BASIC II has no
  `ON ... PROC`. The oracle lists these as STRICTER.
- **`ON ERROR LOCAL`** (and its abbreviations, `ON ERROR LOC.`). It is BASIC V syntax, which BASIC II and IV accept with
  another meaning: `ON ERROR` takes the rest of the line as the handler, so the handler is the statement `LOCAL`. An
  error unwinds any procedure before the handler runs, so `LOCAL` is outside one even if the `ON ERROR` was inside a
  `PROC`: it fails with `Not LOCAL`, which runs the handler again. The program loops forever with nothing printed, and
  Escape raises one more error that goes to the same handler (seen on both ROMs by running a program, for #279). The
  `LOCAL` is red, with a hover that says that BASIC V accepts it (not emulated here) and what BASIC II and IV do.
  Nothing after it is marked, since the handler fails before reading it. Suggested by Olly Betts on #279. The handler
  is text the ROM never reads, so the oracle takes the mark on trust, as it does the assembler's.
- **A string where BASIC wants a number, or the other way round** (`PRINT"X"DIV 2`, `X=1+"A"`, `X$="A"+1`, `X=LEN 5`,
  `PRINT STR$A$`, `X=EVAL 1`, `P.SPCA$`, `X=EOF#STR$1`, `P.?A$`, `P.$A$`, `P.-A$`). BASIC raises "Type mismatch" when it
  runs such a statement, not when it reads it, so a program that never gets there is fine. What is red is the
  offending operand, at its first token (Olly Betts on #471): the right side of `- * / ^ MOD DIV AND OR EOR` if it is a
  string, and the right side of `+` or a comparison if it is not the type of the left (`X=1+LEFT$(B$,1)` is red at
  `LEFT$(`). A string on the left of an operator that takes numbers is red at the operator, which cannot follow it. The
  right side of an operator waits while it is typed, as an assignment does (below). What is given to a function or a prefix operator is red at its own first token (the
  argument, not the function: `ABS` is fine in `X=ABS STR$1`, and `STR$` is red), as soon as that token is known to be
  the wrong type, so a word being typed is red whatever follows it, and completions do not offer `STR$` or `STRING$(`
  after `X=ABS S`, or `INT` and `INKEY` after `X=ASC I`. The functions `ASC`, `EVAL`, `LEN`, `VAL`, `OPENIN`, `OPENOUT`
  and `OPENUP` take a string; the other functions, `STR$`, `CHR$`, `SPC`, the channel of `BGET#`, `EOF#`, `EXT#` and
  `PTR#`, the operand of `?`, `!` and `$` (and the right of a binary `?` or `!`) and a unary `-` take a number. So are the
  arguments of statements and of functions that take several (Olly Betts on #473): `CHAIN` and `OSCLI` take a string;
  every other statement's expressions, a `FOR`'s limit and step, an `IF` or `UNTIL` condition, an array subscript, the
  channel of `PRINT#`, `INPUT#`, `BPUT#` and `CLOSE#`, `CALL`'s address and an assembler operand (but not `EQUS`'s)
  take a number; and `LEFT$(`, `MID$(`, `INSTR(`, `RIGHT$(`, `STRING$(`, `POINT(`, `TAB(` and `RND(` take what the ROM
  does. A value
  is a string if it is a string constant, a name or function ending in `$`, `$X`, `TIME$` (BASIC IV, where `TIME` and
  the `$` after it are one word) or a bracket round one; a number if it is a number, any other name or function
  (`TIME` included), what `?` and `!` give, or an operator's result. Anything else, such as the result of a `FN` or of
  `EVAL` on its own, is not known and is never marked; nor are the arguments of a `FN` or a `PROC`. A unary `+` passes
  a string through (`P.+A$` runs), so it is not marked. A `+` of a known type and an unknown one has the known type,
  as the line is a Type mismatch if the unknown turns out to be the other (`IFA$=1+FNn P."X"` and `IFA%="x"+FNs P."X"`
  are red at the `1` and the `"x"`, and `X=1+FNn` is not), while a `+` of a string and a number has no type. Operators bind in BASIC's order, tightest first: `^`, then `* / MOD DIV`, then `+ -`, then comparisons, then `AND`, then `OR` and `EOR`. So `"x"+FNs*2` is red at the `FN`, the right side of the `+`, `IF 2*"x"^2` is red at the `"x"`, and `IF X OR "Y" AND Z` is red at the `"Y"`. A `^` or product that was itself marked has no type, so the operator round it is not marked as well. The oracle cannot test
  these marks: a statement that stops with Type mismatch is inconclusive, and in one that does not run (`IF 0 THEN`)
  the mark is in text BASIC never reads. The other half is the rows recorded for #331 (including `IFA%=1+FNf P."X"`
  and `X=1+FNf`) and in `type-follow-ups`: what BASIC runs without complaint (`PRINT"X"D`, `X$="A"+"B"`, `X=ASC GET$`,
  `P.A$?1`, `P.+A$`, `P.SPC1`), which must stay unmarked. Suggested by Olly Betts on #323, #331 and #334. Because
  completions drop a word that makes the statement red, `PRINT"X"D` no longer offers `DIV`, `AND`, `OR`, `EOR` or
  `MOD`. While a line is typed, a name given where a
  string is wanted (`LEN(B`) waits for its `$` while the cursor is there. Completions right after an `IF` or `UNTIL` are
  not filtered, as the condition may start with a string that is then compared (`IF LEFT$(A$,1)="x"`).
  - **Assignments** (`A=B$`, `A$=1`, `D(1)=B$`, `!80=A$`, `$M=1`, `TIME=B$`, `PTR#0=B$`, `FORI="x"TO2`, and on BASIC IV
    `TIME$=1` and `EXT#0=A$`) are red at the `=` when the value is a string for a number or a
    number for a string, on both machines, and `LET` may start the others. Both ROMs give `Syntax error` for `LET` before `TIME`, `HIMEM`, `LOMEM`, `PAGE`, `PTR#`, `EXT#` and `TIME$`, which is already red, so there is no mismatch to mark there. A `FOR` on a string variable (`FORA$=1TO10`, `FOR$@%=1TO10`, `FORA$(1)=1TO10`) is red at its `=` as a number given to a string: BASIC stops with `FOR variable` whatever the start value is, so that mark is made whatever follows, unless the start value is itself marked. A string for the limit or step of a `FOR` is red where it starts (`FORI=1TOB$`). A value of unknown type (`A=FNs`, `A$=EVAL"B$"`; BASIC II and IV give a
    `FN` the type of whatever its executed `=` returns, whatever its name) is not marked, nor is a value with a mismatch
    of its own, which is marked once, at the first. `READ` and `INPUT` depend on the data, and are not marked. Three
    cases wait while the line is typed: a word at the end that may grow into a keyword of the right type (`A$=L`, for
    `LEFT$(`), and, on BASIC IV, `A$=TIME` (for `TIME$`, while the cursor is at the end of the statement); a string given to a number with the cursor at the end of the
    statement (`A=B$`, which may become `A=B$="x"`); and a lone name with no `%` or `$` as the whole value of a string target (`A$=B`, which may grow a `$`), which is red once the cursor leaves it or the line has been idle.
    Completions right after the `=` of such an assignment (`A=L`, `A$=L`, `LET A=L`, `FORI=L`) offer only the words
    that give the target's type, and so do completions right after an operator or a function, which takes a number or,
    for `+` and a comparison, the type on its left (`A=1+L`, `IF NOT L`, `IF -L`; `IF A$>L` offers `LEFT$(`): `A=L` offers `LEN`, `LN`, `LOG` and `LOMEM`, and `A$=L` offers `LEFT$(`. A word of
    unknown type (`FN`, `EVAL`, and `TIME` on BASIC IV, which may become `TIME$`) is kept. This is stricter than BASIC,
    as `A=LEFT$(B$,1)="x"` runs. A bracket and a unary `+` take either type (`A=(L`, `PRINT +L`).
    Suggested by Olly Betts on #464. The recorded rows for #464 are what BASIC runs without complaint and is not marked
    (`A=A$="a"`, `A$=+X$`, `A=FNf`, `FORI=A TO3:NEXT`, `TIME$="x"`); a mark is in text that is unread when the statement
    cannot run (`IF0THENA=X$`), so none is a row the ROM reads and Owlet marks.
  - **Not a deviation, because BASIC stops on the line anyway**: a string constant after a sign (`PRINT -"A"`,
    `PRINT +"A"`, "No such variable") and `?` or `!` after a string variable (`X=A$?1`, `X=ASC A$?1`, "Syntax error";
    `A$?1=2` is a Mistake). These are red as errors, on the string after the sign and on the `?` after the variable,
    not marked as stricter. (`PRINT A$?1` runs: a string variable does not take a `?` or `!`, so it is two items, `A$`
    then `?1`.)

## The other way: lenient on purpose

One deviation goes the other way, accepting what a Model B's ROM rejects (so it is neither red nor marked). Olly Betts
suggested it on #245: a program written for (or on) the Master with the US spelling `COLOR` should still work on a
Model B.

- **`COLOR` is `COLOUR` on a Model B where that is all it can be.** BASIC II has no `COLOR` (`COLOR 7` is the variable
  `COLOR` and then a Mistake), and BASIC IV makes it the `COLOUR` token (`&FB`) wherever it is. On a Model B, Owlet
  reads a `COLOR` as `COLOUR` only when it starts a statement (at the start of the line, or after a colon, `THEN`,
  `ELSE`, `REPEAT` or `ON ERROR`), what follows is one expression and then the end of the statement (the end of the
  line, a colon or `ELSE`), and the statement is not already valid as written. Anywhere else it is part of a name.
  - Taken: `COLOR7`, `COLOR X`, `COLOR(1)`, `IFC%COLORC%ELSECOLORD%:NEXT`, `X=1:REP.COLORX:P.;X:X=X+1:U.X>7`,
    `ONERRORCOLOR7:GOTO1000`, and in `LETCOLOR=3:COLORCOLOR` only the second `COLOR`, which is a variable as the
    operand.
  - Not taken: `COLORS=7`, `COLOR=7`, `COLOR(1)=7` and `COLOR?1=7` (assignments, valid as written), `LETCOLOR=3`,
    `PRINT COLOR`, `X=COLOR` (not the start of a statement), `COLOR 1,2` and `COLOR 7 7` (not one expression, which
    BASIC II rejects as ever), `color 7` (keywords are upper case, on the Master too), and anything in a string, `REM`,
    `DATA` or `*` command, or on a line of an assembler block that an earlier line opened (the ROM tokenises each line
    on its own, and in a block `COLOR` is assembled text, so the tokeniser carries the block from line to line as the
    highlighter does). A `COLOR` alone at the end of the line is a variable still being typed and is not red. `COLORS`
    alone is read as `COLOUR S`, since that is a whole statement, and goes back to a variable at `COLORS=`.
  - The same reading makes the Model B's tokeniser write `&FB` for it, so the program that runs is the one shown. The
    Master is unchanged: there `COLOR` is a keyword everywhere, as its ROM has it.
  - The recorded rows for BASIC II are still the ROM's answer, and are checked against `BasicIIDialect`; the editor's
    Model B is `ModelBDialect`, BASIC II plus this, and the rows it is lenient on are `LenientThanRom` in
    `test/rom-tables.js`, which must have no mark. The oracle lists them apart as LENIENT, not as false-valids,
    wherever a `COLOR` was read as `COLOUR`.

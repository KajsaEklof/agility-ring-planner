# ADR 0008 — Shared walks: one course walk for up to three small classes

## Status
Accepted. Amends ADR 0001 (exported class names can carry a `*`) and ADR 0006 (Auto-order may not separate a shared walk).

## Context

Every class has its own course walk, 5 minutes by default, even when only the jump height changes and the course stays the same. For a run of small classes that is a lot of ring time spent on handlers walking a course that has not changed.

From 1 January 2027, Royal Kennel Club regulation H(1)(B)1.c ([changes to agility regulations for 2027](https://www.royalkennelclub.com/media/z23fq32c/changes-to-agility-h-regulations-for-2027-final.pdf)) allows these walks to be shared:

> It is permitted to combine a maximum of 3 consecutive heights for course walking when there is less than 40 combined entries across the heights. If the decision is made to combine heights for course walking it must be communicated prior to the day of the show to competitors and ideally at the time of publication of the ring plan.

Two things shape the design. The organiser has to make the decision and announce it, so the app cannot make it for them. And a shared walk makes every later class in the ring start earlier, which changes what overlaps in other rings. On two real shows (60 possible shared walks over eight days, 30-minute lunch), sharing one walk on its own left the clash count unchanged 40 times, lowered it 13 times and raised it 7 times. Sharing all of them raised the count on every day of one show.

## Decision

### Which classes can share a walk

Classes in one ring can share a walk when all of these hold:

- they are next to each other in the running order;
- they run the same course (same type and grade range, the rule that also decides whether a rebuild is needed);
- there are at most 3 of them;
- they have fewer than 40 entries in total;
- the lunch break does not fall between them.

"Consecutive heights" is read as consecutive in the **running order**. Small followed by Large qualifies, although other heights lie between them in size.

The limit counts **classes**, not heights. When Graded and Combined classes share a course, four classes can cover only two heights. Counting classes is simpler and never allows more than the regulation does.

The limits are fixed in code, not show settings, because they come from the regulation.

### The gap is zero

Classes in a shared walk run back to back with no gap. The first class of the group keeps its normal gap, including any course change. Pinning a later class in the group still holds it at its pinned time, and the ring waits.

### The organiser decides, within the rule

The app suggests shared walks and changes no times until the organiser accepts one. It never offers a shared walk outside the rule. When a chosen pair does not qualify, it says why, e.g. "46 entries, the limit is 39".

Suggestions are built from the top of each ring, adding classes to a group while they fit. Any part of a valid group is also valid, so this always saves the most walks possible. The organiser can choose a different valid group by hand.

A pair is not suggested when its lower class is pinned. The pin holds that class at its own time, so sharing would save nothing. The organiser can still share that walk by hand.

Each suggestion shows the time it saves and its effect on clashes. "Share all" skips suggestions that would add a clash and leaves them in the list with the reason; the organiser can still accept those one at a time.

Shared walks are free for every account. They are part of getting the times right, and timing runs in the browser, where a plan gate cannot be enforced.

### What happens when the plan changes

- **Moving a class** keeps whatever part of the group still qualifies. A class dropped into the middle splits the group there and does not join it. The app says what changed.
- **Lunch:** the automatic lunch break goes to the nearest class boundary outside a shared walk. If the only boundaries between 11:00 and 13:00 are inside one, it goes to the nearest boundary outside it, even though that is outside those hours, because a break at 13:10 is better than none. Dragging lunch into a group splits the group there. The walk after lunch is not charged anyway, so sharing across it would save nothing.
- **Auto-order** keeps groups together. A course that contains a shared walk runs in the organiser's height order or its exact reverse, never in the standard height order, which could separate the group.
- **Undo** treats each change as a board edit (ADR 0007). "Share all" is one edit.

### Export marks every shared class with `*`

Every class in a shared walk is exported with `*` straight after its name, e.g. `4 Sml Agility C1-2*`. The class name is the part of the file that competitors see in a published ring plan. The organiser explains the mark to competitors. After exporting a file that contains one, the app reminds them that the regulation requires this before the day of the show.

### Import restores shared walks

Import removes the `*` before reading the class name. Left in place, it hides the grade range, so the class would never clash and its grades would be missing from the next export.

Neighbouring starred classes on the same course are then divided into groups that follow the rule and leave no class without a partner. Four in a row can only be two pairs. Five or more can sometimes be divided in more than one way, and import picks the division that saves the most walks. If two divisions save the same number, the larger group goes first, as in the app's own suggestions.

If a group no longer qualifies, for example because late entries take it over the limit, the whole shared walk is dropped and the organiser is told which classes were in it. Keeping two of its three classes would be the app choosing who walks together. A starred class with no starred neighbour on the same course is dropped in the same way.

## Alternatives rejected

**Share qualifying walks automatically.** Less work for the organiser, but times would change because of a decision they have not made and that the regulation requires them to announce.

**Allow any group, with a warning.** Clashes work this way because a clash is a trade-off the organiser may accept. Going over the limit breaks a regulation.

**Read "consecutive heights" as adjacent in size.** Stricter: one real show would have at most 29 walks to save instead of 40. Three other test plans gave the same result under both readings.

**A configurable gap for resetting jump heights.** Bars still have to be moved between heights, but it is a small amount of time and would be one more setting to explain. The cost is listed under trade-offs.

**Announce shared walks in the ring's `Note:` line.** It could name each group exactly, but it sits apart from the classes it describes. The class name is what is expected to carry through to Agility Plaza.

**Mark touching groups differently (`*` and `**`).** It would show competitors where one group ends and the next begins, at the cost of a second symbol to explain.

**Let Auto-order look for orders that allow more shared walks.** It would add a third goal alongside clashes and competitor day-span, whose weights are already hard to balance (ADR 0006).

## Consequences

**Gains:**
- Rings with many small classes finish earlier, by up to 25 minutes in the real plans measured
- Organisers can use the regulation without working out by hand which classes qualify
- A shared walk survives export and import

**Trade-offs:**
- If the Royal Kennel Club rules that "consecutive heights" means adjacent in size, some shared walks the app allows will break the regulation and the rule here must be tightened
- Two touching groups on the same course both carry `*`, so a competitor cannot tell from the file where one ends and the next begins; the organiser has to explain it
- When touching groups on one course can be divided in more than one way, import may group them differently from the organiser: three pairs in a row come back as two groups of three if the entries allow it
- The mark depends on Agility Plaza publishing the class name from the uploaded file rather than its own copy. A test show confirmed that it does. If Plaza stops doing so, the mark no longer reaches competitors
- A class whose real name ends in `*` would lose it on import. None of the 500 classes in the two real shows does
- Rings can run slightly later than planned, because the time to reset jump heights is not counted
- Go and TypeScript must both apply the zero gap, checked by `npm run check:timing-parity`

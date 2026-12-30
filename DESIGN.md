---
name: Agility Ring Planner
description: A judge's course plan to walk; squared paper, black line-work, red-pen notes and one contact-zone yellow way in.
colors:
  paper: "#ffffff"
  panel: "#ffffff"
  rule: "#cbd9ee"
  ink: "#14161a"
  ink-soft: "#3a3f49"
  pen: "#b3261e"
  zone: "#f2c400"
  on-zone: "#14161a"
  focus: "#1d4fb8"
  ground-edge: "#aebfdc"
  well: "#f3f6fb"
  night-paper: "#10151d"
  night-panel: "#151c27"
  night-rule: "#233148"
  night-ink: "#eef1f6"
  night-ink-soft: "#c3cad6"
  night-pen: "#ff8f87"
  night-zone: "#f2c400"
  night-on-zone: "#10151d"
  night-focus: "#8fb4ff"
  night-ground-edge: "#2c3d59"
  night-well: "#0c1017"
typography:
  display:
    fontFamily: "Overpass, Atkinson Hyperlegible, sans-serif"
    fontSize: "clamp(2.3rem, 4.3vw, 3.9rem)"
    fontWeight: 900
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Overpass, Atkinson Hyperlegible, sans-serif"
    fontSize: "clamp(1.9rem, 3.2vw, 2.7rem)"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Overpass, Atkinson Hyperlegible, sans-serif"
    fontSize: "1.35rem"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "0em"
  obstacle-number:
    fontFamily: "Overpass, sans-serif"
    fontSize: "1.6rem"
    fontWeight: 900
    lineHeight: 1
  obstacle-number-phone:
    fontFamily: "Overpass, sans-serif"
    fontSize: "1.3rem"
    fontWeight: 900
    lineHeight: 1
  action:
    fontFamily: "Overpass, sans-serif"
    fontSize: "1.15rem"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0.01em"
  body:
    fontFamily: "Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.6
  body-phone:
    fontFamily: "Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.6
  lead:
    fontFamily: "Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Atkinson Hyperlegible, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.1
  pen-note:
    fontFamily: "Caveat, Bradley Hand, cursive"
    fontSize: "1.6rem"
    fontWeight: 700
    lineHeight: 1.15
  signature:
    fontFamily: "Caveat, Bradley Hand, cursive"
    fontSize: "2.2rem"
    fontWeight: 700
    lineHeight: 1
rounded:
  focus: "4px"
  control: "6px"
  action: "8px"
  file: "10px"
  number: "50%"
  pill: "999px"
spacing:
  grid: "32px"
  rule-weight: "3px"
  control-weight: "2px"
  gutter: "2.75rem"
  section-y: "2.5rem"
  section-x: "2rem"
  ground: "1.5rem"
  sheet-max: "1320px"
  content-max: "1120px"
components:
  button-action:
    backgroundColor: "{colors.zone}"
    textColor: "{colors.on-zone}"
    typography: "{typography.action}"
    rounded: "{rounded.action}"
    padding: "0.9rem 1.4rem"
    height: "3.25rem"
  theme-switch:
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "2.5rem"
  obstacle-number:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.obstacle-number}"
    rounded: "{rounded.number}"
    size: "3.4rem"
  ground:
    backgroundColor: "{colors.panel}"
    rounded: "0"
    padding: "1.5rem"
  file-card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.file}"
    padding: "0.9rem 1rem"
---

# Design System: Agility Ring Planner

## Overview

**Creative North Star: "The Judge's Course Plan"**

Every surface is a printed agility course plan laid on the organiser's desk: a white sheet of squared paper with pale blue rules, a thick black border and a title strip across the top, black line-work for everything structural, and a judge's red biro for anything that needs attention. Content is a course to walk. Sections are numbered obstacles in drawn circles, each on its own square-edged ground, zigzagging left and right down the sheet; a curved dashed course path swings across the grid from obstacle to obstacle, and the walk ends at FINISH. The night version is the same plan as a dark print with light lines; nothing about the structure changes, only the ink and the sheet swap.

The world is defined by the shipped landing page (`landing/index.html`) and carried into the React app in `frontend/` (see **The App** under Layout). The app's token block (`frontend/src/index.css`) repeats these names and values and maps the UI kit's names onto them; it adds no parallel palette.

Density is generous and legible over clever. The readers are often older volunteers at a laptop, so type is large (18px body), contrast is high in both themes, every control carries its words, and meaning never rides on colour alone (WCAG 2.2 AA is the floor, as PRODUCT.md binds). The grid paper is atmosphere; reading text always sits on a solid panel, never on the rules.

**Key Characteristics:**
- Squared paper ground (32px grid of 1px pale blue rules) inside a single 3px black-bordered sheet.
- Black line-work at two weights: 3px for structure (sheet, obstacle circles, title block), 2px for controls; file cards use a thin 1.5px edge so they read as paper, not buttons.
- Numbered obstacle circles and a dashed course path carry the reading order.
- One red pen for clashes and the judge's handwritten notes; always paired with words and an icon.
- One contact-zone yellow, reserved for the single primary action.
- Paper and night print themes from one token block; the OS setting is followed until the visitor presses the toggle.

## Colors

A printed plan: white sheet, black ink, one red biro, one yellow contact zone, and three ring line colours; everything else is a tone of ink.

### Primary
- **Contact-Zone Yellow** (`zone`): the painted contact zone on an A-frame, the one place on the sheet a dog must touch. Reserved for the primary action ("Upload your ring plan" and its repeats), the skip link and text selection. Text on it is `on-zone` (near-black in both themes, 11:1). The same yellow serves both themes.

### Secondary
- **Judge's Red Biro** (`pen`, night `night-pen`): clashes and the judge's handwritten notes. The judge's note under the export, the founder's signature, the underline under "fix it before show day", link hover underlines, the text caret. 6.6:1 on paper, 7.6:1 on the night sheet.

### Tertiary
- **Focus Blue** (`focus`, night `night-focus`): the keyboard focus ring. 8:1 on paper. Also the browser `accent-color`.

### Neutral
- **Sheet White** (`paper`, night `night-paper` #10151d deep blue-black): the sheet under the grid.
- **Panel** (`panel`, night `night-panel`): the solid ground under all reading text: obstacle grounds, FINISH ground, title strip, title block, FAQ rows, footer. Each obstacle ground carries a 1px hairline edge (`ground-edge`: `#aebfdc` on paper, `#2c3d59` in dark mode), one shade darker than the grid rules, drawn as an inside outline so the ground's size doesn't change; on paper, where panel equals sheet, it gives the ground a clean edge instead of wherever the grid stops. On paper it equals the sheet; at night it lifts one step above the sheet.
- **Grid Rule Blue** (`rule`, night `night-rule`): the squared-paper lines and the dotted ring lanes. Decorative only; never carries meaning or text contrast.
- **Ink** (`ink`, night `night-ink`): body text, headings, every border and line-work, the course path. 18:1 on paper, 16:1 at night.
- **Soft Ink** (`ink-soft`, night `night-ink-soft`): secondary text (after-action line, judge's note explanation, footer). 10:1 on paper; never a mid-grey.

### Named Rules
**The One Zone Rule.** Contact-zone yellow marks the single way in. Only the primary action (and the skip link and selection, which are browser affordances) wears it. Other controls are ink: the "Open the app" button is an ink outline, links are ink text. Yellow is the only filled action.

**The Red Pen Rule.** Red belongs to the judge: clashes, handwritten notes, and the one hand-drawn underline under the page's promise ("fix it before show day") only. Wherever a clash is shown (in the app, or in the demo video), it is red pen plus the word "Clash" plus the warning-triangle icon; colour alone never carries a clash.

**The Solid Ground Rule.** Reading text never sits on the grid rules. Every block of text has a `panel` ground; the grid shows only in gutters, where the course path runs.

## Typography

**Display Font:** Overpass (with Atkinson Hyperlegible, sans-serif); one variable file, weights 100 to 900, self-hosted.
**Body Font:** Atkinson Hyperlegible 400 and 700 (with system-ui, sans-serif).
**Handwriting:** Caveat 700 (with Bradley Hand, cursive), for the judge's red-pen notes only.

**Character:** Overpass is signage lettering, heavy and plain, the voice of a printed plan's headings and obstacle numbers. Atkinson Hyperlegible was drawn by the Braille Institute so similar letters stay distinct for low-vision readers; it carries everything people read and every button label. All four families are self-hosted WOFF2, split latin / latin-ext by `unicode-range`, with `font-display: swap`.

### Hierarchy
- **Display** (Overpass 900, clamp(2.3rem, 4.3vw, 3.9rem), 1.05, -0.025em): the one page headline inside obstacle 1.
- **Headline** (Overpass 800, clamp(1.9rem, 3.2vw, 2.7rem), 1.05, -0.02em): each numbered obstacle's heading. Balanced wrapping.
- **Title** (Overpass 800, 1.1rem, 1.05): file-card names.
- **Obstacle number** (Overpass 900, 1.6rem; 1.3rem on phones): the digit inside an obstacle circle; FINISH at 1rem with 0.08em tracking.
- **Action** (Overpass 900, 1.15rem, 0.01em): the contact-zone button label only.
- **Lead** (Atkinson 400, 1.25rem; 1.1rem on phones, max 34rem): the paragraph under the display headline.
- **Body** (Atkinson 400, 1.125rem / 1.6; 1.0625rem on phones): all reading text, held to roughly 36rem per paragraph. Pretty wrapping.
- **Label** (Atkinson 700, 1rem / 1.1): nav links, FAQ questions (1.15rem).
- **Pen note** (Caveat 700, 1.6rem / 1.15; 1.9rem for the rotated judge's note; 2.2rem for the founder signature): red-pen annotations.

### Named Rules
**The Handwriting Is The Judge Rule.** Caveat appears only as the judge's red pen (the "Honest limit" lead-in, the founder's "Hello" and signature). It never sets a heading, a button or a paragraph of explanation; any explanation under a handwritten note is set in Atkinson at body size.

## Layout

The page is one sheet: max 1320px wide, centred with a 2rem margin, bordered 3px in ink. Inside it, a title strip runs across the top (wordmark left, nav right, wrapping). Content follows a course: obstacle 1 sits on a panel ground on the left (`.hero`), up to 48rem wide, and the demo video of the app sits directly below it on its own panel ground (`.demo`) at the full width of the course, so the app's class cards and clash marks are readable on a laptop. Both sit in a `.hero-row` that carries `data-path-ground`, so the course path runs down the left margin past the video before it swings to obstacle 2. Every later obstacle sits on its own square-edged panel ground, padded 1.5rem, alternating left and right (`zig-l` / `zig-r`): obstacles 2 and 3 up to 42rem wide, 4 and the questions up to 56rem. A `zig-l` ground stops 3rem short of the right edge so its circle always fits. Grounds are 6.5rem apart (`--leg-gap`); the sheet keeps a 5rem left gutter for circle 1 and the path (`--gutter`) and a 2rem right margin (`--edge`). The course ends at FINISH: a `zig-l` ground up to 46rem wide holding one row (the FINISH pill, the yellow upload action and a short note), which the path runs into. After it, off the course, the title block (two cells at 880px and up, divided by a 3px rule) holds the founder note and the beta, the way a course plan's title block sits apart from the route. A one-line footer under a 3px rule closes the sheet: copyright, contact and Back to the top.

From 641px up, each number circle sits in the blank margin beside its ground's top corner, on the side the zigzag leaves empty (left of `zig-r` grounds and obstacle 1, right of `zig-l`), and the text takes the ground's full width. The course path is one SVG laid over the whole sheet: it enters every circle at the top and leaves at the bottom, runs straight down the empty side of that ground, then an S-bend (a cubic Bézier, vertical at both ends) carries it to the top of the next circle. Past the title block it bends to the left rail (the line through circle 1). It never crosses text and ignores pointer events. On phones circles stack above their text, as a two-row grid.

Spacing follows the 32px paper grid loosely, with rem steps of 0.5, 0.75, 1, 1.5, 2, 2.5 and 2.75. Breakpoints are 640px (phone), 880px (title block splits) and 936px (navigation folds into the Menu button).

At 640px and below: the sheet loses its outer margin and side borders, grounds go full width with 1.75rem between them (inside a 1.75rem left margin and a 0.75rem right one), and number circles shrink to 2.75rem and stack above their text. The course path becomes one straight dashed line down the middle of the left margin, with a short level tick into the left of each circle and of the FINISH pill. A "Best on a laptop" note shows under the hero's account line on phones only.

### The App

The planner (`frontend/`) is the same sheet without the squared paper. The board is dense, with cards, time lines and clash marks across four or more rings, and grid lines behind it would be noise, so every app surface is a plain `paper` sheet. The rest of the world carries over:

- **Title strip:** every page's navigation bar, and the plan board's two-row toolbar, is a `panel` closed by a 3px ink rule, with the wordmark (jump wing plus name) at the left. Links are Atkinson 700, red-pen underline on hover, ink underline for the current page. The footer sits under a 3px ink rule.
- **Ring lanes:** each ring's lane is a `well` (`#f3f6fb`, night `#0c1017`), a quiet ground one step off the sheet, so the class cards on it read as slips of `panel`. Lanes and their headers are square-edged; ring names are Overpass 800. A lane being dragged over deepens to `rule`.
- **Height tag:** a class card shows its height, right after the class number, as a small filled tag ("LGE", "INT", "MED", "SML", "MIC"): Overpass 800 at 10px in capitals, 16px tall, 3px radius, `on-height` text on the height's colour (`height-lge` blue `#2b55a3`, `height-int` violet `#7a3fa8`, `height-med` teal `#127a7a`, `height-sml` copper `#a0561a`, `height-mic` charcoal `#2b303a`, near-white `#e3e7ee` at night, `height-any` slate `#5b6372`; lighter versions with dark text at night). A combined height ("Int/Lge") splits the tag half and half. The tag says the height in word and colour together, so it never relies on colour alone. The height colours avoid pen red, zone yellow and course green, which already mean something. Each height is one variable, so a future user setting can recolour every tag and the key in one place. The grade ("G1–3", "C5–7") sits right beside the tag in bold ink, then the class type, so the top row reads "#12 LGE G1–3 Agility": height and grade are read together as one label, because together they say which dogs run. A class named in words (clash notes and lists, menus, History, toasts) uses the same order, "#12 Lge G1–3 Agility". In a narrow column the type is cut short first, then the number (only on the narrowest clash cards); never the tag, the grade or the Clash tag. A sliver card, too short for a tag, is filled with a pale tint of its height colour instead. Height is never a bar down one side of the card. The board's **key** sits above the lanes: each tag beside its full name.
- **Buttons:** the UI kit's `default` button is the contact-zone yellow action (2px ink border, hover lift), used once per view region: Generate plan, Auto-order, a dialog's confirm, Join the beta. `outline` is the 2px ink outline for secondary actions (Export, Next clash, Cancel); `ghost` is words and an icon. The navigation bar carries no yellow, since the page below always has its own action.
- **State marks are ink:** the kit's `primary` colour is ink, not yellow, because it marks state (the board's time line, drop markers, a pinned class, a ticked checkbox) and the One Zone Rule keeps yellow for actions.
- **Errors are ink, not red:** the kit's `destructive` colour is ink, so error text, invalid fields and danger buttons never borrow the clash red (the Red Pen Rule). An error message is bold ink with a circled "!" icon in front (`ErrorMessage`), read out to screen readers as it appears. Delete buttons are `ghost`: a bin icon and the word.
- **Overrun:** a class pinned to start before the class ahead of it can finish has a 2px ink border and a clock-with-"!" icon beside its pin, with the minutes in its tooltip. It is a timing problem in one ring, not a clash, so it carries no red and no tint.
- **Panels:** cards are square with a `ground-edge` hairline; dialogs carry a 3px ink border, the settings and Auto-order drawers a 3px ink edge, menus a 2px ink border. All flat; the dimmed backdrop behind a dialog is plain, never blurred.
- **Controls:** inputs, textareas and checkboxes are 2px `ink-soft` outlines on the panel; focus is the 3px focus-blue ring.
- **Lunch break:** an empty slip with a 2px dashed soft-ink edge, a cup icon and its name; a pause in the course, not a class.
- **Shared walk:** the cards touch, step 10px to the right, and a 2px ink bracket ("[") runs down the space on their left, from the top of the first card to the bottom of the last. It is ink because red is for clashes and yellow is for actions; it is a bracket rather than a coloured edge so it is never read as a height. Each card also names the classes it walks with, in its tooltip and for screen readers.
- **Walk together:** a suggestion, so it is quiet. A footprints icon and two words in soft ink at 11px, no border, filling the gap between the two cards; hover darkens the text to ink on a `rule` ground. The gap is about 15px tall, too small to be the only way in, so the Move menu offers the same action at full size.
- **Theme:** paper and night print from the same token block, following the OS until the visitor presses the switch (in the navigation bar, and as a Dark mode row in the plan board's Menu). The choice is stored under the same `themeMode` key as the landing page, so it carries across both.
- **Type:** Atkinson Hyperlegible for everything people read and every control, at the app's working sizes (14px on the board, not the landing's 18px body); Overpass for the wordmark, page headings, the show name, ring names and panel titles. Caveat is not used in the app.

## Elevation & Depth

Flat. A printed plan has no shadows; depth comes from line weight and tonal grounds. The sheet is the grid; panels are solid ground above it; the night print lifts panels one step lighter than the sheet. Layering is literal: the course path draws over the grid, and number circles sit over the path's ends.

### Shadow Vocabulary
- **Action lift** (`--lift-shadow` with `translateY(-2px)`): hover on the yellow action and on "Open the app". On paper `0 8px 18px -8px rgb(0 0 0 / 0.45)`; in dark mode a faint light glow, `0 8px 20px -8px rgb(238 241 246 / 0.35)`, because a dark shadow vanishes on the dark sheet. Under reduced motion the lift happens instantly.

### Named Rules
**The Flat Print Rule.** Surfaces are flat at rest. The only shadow is the action's hover lift, a response to the pointer.

## Shapes

Line-work defines every shape. Two weights: 3px for structure (sheet, title strip rule, obstacle circles, title block, footer rule) and 2px for controls and dividers (switch track, nav app link, FAQ rules).

- **Obstacle circles:** 3.4rem drawn circles (2.75rem on phones), 3px ink, panel fill. FINISH is the same line as a pill.
- **Course path:** a 2.5px dashed ink line (7 on, 7 off), curved, with no arrowheads.
- **Radii step with size:** focus 4px, controls 6px, action 8px. Ground panels and file cards are square-edged: rounded corners mean "you can click this".
- **Icons:** inline SVG line icons, stroked in `currentColor` at 2.4 (3 on the action), round caps and joins, 1.1em. The wordmark is a drawn jump wing (two posts and a pole).

## Components

### Buttons
Tactile and plain: ink line, words always visible.
- **Action (primary):** contact-zone yellow, `on-zone` text, 3px ink border, 8px radius, min height 3.25rem, Overpass 900 label with a trailing arrow icon. Hover lifts 2px with the action shadow (160ms, cubic-bezier(0.16, 1, 0.3, 1)). One per view region; repeated at FINISH with the same destination (the hero and FINISH are the only yellow on the page).
- **Dark mode switch:** a sun, a 2px-bordered pill track with a sliding thumb, and a moon, min height 2.5rem; `role="switch"` with `aria-checked`, the current mode's icon at full strength and the other faded. The choice persists in localStorage and is applied before paint.
- **Focus:** one ring for every interactive element: 3px solid `focus`, 3px offset, 4px radius.

### Navigation
The title strip: wordmark (jump wing plus name, Overpass 900 1.25rem) left; Atkinson 700 links right, underlined in red pen on hover; "Open the app" as an ink-outlined button (2px ink border on the panel) that lifts with the action shadow on hover; the night print switch last (sun, sliding track, moon; `role="switch"`). Below 936px the links fold behind a "Menu" button (2px ink border, 6px radius, three-bar icon that turns to a cross, ink-filled while open; a disclosure with `aria-expanded`). The open menu drops down under the strip as a panel: one link per row at 1.15rem with 2px rule-blue dividers, then "Open the app", then the switch with its "Dark mode" label shown. It closes on a link, Escape (focus returns to the button), a click outside, or the window widening. Without JavaScript the links stay visible and wrap.

### Cards / Containers
- **File card:** a sheet of paper, not a control: panel fill, 1.5px ink edge, square corners, the top-right corner folded over (ink crease, pale `ground-edge` flap), Overpass 800 name, a short Atkinson list. Two cards joined by a drawn arrow show a round trip; below 880px they stack with the arrow pointing down.
- **Title block:** the boxed table in a course plan's corner: 3px ink border, panel ground, cells divided by a 3px rule. Its beta cell holds the access table: one ruled row per level (No account, Free account, Beta), term in Overpass 700 soft ink beside what it gives, rows split by a 1px ground-edge hairline between 2px ink rules top and bottom; the Beta term is bold ink. The page never uses the word "Pro".
- **FAQ rows:** native `details`, 2px ink rules between rows on a panel ground, Atkinson 700 questions, a chevron that turns 180deg on open (200ms ease-out).

### Judge's Note
A short Caveat red-pen lead-in ("Honest limit", 1.6rem, tilted -2deg like a margin jotting), then the claim in Atkinson 700 at 1.25rem in ink, then the explanation in Atkinson at body size and soft ink. A 3px red-pen rule down the left holds the three lines together. The claim is never set in Caveat, so the most important honest sentence stays the easiest to read.

### Motion
State changes are short (140 to 200ms ease-out): the action and "Open the app" lift, the switch thumb slides, FAQ chevrons turn. Under `prefers-reduced-motion: reduce` they change instantly and smooth scrolling is off. The demo video is the one authored motion: a silent screen recording of the real app (the clashes on the board, a moved class, auto-order, export) that plays muted on a loop below obstacle 1, with an ink-outlined Play/Pause button and a "What the video shows" text version. Under `prefers-reduced-motion: reduce` a still screenshot shows instead and the video plays only when Play is pressed; without JavaScript it shows the browser's own controls and never starts by itself.

## Do's and Don'ts

### Do:
- **Do** keep the squared paper (32px grid, 1px `rule` lines) as the ground, with every block of reading text on a solid `panel`.
- **Do** draw structure in ink at 3px and controls at 2px.
- **Do** number sections as obstacle circles and join them with the dashed course path, ending at FINISH.
- **Do** reserve contact-zone yellow for the one primary action.
- **Do** mark every clash shown (in the app or the video) with red pen, the word "Clash" and the warning-triangle icon.
- **Do** keep text at 4.5:1 or better and borders, clash markers and focus rings at 3:1 or better in both themes; targets at least 24 by 24px (controls here are 40px and up).
- **Do** define every colour in the one token block, with the night print as the same names under the dark-theme selectors.

### Don't:
- **Don't** show a clash, warning or ring by colour alone.
- **Don't** use yellow on any other button, a highlight or decoration.
- **Don't** use red for anything but clashes, the judge's notes and the one promise underline.
- **Don't** set headings, buttons or explanations in Caveat.
- **Don't** put reading text directly on the grid rules.
- **Don't** add shadows to surfaces at rest; depth is line weight and ground.
- **Don't** add motion beyond short state transitions (and the demo video), and never animate under reduced motion.
- **Don't** use a mid-grey for secondary text; soft ink stays at 10:1.

# P2P screen standard

Owner-approved simplification, 2026-12-21. Every new or changed screen follows this. It keeps the app simple
without lowering quality. Names come from [word-list.md](word-list.md).

## 1. Shape of a screen

1. **One title** at the top, from the word list. No second, repeated title below it.
2. **One short line** under the title saying what the screen is for (optional on tabs).
3. **Back** always works: if there is no history, it goes to the Home tab.
4. **One main button** per screen or card (filled). Everything else is a secondary or quiet button.
5. **Cards before lists.** Group related actions in one card with a main tap and up to four quick links,
   instead of a long list of separate rows.
6. **Nothing repeated.** One feature has one home. Other screens may link to it, but never copy it.

## 2. Showing features

1. New members (Seed) see the essentials first. Tools for leading others appear as people grow
   (rules in `artifacts/mobile/lib/disclosure.ts`). Hiding never blocks a link or touches data.
2. A section with nothing in it is hidden, unless it helps the person start (then it says how).
3. Live things (live rooms, calls) only show while they are live.

## 3. Words

1. Plain words and short sentences. Buttons say what they do ("Open Kingdom School").
2. Only names from the word list. Same capitals everywhere.
3. Empty states say what to do next, kindly ("Nothing in progress yet. Choose where to begin below.").
4. Errors never show technical text; they say what happened and what to try.

## 4. Quality that never changes

1. Every tappable element has an accessibility role and label; tap targets are at least 44 points.
2. Works in every theme (light and dark) and on phone and tablet widths.
3. One screen's error never breaks the app (screen error boundary).
4. New text is added to `locales/en.json` so it can be translated into every app language.
5. Every change is also made in the App Manual film (owner rule).

## 5. Checking a screen

Before a screen is finished, check: one title · one main button · names from the word list · no repeats ·
empty state · back works · accessibility labels · light and dark · phone and tablet.

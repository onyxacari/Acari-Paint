# Helping out

Brushes, prompts, words and small games are all easy places to start. For something big, open an issue first so nobody does the work twice.

```
npm install
npm run dev:server     # one terminal
npm run dev:client     # another, then open http://localhost:5173
```

Before you send a pull request:

```
npm run typecheck
npm test
```

There's no UI framework. `h('button', { class: 'btn' }, 'OK')` in `client/src/dom.ts` makes an element, and that's most of what you need to know.

## Add a prompt

`server/prompts.ts` has the daily prompts, separated by `|`, and the optional rules under them. Add yours to the end. The day picks one by counting through the list in steps, so the tests will complain if the new length makes some prompts never come up. Adding one more fixes it.

Words for Draw & Guess are in `server/words.ts`: `little` is easy, `everyone` is normal, `tricky` is hard.

## Add a brush

Brushes are entries in `shared/art/brushes.ts`. Pick the set it belongs to and give it a name and whatever differs from `plain`:

```ts
'Dry Marker': { size: 30, flow: 0.4, spacing: 0.06, tip: 'square', grain: 'rough', depth: 0.6, build: true },
```

Every setting is explained in the `Brush` interface at the top of that file. It shows up in the brush list, in private rooms and in exported brush files by itself.

Then run the brush test once to record what your brush draws, and commit the file it changes:

```
UPDATE=1 node --test test/exact.test.ts
```

In PowerShell: `$env:UPDATE=1; node --test test/exact.test.ts; $env:UPDATE=$null`.

### If you change how brushes draw

Rooms send strokes, not pixels, and every browser has to end up with the same picture. In anything under `shared/` that draws:

- Use `sin`, `cos`, `atan2` and `hypot` from `shared/art/exact.ts`. Browsers round the ones in `Math` differently.
- No `Math.random()`. Each stroke carries a seed.
- Don't draw with the browser's canvas.

Rooms are also stored as strokes, so a change to an existing brush changes pictures people have already made. The brush test fails when that happens. `npm run engines` compares Chrome, Firefox and Safari. It runs on every pull request.

## Add a desktop game

The games are in `client/src/games.ts`, with their rules in `client/src/play.ts` so they can be tested without a browser. Color Match is a good one to copy.

1. Put the rules in `play.ts` and a test in `test/play.test.ts`.
2. Write a function in `games.ts` that calls `mini('yourgame', () => win({ ... }))`.
3. Draw a 16x16 and a 32x32 icon in `client/src/pix.ts`.
4. Add a line to `GAMES` at the bottom of `games.ts`. That puts it in the Games folder and the menu.

It should work with a mouse, a finger and a keyboard, and fit a phone.

## Style

Match the code around you. Text in the app is short and plain, and says what to do next when something goes wrong.

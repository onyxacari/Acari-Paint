# Acari Paint

A paint studio and shared pixel wall that lives inside a fake Windows 98 desktop. Draw on your own, open a room with friends, or leave a pixel on the wall. No accounts.

**[Try it in your browser](https://onyxacari.github.io/Acari-Paint/)**. That copy has the studio, the games and a Plaza of your own. Rooms and the shared Plaza need a server.

![The desktop, with Solitaire, a picture puzzle and the Idea Machine open](docs/desktop.png)

## What's in it

**Paint.** Layers, dozens of brushes, paint that mixes like real pigment, animation, and time-lapses. It opens Photoshop files and brush packs. Your pictures stay in your browser.

![The studio, with the brush list and layers](docs/studio.png)

**The Plaza.** One big wall for everyone, one pixel at a time.

![Pixel art on the Plaza](docs/plaza.png)

**Private rooms.** Send a link and draw on the same canvas live, or play Draw & Guess, Telephone, Exquisite Corpse and 60-second doodle battles.

**For when you're stuck.** A new prompt every day with a wall of everyone's entries, an Idea Machine, and a timer for sketching from your own photos.

**For when you're avoiding drawing.** Solitaire, Minesweeper, Snake, a puzzle made from your own pictures, and a color matching game.

## Run it

You need Node 22.18 or newer.

```
npm install
npm run build
npm start
```

Then open http://localhost:3000. Anyone on your Wi-Fi can join using your computer's address.

To work on it, run `npm run dev:server` and `npm run dev:client` in two terminals and open http://localhost:5173. `npm test` runs the tests.

### Just want the paint program?

Download `Acari-Paint.html` from [Releases](https://github.com/onyxacari/Acari-Paint/releases) and double-click it. It works offline. Rooms and the shared Plaza still need a server. You can build the file yourself with `npm run build:file`.

## Hosting it

It runs as it is, saving to SQLite in `data/`. For more than one server, use Postgres and Redis. The settings are in `.env.example`.

The GitHub Pages copy is built by `.github/workflows/pages.yml`. To connect it to a server, set `VITE_SERVER` to the server's https address when building, and add the site to `ALLOWED_ORIGINS` on the server.

The Plaza is moderated at `/plaza/moderate`. The key is made on first start and kept in `data/admin-key`. Treat it like a password, and only use it over https.

## How it works

- Drawing sends strokes, not pixels. Every device does the same exact arithmetic, so everyone ends up with the same picture.
- The server puts strokes in order. Yours shows up right away, then settles into place.
- Lose your connection and your strokes wait on your device until you're back.
- Everything drawn in rooms and on the Plaza goes into a log. Time-lapses play it forward, and moderators can roll it back.

It's plain TypeScript with no UI framework. `client/` is the desktop and studio, `server/` is rooms, games and storage, and `shared/` is the drawing code they both use.

Easy things to change: daily prompts in `server/prompts.ts`, game words in `server/words.ts`, and brushes in `shared/art/brushes.ts`.

## License

[MIT](LICENSE). The font is [W95FA](https://fontsarena.com/w95fa-by-alina-sava/) by Alina Sava, under the SIL Open Font License (`tools/font-LICENSE.txt`).

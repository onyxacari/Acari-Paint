# Acari Paint

**Try it: https://onyxacari.github.io/Acari-Paint/**

A paint studio and shared pixel wall that lives inside a fake Windows 98 desktop. Draw on your own, open a room with friends, or leave a pixel on the wall. No accounts.

![Yellow and blue oil paint mixing into green](docs/mixing.gif)

Everything works at that link, rooms and the shared Plaza included. If nobody has been there for a while, those two can take a minute to wake up.

![The desktop, with Solitaire, a picture puzzle and the Idea Machine open](docs/desktop.png)

## What's in it

**Paint.** Layers, dozens of brushes, paint that mixes like real pigment, animation, and time-lapses. It opens Photoshop files and brush packs, and saves PNG, separate layers, GIF, video, Photoshop and OpenRaster. Your pictures stay in your browser.

![The studio, with the brush list and layers](docs/studio.png)

**The Plaza.** One big wall for everyone, one pixel at a time.

![Pixel art on the Plaza](docs/plaza.png)

**Private rooms.** Send a link and draw on the same canvas live, or play Draw & Guess, Telephone, Exquisite Corpse and 60-second doodle battles.

![A round of Draw & Guess, with a snowman on the canvas and guesses in the chat](docs/guess.png)

**For when you're stuck.** A new prompt every day with a wall of everyone's entries, an Idea Machine, and a timer for sketching from your own photos.

**For when you're avoiding drawing.** Solitaire, Minesweeper, Snake, a puzzle made from your own pictures, and a color matching game.

## Run it

With Docker:

```
docker compose up -d
```

Or with Node 22.18 or newer:

```
npm install
npm run build
npm start
```

Then open http://localhost:3000. Anyone on your Wi-Fi can join using your computer's address.

To work on it, run `npm run dev:server` and `npm run dev:client` in two terminals and open http://localhost:5173. `npm test` runs the tests.

### Just want the paint program?

Download `Acari-Paint.html` from [Releases](https://github.com/onyxacari/Acari-Paint/releases) and double-click it. It works offline. Pushing a tag such as `v1.1.0` builds a new one and adds it there. Rooms and the shared Plaza still need a server. You can build the file yourself with `npm run build:file`.

## Hosting it

It runs as it is, saving to SQLite in `data/`, or in a volume with Docker. For more than one server, use Postgres and Redis. The settings are in `.env.example`.

To run Postgres and Redis in Docker too, put `SESSION_SECRET`, `ADMIN_KEY` and `DB_PASSWORD` in `.env`, then:

```
docker compose -f docker-compose.yml -f docker-compose.scale.yml up -d
```

### Putting it online

`fly.toml` is set up for [Fly.io](https://fly.io). Change the app name and `ALLOWED_ORIGINS` in it to your own, then, with their `fly` tool installed and signed in:

```
fly apps create your-app-name
fly volumes create data --size 1 --region iad
fly deploy --ha=false
```

On a host that wipes its files on every restart, such as Render's free plan, keep everything in Postgres instead. Use `npm install --include=dev && npm run build` to build and `npm start` to run, and set:

- `DATABASE_URL`: the address of a Postgres database
- `SESSION_SECRET` and `ADMIN_KEY`: two long random strings
- `TRUST_PROXY=1`, and on Render `CLIENT_IP_HEADER=cf-connecting-ip`
- `ALLOWED_ORIGINS`: your GitHub Pages site, if you have one

Any host that runs a Docker image and keeps a disk at `/data` will do. If it puts a proxy in front, set `TRUST_PROXY=1`, and `CLIENT_IP_HEADER` if it has its own header for the visitor's address.

The GitHub Pages copy is built by `.github/workflows/pages.yml`. To connect it to a server, add a repository variable called `VITE_SERVER` with the server's https address, under Settings, Secrets and variables, Actions. Then add the site to `ALLOWED_ORIGINS` on the server and run the workflow again.

The Plaza is moderated at `/plaza/moderate`. You can take back what someone painted and stop them painting. The key is made on first start and kept in `data/admin-key` (`/data/admin-key` in Docker). Treat it like a password, and only use it over https.

## How it works

- Drawing sends strokes, not pixels. Every device does the same exact arithmetic, so everyone ends up with the same picture.
- The server puts strokes in order. Yours shows up right away, then settles into place.
- Lose your connection and your strokes wait on your device until you're back.
- Everything drawn in rooms and on the Plaza goes into a log. Time-lapses play it forward, and moderators can roll it back.

It's plain TypeScript with no UI framework. `client/` is the desktop and studio, `server/` is rooms, games and storage, and `shared/` is the drawing code they both use.

Prompts, game words, brushes and small games are easy to add. [CONTRIBUTING.md](CONTRIBUTING.md) shows where.

## License

[MIT](LICENSE). The font is [W95FA](https://fontsarena.com/w95fa-by-alina-sava/) by Alina Sava, under the SIL Open Font License (`tools/font-LICENSE.txt`).

# Meridian

A mobile-first party game that mixes TimeGuessr with photo roulette. Everyone adds pictures from a camera roll. Everyone else guesses **where** the photo was taken, **when**, and — if the host turns it on — **who** took it.

## Play

```bash
npm install
npm run build
npm start
```

Open http://localhost:8787. Create a room and share the code, or tap **Quick demo** to play the sample photographs alone.

`npm run dev` serves the API on port 8787. The Vite dev server on port 5173 proxies `/api` and `/ws` to it, and it does not rebuild the client for you — run `npm run build` first, or use Vite’s own dev server against that API.

## Tests

```bash
npm test
npm run test:e2e
```

The end-to-end script expects the app at `http://127.0.0.1:8787` (override with `BASE_URL`) and Playwright’s Chromium (`npx playwright install chromium`).

## How a round works

The lobby shows a QR code for the room link, next to Copy code and Share link. The host picks 5, 8, 10, or all photos, a timer (30, 45, 60, 90, 120, or 180 seconds, or any length from 5 to 600 seconds) or no timer, and the optional owner bonus. The timer can be set while creating the room and changed in the lobby before the game starts. With the timer off, the round ends when every active player locks in. Photos are shuffled. The person who took the photo sits that round out, unless they are the only human at the table — then it is solo practice and they guess their own pictures.

A guess is a pin, a year, a month and day, and a time of day. The year slider starts at the oldest year among the photos in the room, and it runs at least through the current year. Place is worth up to 5,000, falling off smoothly with distance. Time is worth up to 5,000: 2,500 for the year, 1,500 for the date, 1,000 for the time of day. Naming the photographer is worth 1,000 more when that bonus is on. If the clock hits zero before Lock in, a pin that was already dropped still scores place points, and a time that was already set still scores time points. Anything left untouched scores zero.

Dates and coordinates are read from the photo on the phone before upload. Screenshots and saves with no camera data get a review card: set the date, and search for a city or drop a pin. Photo Roulette cannot open a whole camera roll from a phone browser: you select a batch, then Meridian draws from that batch. Surprise draw files a photo that already has a date and a place without showing it. With surprise off, each draw is one card with Accept or Skip. Pictures are resized in the browser and re-encoded on the server, so the file other players receive has no EXIF to peek at. The true date and pin stay on the server until the reveal. If the phone drops the connection, Meridian reconnects and restores the round. During the reveal and the results, anyone at the table can send a reaction. The results screen keeps a strip of the photos from the game, with the place, the date, who took each one, and the closest pin.

Maps use OpenStreetMap tiles. City search shows a few built-in hints immediately, then live results from Photon and Nominatim for any city, town, suburb, campus, or landmark. No API key is required. Expand opens the same map full screen while you drop a pin, tag a photo, or inspect the reveal; Done closes it and keeps the pin.

The five demo photographs are Creative Commons or public-domain pictures. Credits are on the results screen of a demo game.

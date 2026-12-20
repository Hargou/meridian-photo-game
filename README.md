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

The host picks 5, 8, 10, or all photos, a 45 / 60 / 90 second timer or no timer, and the optional owner bonus. Photos are shuffled. The person who took the photo sits that round out, unless they are the only human at the table — then it is solo practice and they guess their own pictures.

A guess is a pin, a year, a month and day, and a time of day. Place is worth up to 5,000, falling off smoothly with distance. Time is worth up to 5,000: 2,500 for the year, 1,500 for the date, 1,000 for the time of day. Naming the photographer is worth 1,000 more when that bonus is on.

Dates and coordinates are read from the photo on the phone before upload. Screenshots and saves with no camera data get a review card: set the date, and search for a city or drop a pin. Pictures are resized in the browser and re-encoded on the server, so the file other players receive has no EXIF to peek at. The true date and pin stay on the server until the reveal.

Maps use OpenStreetMap tiles. City search works from a built-in list immediately, and from Nominatim (with Photon as a fallback) when the network allows it. No API key is required.

The five demo photographs are Creative Commons or public-domain pictures. Credits are on the results screen of a demo game.

# Split the Night

# Try it on my own [website](https://gamenightsplit.sorxvr.workers.dev/)!

Plan a game night: friends join a room, add games, tick what they own and get ranked suggestions for what to play.

**Status:** the backend API as well as a semi-finished frontend work.

## Requirements

- [Node.js](https://nodejs.org/) (current LTS)
- npm

## Run it locally

Run these from the project root:

```bash
npm install
npx wrangler d1 execute split_the_night --local --file=schema2.sql
npx vite build --config vite.web.config.js
npx wrangler dev
```

The API runs at `http://localhost:8787`

## Tests

```bash
npm test
```

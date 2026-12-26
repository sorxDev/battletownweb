# Split the Night

Plan a game night: friends join a room, add games and time slots, tick what they own and when they're free, and get ranked suggestions for what to play and when.

**Status:** the backend API works locally. There is no real web frontend yet.

## Requirements

- [Node.js](https://nodejs.org/) (current LTS)
- npm

## Run it locally

Run these from the project root:

```bash
npm install
npx wrangler d1 execute split_the_night --local --file=schema.sql
npx wrangler dev
```

The API runs at `http://localhost:8787`

## Tests

```bash
npm test
```

## Type checking

After changing bindings in `wrangler.jsonc`, regenerate the Worker types:

```bash
npx wrangler types
```

## API

| Method | Path | Body | Token |
|---|---|---|---|
| POST | `/api/rooms` | `name` | no |
| GET | `/api/rooms/:roomId` | | no |
| POST | `/api/rooms/:roomId/players` | `name` | no |
| POST | `/api/rooms/:roomId/games` | `title`, `minPlayers`, `maxPlayers` | yes |
| POST | `/api/rooms/:roomId/slots` | `start` (ISO time) | yes |
| PUT | `/api/rooms/:roomId/choices` | `gameIds`, `slotIds` | yes |
| GET | `/api/rooms/:roomId/results` | | no |

Joining a room returns a `token`. Send it as the `X-Token` header where required.

## Try it (PowerShell)

With the server running, open a second terminal:

```powershell
$api = "http://localhost:8787/api/rooms"
$json = "application/json"

$room = Invoke-RestMethod -Method Post -Uri $api -ContentType $json -Body '{"name":"Friday crew"}'
$me = Invoke-RestMethod -Method Post -Uri "$api/$($room.id)/players" -ContentType $json -Body '{"name":"Alex"}'
$auth = @{ "X-Token" = $me.token }

$game = Invoke-RestMethod -Method Post -Uri "$api/$($room.id)/games" -Headers $auth -ContentType $json -Body '{"title":"Orion Drift","minPlayers":1,"maxPlayers":10}'
$slot = Invoke-RestMethod -Method Post -Uri "$api/$($room.id)/slots" -Headers $auth -ContentType $json -Body '{"start":"2027-01-08T19:00:00Z"}'

$body = @{ gameIds = @($game.id); slotIds = @($slot.id) } | ConvertTo-Json
Invoke-RestMethod -Method Put -Uri "$api/$($room.id)/choices" -Headers $auth -ContentType $json -Body $body

Invoke-RestMethod "$api/$($room.id)/results"
```

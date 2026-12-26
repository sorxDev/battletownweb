import { findMatches } from "./match.js";

type E = Env & { STEAM_API_KEY?: string };
type Game = { id: string; title: string; minPlayers: number; maxPlayers: number };
type Slot = { id: string; start: string };
const fail = (error: string, status: number) => Response.json({ error }, { status });

async function load(env: E, roomId: string) {
  const all = async <T>(sql: string) =>
    (await env.split_the_night.prepare(sql).bind(roomId).all<T>()).results;
  const players = await all<{ id: string; name: string }>("SELECT id, name FROM players WHERE room_id = ?");
  const games = await all<Game>("SELECT id, title, min_players AS minPlayers, max_players AS maxPlayers FROM games WHERE room_id = ?");
  const slots = await all<Slot>("SELECT id, start FROM slots WHERE room_id = ?");
  const owned = await all<{ p: string; g: string }>("SELECT player_id AS p, game_id AS g FROM ownership WHERE player_id IN (SELECT id FROM players WHERE room_id = ?)");
  const free = await all<{ p: string; s: string }>("SELECT player_id AS p, slot_id AS s FROM availability WHERE player_id IN (SELECT id FROM players WHERE room_id = ?)");
  const vetoes = await all<{ p: string; g: string; active: number; times: number }>("SELECT player_id AS p, game_id AS g, active, times FROM vetoes WHERE player_id IN (SELECT id FROM players WHERE room_id = ?)");
  const vetoed = new Set(vetoes.filter((v) => v.active).map((v) => v.g));
  const results = findMatches(
    players.map((x) => ({
      ...x,
      ownedGameIds: owned.filter((o) => o.p === x.id).map((o) => o.g),
      freeSlotIds: free.filter((f) => f.p === x.id).map((f) => f.s),
    })),
    games.filter((g) => !vetoed.has(g.id)),
    slots,
  );
  const tally = players
    .map((x) => ({ name: x.name, times: vetoes.filter((v) => v.p === x.id).reduce((n, v) => n + v.times, 0) }))
    .filter((t) => t.times)
    .sort((a, b) => b.times - a.times);
  return { games, slots, results, tally, vetoed: [...vetoed] };
}

export async function extras(request: Request, env: E): Promise<Response | null> {
  const route = new URL(request.url).pathname.match(/^\/api\/rooms\/([^/]+)\/(results|extras|veto|spin|steam|webhook)$/);
  if (!route) return null;
  const roomId = route[1]!;
  const action = route[2];
  const db = env.split_the_night;

  if (request.method === "GET") {
    const data = await load(env, roomId);
    if (action === "results") return Response.json(data.results);
    const spin = await db.prepare("SELECT data FROM spins WHERE room_id = ?").bind(roomId).first<{ data: string }>();
    return Response.json({ games: data.games, tally: data.tally, vetoed: data.vetoed, spin: spin ? JSON.parse(spin.data) : null });
  }

  const player = await db.prepare("SELECT id FROM players WHERE room_id = ? AND token = ?")
    .bind(roomId, request.headers.get("X-Token") ?? "").first<{ id: string }>();
  if (!player) return fail("Join the room first", 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  if (action === "veto") {
    const game = await db.prepare("SELECT id FROM games WHERE id = ? AND room_id = ?").bind(String(body?.gameId), roomId).first<{ id: string }>();
    if (!game) return fail("Unknown game", 400);
    await db.prepare(
      "INSERT INTO vetoes VALUES (?, ?, 1, 1) ON CONFLICT (player_id, game_id) DO UPDATE SET times = times + 1 - active, active = 1 - active",
    ).bind(player.id, game.id).run();
  } else if (action === "spin") {
    const { results, games, slots } = await load(env, roomId);
    const top = results[0];
    const tied = results.filter((r) => r.playingIds.length === top?.playingIds.length && r.sittingOutIDs.length === top?.sittingOutIDs.length);
    if (tied.length < 2) return fail("There is no tie to break", 400);
    const options = tied.map((r) => ({
      title: games.find((g) => g.id === r.gameId)!.title,
      start: slots.find((s) => s.id === r.slotId)!.start,
    }));
    const winner = crypto.getRandomValues(new Uint32Array(1))[0]! % options.length;
    await db.prepare("INSERT OR REPLACE INTO spins VALUES (?, ?)")
      .bind(roomId, JSON.stringify({ options, winner, at: Date.now() })).run();
  } else if (action === "steam") {
    const steamId = String(body?.steamId);
    if (!/^\d{17}$/.test(steamId)) return fail("Enter your 17-digit SteamID64", 400);
    if (!env.STEAM_API_KEY) return fail("Steam key is not set up", 500);
    const res = await fetch(`https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${env.STEAM_API_KEY}&steamid=${steamId}&include_appinfo=1&include_played_free_games=1`);
    if (!res.ok) return fail("Steam request failed", 502);
    const data = (await res.json()) as { response?: { games?: { name: string }[] } };
    if (!data.response?.games) return fail("No games visible. Make your Steam game details public", 400);
    const names = new Set(data.response.games.map((g) => g.name.toLowerCase()));
    const { games } = await load(env, roomId);
    return Response.json({ gameIds: games.filter((g) => names.has(g.title.toLowerCase())).map((g) => g.id) });
  } else if (action === "webhook") {
    const url = String(body?.url);
    if (!url.startsWith("https://discord.com/api/webhooks/")) return fail("That is not a Discord webhook URL", 400);
    await db.prepare("INSERT OR REPLACE INTO webhooks VALUES (?, ?)").bind(roomId, url).run();
  } else return null;
  return Response.json({ ok: true });
}

export async function remind(env: E) {
  const db = env.split_the_night;
  const { results } = await db.prepare(
    "SELECT s.id, s.start, w.url FROM slots s JOIN webhooks w ON w.room_id = s.room_id WHERE s.start > ? AND s.start <= ? AND s.id NOT IN (SELECT slot_id FROM reminded)",
  ).bind(new Date().toISOString(), new Date(Date.now() + 3600000).toISOString()).all<{ id: string; start: string; url: string }>();
  for (const slot of results) {
    const res = await fetch(slot.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: `Game night starts <t:${Math.floor(Date.parse(slot.start) / 1000)}:R>!`, allowed_mentions: { parse: [] } }),
    });
    if (res.ok) await db.prepare("INSERT INTO reminded VALUES (?)").bind(slot.id).run();
  }
}

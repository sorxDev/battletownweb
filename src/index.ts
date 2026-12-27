type E = Env & { STEAM_API_KEY: string };
type Game = { appid: number; name: string };
type User = { steam_id: string; name: string };
const STEAM = "https://steamcommunity.com/openid/login";
const NS = "http://specs.openid.net/auth/2.0";
const fail = (error: string, status: number) => Response.json({ error }, { status });

async function steam<T>(env: E, path: string, params: string): Promise<T> {
  const res = await fetch(`https://api.steampowered.com/${path}/?key=${env.STEAM_API_KEY}&${params}`);
  if (!res.ok) throw new Error("Steam request failed: " + res.status);
  return (await res.json()) as T;
}

async function library(env: E, id: string): Promise<Game[]> {
  const data = await steam<{ response?: { games?: Game[] } }>(env, "IPlayerService/GetOwnedGames/v1",
    `steamid=${id}&include_appinfo=1&include_played_free_games=1`);
  return (data.response?.games ?? []).map((g) => ({ appid: g.appid, name: g.name }));
}

async function signIn(env: E, url: URL): Promise<Response> {
  const params = new URLSearchParams(url.search);
  const id = params.get("openid.claimed_id")?.match(/^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/)?.[1];
  const signed = (params.get("openid.signed") ?? "").split(",");
  if (!id || params.get("openid.return_to") !== url.origin + "/auth" || !signed.includes("claimed_id") || !signed.includes("return_to")) {
    return new Response("Sign-in failed", { status: 400 });
  }
  
  params.set("openid.mode", "check_authentication");
  const check = await fetch(STEAM, { method: "POST", body: params });
  if (!(await check.text()).includes("is_valid:true")) return new Response("Sign-in failed", { status: 400 });

  const summary = await steam<{ response: { players: { personaname: string }[] } }>(env, "ISteamUser/GetPlayerSummaries/v2", `steamids=${id}`);
  const token = crypto.randomUUID();
  await env.split_the_night.prepare("INSERT INTO st_sessions VALUES (?, ?, ?, ?)")
    .bind(token, id, summary.response.players[0]?.personaname ?? "Player", Date.now()).run();
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return new Response(null, {
    status: 302,
    headers: { Location: "/", "Set-Cookie": `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}` },
  });
}

export default {
  async fetch(request: Request, env: E): Promise<Response> {
    const url = new URL(request.url);
    const db = env.split_the_night;

    if (url.pathname === "/login") {
      const query = new URLSearchParams({
        "openid.ns": NS,
        "openid.mode": "checkid_setup",
        "openid.return_to": url.origin + "/auth",
        "openid.realm": url.origin,
        "openid.identity": NS + "/identifier_select",
        "openid.claimed_id": NS + "/identifier_select",
      });
      return Response.redirect(`${STEAM}?${query}`, 302);
    }
    if (url.pathname === "/auth") return signIn(env, url);

    const token = request.headers.get("Cookie")?.match(/(?:^|; )session=([^;]+)/)?.[1] ?? "";
    const user = await db.prepare("SELECT steam_id, name FROM st_sessions WHERE token = ? AND created > ?")
      .bind(token, Date.now() - 2592000000).first<User>();
    if (!user) return fail("Sign in first", 401);

    if (url.pathname === "/api/me") {
      return Response.json({ name: user.name, games: await library(env, user.steam_id) });
    }
    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const id = crypto.randomUUID();
      await db.prepare("INSERT INTO st_rooms (id) VALUES (?)").bind(id).run();
      return Response.json({ id });
    }

    const route = url.pathname.match(/^\/api\/rooms\/([^/]+?)(\/picks|\/spin|\/ready)?$/);
    if (!route) return fail("Not found", 404);
    const roomId = route[1]!;
    const room = await db.prepare("SELECT spin FROM st_rooms WHERE id = ?").bind(roomId).first<{ spin: string | null }>();
    if (!room) return fail("Room not found", 404);

    if (route[2] === "/picks" && request.method === "PUT") {
      const body = (await request.json().catch(() => null)) as { appIds?: unknown } | null;
      const wanted = new Set(Array.isArray(body?.appIds) ? body.appIds : []);
      // you can pick from your own library, or anything a friend in the room picked
      const known = new Map((await library(env, user.steam_id)).map((g) => [g.appid, g]));
      const others = await db.prepare("SELECT games FROM st_picks WHERE room_id = ?").bind(roomId).all<{ games: string }>();
      for (const row of others.results) for (const g of JSON.parse(row.games) as Game[]) known.set(g.appid, g);
      const games = [...known.values()].filter((g) => wanted.has(g.appid));
      await db.batch([
        db.prepare("INSERT OR REPLACE INTO st_picks VALUES (?, ?, ?, ?)").bind(roomId, user.steam_id, user.name, JSON.stringify(games)),
        db.prepare("DELETE FROM st_ready WHERE room_id = ? AND steam_id = ?").bind(roomId, user.steam_id),
        db.prepare("UPDATE st_rooms SET spin = NULL WHERE id = ?").bind(roomId),
      ]);
      return Response.json({ ok: true });
    }
    if (route[2] === "/ready" && request.method === "POST") {
      const picked = await db.prepare("SELECT 1 FROM st_picks WHERE room_id = ? AND steam_id = ?").bind(roomId, user.steam_id).first();
      if (!picked) return fail("Save your picks first", 400);
      await db.prepare("INSERT OR IGNORE INTO st_ready VALUES (?, ?)").bind(roomId, user.steam_id).run();
      return Response.json({ ok: true });
    }

    const { results } = await db.prepare(
      "SELECT p.name, p.games, r.steam_id IS NOT NULL AS ready, p.steam_id = ? AS mine FROM st_picks p LEFT JOIN st_ready r ON r.room_id = p.room_id AND r.steam_id = p.steam_id WHERE p.room_id = ?",
    ).bind(user.steam_id, roomId).all<{ name: string; games: string; ready: number; mine: number }>();
    const votes = new Map<number, { appid: number; name: string; count: number }>();
    for (const row of results) {
      for (const game of JSON.parse(row.games) as Game[]) {
        votes.set(game.appid, { appid: game.appid, name: game.name, count: (votes.get(game.appid)?.count ?? 0) + 1 });
      }
    }
    const tally = [...votes.values()].sort((a, b) => b.count - a.count);
    const allReady = results.length > 0 && results.every((r) => r.ready);

    if (route[2] === "/spin" && request.method === "POST") {
      if (!allReady) return fail("Not everyone is ready", 400);
      const options = tally.filter((g) => g.count === tally[0]?.count);
      if (options.length < 2) return fail("There is no tie", 400);
      const winner = crypto.getRandomValues(new Uint32Array(1))[0]! % options.length;
      await db.prepare("UPDATE st_rooms SET spin = ? WHERE id = ?")
        .bind(JSON.stringify({ options, winner, at: Date.now() }), roomId).run();
      return Response.json({ ok: true });
    }

    return Response.json({
      members: results.map((r) => ({ name: r.name, ready: !!r.ready })),
      iAmReady: results.some((r) => r.mine && r.ready),
      allReady,
      tally, spin: room.spin ? JSON.parse(room.spin) : null,
    });
  },
};

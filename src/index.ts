import { findMatches } from "./match.js";
import { extras, remind } from "./extra.js";

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        const { pathname } = new URL(request.url);

        // create room
        if (request.method === 'POST' && pathname === '/api/rooms') {
            const body = (await request.json().catch(() => null)) as { name?: unknown} | null;
            const name = typeof body?.name === 'string' ? body.name : "";
            if (!name) return Response.json({ error: "Missing name" }, { status: 400 });

            const id = crypto.randomUUID();
            await env.split_the_night.prepare("INSERT INTO rooms (id, name) VALUES (?, ?)").bind(id, name).run();
            return Response.json({ id, name }, { status: 201 });
        }

        // list rooms
        const match = pathname.match(/^\/api\/rooms\/([^/]+)$/);
        if (request.method === 'GET' && match) {
            const db = env.split_the_night;
            const roomId = match[1];
            const room = await db.prepare("SELECT id, name FROM rooms WHERE id = ?").bind(roomId).first();
            if (room) {
                const [players, games, slots] = await db.batch([
                    db.prepare("SELECT id, name FROM players WHERE room_id = ?").bind(roomId),
                    db.prepare("SELECT id, title FROM games WHERE room_id = ?").bind(roomId),
                    db.prepare("SELECT id, start FROM slots WHERE room_id = ? ORDER BY start").bind(roomId),
                ]);
                return Response.json({
                    ...room,
                    players: players?.results ?? [],
                    games: games?.results ?? [],
                    slots: slots?.results ?? [],
                });
            }
        }

        // join rooms
        const join = pathname.match(/^\/api\/rooms\/([^/]+)\/players$/);
        if (request.method === 'POST' && join) {
            const roomId = join[1];
            const room = await env.split_the_night.prepare("SELECT id FROM rooms WHERE id = ?").bind(roomId).first();
            if (!room) return Response.json({ error: "Room not found" }, { status: 404 });


            const body = (await request.json().catch(() => null)) as { name?: unknown} | null;
            const name = typeof body?.name === 'string' ? body.name : "";
            if (!name) return Response.json({ error: "Missing name" }, { status: 400 });

            const id = crypto.randomUUID();
            const token = crypto.randomUUID();
            await env.split_the_night.prepare("INSERT INTO players (id, room_Id, name, token) VALUES (?, ?, ?, ?)")
            .bind(id, roomId, name, token)
            .run();
             return Response.json({ id, name, token }, { status: 201 });
    }

    const add = pathname.match(/^\/api\/rooms\/([^/]+)\/(games|slots)$/);
    if (request.method === 'POST' && add) {
        const roomId = add[1];
        const player = await env.split_the_night.prepare("SELECT id FROM players WHERE room_id = ? AND token = ?")
        .bind(roomId, request.headers.get("X-Token") ?? "")
        .first();
        if (!player) return Response.json({ error: "Unauthorized" }, { status: 401 });

        const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const id = crypto.randomUUID();

        if (add[2] === "games") {
            const title = typeof body?.title === 'string' ? body.title.trim() : "";
            const min = Number(body?.minPlayers);
            const max = Number(body?.maxPlayers);
            if (!title || !Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) 
                return Response.json({ error: "Invalid game" }, { status: 400 });
        
        await env.split_the_night.prepare(
             "INSERT INTO games (id, room_id, title, min_players, max_players) VALUES (?, ?, ?, ?, ?)",
        ).bind(id, roomId, title, min, max).run();
      } else {
        const time = Date.parse(String(body?.start));
        if (Number.isNaN(time)) return Response.json({ error: "invalid time" }, { status: 400 });
        await env.split_the_night.prepare("INSERT INTO slots (id, room_id, start) VALUES (?, ?, ?)")
          .bind(id, roomId, new Date(time).toISOString())
          .run();
      }
        return Response.json({ id }, { status: 201 }); 
    }

            // save choices
        const choices = pathname.match(/^\/api\/rooms\/([^/]+)\/choices$/);
        if (request.method === 'PUT' && choices) {
            const roomId = choices[1];
            const player = await env.split_the_night.prepare("SELECT id FROM players WHERE room_id = ? AND token = ?")
                .bind(roomId, request.headers.get("X-Token") ?? "")
                .first<{ id: string }>();
            if (!player) return Response.json({ error: "Unauthorized" }, { status: 401 });

            const body = (await request.json().catch(() => null)) as { gameIds?: unknown; slotIds?: unknown } | null;
            if (!Array.isArray(body?.gameIds) || !Array.isArray(body?.slotIds)) {
                return Response.json({ error: "Invalid choices" }, { status: 400 });
            }

            const db = env.split_the_night;
            await db.batch([
                db.prepare("DELETE FROM ownership WHERE player_id = ?").bind(player.id),
                db.prepare("DELETE FROM availability WHERE player_id = ?").bind(player.id),
                ...[...new Set(body.gameIds)].map((gameId) =>
                    db.prepare("INSERT INTO ownership (player_id, game_id) SELECT ?, id FROM games WHERE id = ? AND room_id = ?")
                        .bind(player.id, String(gameId), roomId)),
                ...[...new Set(body.slotIds)].map((slotId) =>
                    db.prepare("INSERT INTO availability (player_id, slot_id) SELECT ?, id FROM slots WHERE id = ? AND room_id = ?")
                        .bind(player.id, String(slotId), roomId)),
            ]);
            return Response.json({ ok: true });
        }

                // results
        const results = pathname.match(/^\/api\/rooms\/([^/]+)\/results$/);
        if (request.method === 'GET' && results) {
            const roomId = results[1];
            const db = env.split_the_night;
            const load = async <T>(sql: string) => (await db.prepare(sql).bind(roomId).all<T>()).results;

            const players = await load<{ id: string; name: string }>("SELECT id, name FROM players WHERE room_id = ?");
            const games = await load<{ id: string; title: string; minPlayers: number; maxPlayers: number }>(
                "SELECT id, title, min_players AS minPlayers, max_players AS maxPlayers FROM games WHERE room_id = ?");
            const slots = await load<{ id: string; start: string }>("SELECT id, start FROM slots WHERE room_id = ?");
            const owned = await load<{ player_id: string; game_id: string }>(
                "SELECT o.player_id, o.game_id FROM ownership o JOIN players p ON p.id = o.player_id WHERE p.room_id = ?");
            const free = await load<{ player_id: string; slot_id: string }>(
                "SELECT a.player_id, a.slot_id FROM availability a JOIN players p ON p.id = a.player_id WHERE p.room_id = ?");

            const fullPlayers = players.map((p) => ({
                ...p,
                ownedGameIds: owned.filter((o) => o.player_id === p.id).map((o) => o.game_id),
                freeSlotIds: free.filter((f) => f.player_id === p.id).map((f) => f.slot_id),
            }));

            return Response.json(findMatches(fullPlayers, games, slots));
        }


        return Response.json({ error: "Not found" }, { status: 404 });
    },
};
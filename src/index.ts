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
            const room = await env.split_the_night.prepare("SELECT * FROM rooms WHERE id = ?")
                .bind(match[1])
                .first();
            if (room) return Response.json(room);
        }

        // join rooms
        const join = pathname.match(/^\/api\/rooms\/([^/]+)\/players$/);
        if (request.method === 'POST' && join) {
            const roomId = join[1];
            const room = await env.split_the_night.prepare("SELECT * FROM rooms WHERE id = ?").bind(roomId).first();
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


        return Response.json({ error: "Not found" }, { status: 404 });
    },
};
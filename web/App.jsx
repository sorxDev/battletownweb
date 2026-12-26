import { useCallback, useEffect, useState } from "react";
import { TEXT } from "./text.js";

const roomId = new URLSearchParams(location.search).get("room");
if (roomId) localStorage.setItem("lastRoom", roomId);

async function api(path, method = "GET", body) {
  const res = await fetch("/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `Something went wrong (${res.status})`), { status: res.status });
  return data;
}

export default function App() {
  const [me, setMe] = useState(); // undefined = loading, null = signed out
  const [message, setMessage] = useState("");

  const run = async (task) => {
    try { setMessage(""); await task(); }
    catch (error) { setMessage(error.message); }
  };

  useEffect(() => {
    api("/me")
      .then((user) => {
        const last = localStorage.getItem("lastRoom");
        // after signing in, go back to the room you were invited to
        if (!roomId && last && !sessionStorage.getItem("returned")) {
          sessionStorage.setItem("returned", "1");
          location.replace("/?room=" + last);
        } else setMe(user);
      })
      .catch((error) => (error.status === 401 ? setMe(null) : setMessage(error.message)));
  }, []);

  const makeRoom = () => run(async () => { location.href = "/?room=" + (await api("/rooms", "POST")).id; });

  return (
    <>
      <header>
        <a className="brand" href="/" onClick={() => localStorage.removeItem("lastRoom")}>{TEXT.siteName}</a>
        {me && <span>{me.name}</span>}
      </header>
      {message && <p className="toast" role="alert">{message}</p>}
      {me !== undefined && !(me && roomId) && (
        <section className="hero">
          <h1>{TEXT.headline}</h1>
          <p>{TEXT.intro}</p>
          {me
            ? <button className="primary" onClick={makeRoom}>{TEXT.makeRoom}</button>
            : <a className="button primary" href="/login">{TEXT.signIn}</a>}
        </section>
      )}
      {me && roomId && <Room games={me.games} run={run} setMessage={setMessage} />}
    </>
  );
}

const cover = (id) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;

function Room({ games, run, setMessage }) {
  const key = "picks:" + roomId;
  const [picks, setPicks] = useState(() => new Set(JSON.parse(localStorage.getItem(key) ?? "[]")));
  const [search, setSearch] = useState("");
  const [room, setRoom] = useState({ members: [], tally: [], spin: null });

  const refresh = useCallback(async () => setRoom(await api("/rooms/" + roomId)), []);

  useEffect(() => {
    refresh().catch((error) => setMessage(error.message));
    const timer = setInterval(() => refresh().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [refresh, setMessage]);

  const toggle = (id) => {
    const next = new Set(picks);
    if (!next.delete(id)) next.add(id);
    setPicks(next);
  };

  const save = () => run(async () => {
    await api(`/rooms/${roomId}/picks`, "PUT", { appIds: [...picks] });
    localStorage.setItem(key, JSON.stringify([...picks]));
    await refresh();
    setMessage("Picks saved.");
  });

  const { members, tally, spin } = room;
  const tie = tally.length > 1 && tally[0].count === tally[1].count;
  const shown = games
    .filter((game) => game.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const appIds = new Map(games.map((game) => [game.name, game.appid]));
  const spinIt = () => run(async () => { await api(`/rooms/${roomId}/spin`, "POST"); await refresh(); });
  const invite = () => run(async () => { await navigator.clipboard.writeText(location.href); setMessage("Link copied."); });

  return (
    <main>
      <section>
        <div className="bar">
          <h2>{TEXT.yourGames}</h2>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your library" />
        </div>
        {!games.length && <p>No games found. Set your Steam game details to public.</p>}
        <div className="grid">
          {shown.map((game) => (
            <button key={game.appid} className="card" aria-pressed={picks.has(game.appid)} onClick={() => toggle(game.appid)}>
              <img src={cover(game.appid)} alt="" loading="lazy" onError={(event) => (event.target.style.visibility = "hidden")} />
              <span>{game.name}</span>
            </button>
          ))}
        </div>
        <div className="savebar">
          <span>{picks.size} picked</span>
          <button className="primary" onClick={save}>{TEXT.save}</button>
        </div>
      </section>

      <aside>
        <button onClick={invite}>{TEXT.invite}</button>
        <h2>{TEXT.votes}</h2>
        <p>{members.length ? "Picked so far: " + members.join(", ") : "Nobody has picked yet."}</p>
        {tally.map((game) => (
          <div key={game.name} className="vote">
            {appIds.has(game.name) && <img src={cover(appIds.get(game.name))} alt="" />}
            <span>{game.name}</span>
            <strong>{game.count}</strong>
            <meter max={members.length} value={game.count} />
          </div>
        ))}
        {tie && !spin && <button className="primary" onClick={spinIt}>{TEXT.spin}</button>}
        {!tie && !spin && tally.length > 0 && <p className="leader">Leading: {tally[0].name}</p>}
        {spin && <Wheel key={spin.at} {...spin} />}
      </aside>
    </main>
  );
}

function Wheel({ options, winner }) {
  const [turn, setTurn] = useState(0);
  const [done, setDone] = useState(false);
  const slice = 360 / options.length;
  const colors = options.map((_, i) => `hsl(${i * slice} 70% 70%) ${i * slice}deg ${(i + 1) * slice}deg`);

  useEffect(() => {
    // five full turns, then stop with the winner under the arrow
    const start = setTimeout(() => setTurn(1800 - (winner + 0.5) * slice), 50);
    const end = setTimeout(() => setDone(true), 3100);
    return () => { clearTimeout(start); clearTimeout(end); };
  }, [winner, slice]);

  return (
    <div className="wheel">
      ▼
      <div className="disc" style={{ background: `conic-gradient(${colors.join(", ")})`, transform: `rotate(${turn}deg)` }} />
      <p>{done ? "Playing: " + options[winner] : "Spinning..."}</p>
    </div>
  );
}

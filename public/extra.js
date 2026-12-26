let info = { games: [], tally: [], vetoed: [], spin: null };
let seenSpin = null;
$("room").insertAdjacentHTML("beforeend", `
  <h2>Filter</h2><input id="count" type="number" min="1" placeholder="How many tonight?">
  <h2>Tie breaker</h2><button id="spin">Spin the wheel</button>
  <div style="width:240px">▼<canvas id="wheel" width="240" height="240"></canvas></div><p id="winner"></p>
  <h2>Vetoes</h2><div id="vetoes"></div><p id="tally"></p>
  <h2>Steam</h2><form id="steam"><input name="steamId" placeholder="SteamID64" required><button>Tick my games</button></form>
  <h2>Discord reminder</h2><form id="webhook"><input name="url" type="password" placeholder="Webhook URL" required><button>Save</button></form>`);
$("wheel").previousSibling.textContent = "▼";
$("wheel").parentElement.style.textAlign = "center";

function fits(result) {
  const n = Number($("count").value);
  const game = info.games.find((g) => g.id === result.gameId);
  return !n || (!!game && n >= game.minPlayers && n <= game.maxPlayers);
}

function wheel({ options, winner, at }) {
  const canvas = $("wheel"), ctx = canvas.getContext("2d"), step = (2 * Math.PI) / options.length;
  ctx.clearRect(0, 0, 240, 240);
  options.forEach((o, i) => {
    ctx.beginPath(); ctx.moveTo(120, 120); ctx.arc(120, 120, 118, i * step, (i + 1) * step);
    ctx.fillStyle = `hsl(${(i * 360) / options.length} 70% 75%)`; ctx.fill();
    ctx.save(); ctx.translate(120, 120); ctx.rotate((i + 0.5) * step);
    ctx.fillStyle = "black"; ctx.fillText(o.title.slice(0, 16), 40, 3); ctx.restore();
  });
  const turn = 1800 + 270 - ((winner + 0.5) * 360) / options.length;
  canvas.animate([{ transform: "rotate(0deg)" }, { transform: `rotate(${turn}deg)` }], { duration: 3000, easing: "ease-out", fill: "forwards" })
    .onfinish = () => { $("winner").textContent = `Winner: ${options[winner].title}, ${when(options[winner].start)}`; };
  seenSpin = at;
}

async function update() {
  const next = await api(`/${roomId}/extras`);
  const changed = JSON.stringify(next) !== JSON.stringify(info);
  info = next;
  if (info.spin && info.spin.at !== seenSpin) { $("winner").textContent = ""; wheel(info.spin); }
  if (!changed) return;
  $("vetoes").replaceChildren(...info.games.map((g) => {
    const out = info.vetoed.includes(g.id);
    const button = element("button", (out ? "Vetoed: " : "Veto ") + g.title);
    button.onclick = () => run(async () => { await api(`/${roomId}/veto`, "POST", { gameId: g.id }); await update(); });
    return button;
  }));
  $("tally").textContent = info.tally.map((t) => `${t.name}: ${t.times}`).join(", ");
  shown = ""; await refresh();
}

$("count").oninput = () => { shown = ""; run(refresh); };
$("spin").onclick = () => run(async () => { await api(`/${roomId}/spin`, "POST"); await update(); });
onSubmit("steam", async (data) => {
  const { gameIds } = await api(`/${roomId}/steam`, "POST", data);
  me.gameIds = [...new Set([...me.gameIds, ...gameIds])];
  remember();
  await api(`/${roomId}/choices`, "PUT", { gameIds: me.gameIds, slotIds: me.slotIds });
  await refresh();
  $("message").textContent = `Ticked ${gameIds.length} game(s) from Steam.`;
});
onSubmit("webhook", async (data) => { await api(`/${roomId}/webhook`, "POST", data); $("message").textContent = "Reminder saved."; });

if (roomId) {
  run(update);
  setInterval(() => { if (!document.hidden) update().catch(() => {}); }, 5000);
}

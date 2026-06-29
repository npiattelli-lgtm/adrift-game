// ===========================================================================
// ADRIFT — Prototype
// ---------------------------------------------------------------------------
// An amnesiac on a raft. Flashbacks are the navigation: a fragment tells you
// WHERE to go, the world confirms it, and the truth waits at the end of the
// right heading.
//
// FIVE SYSTEMS power everything (see sections below):
//   1. ENCOUNTERS  — weighted random pool of branching decision events
//   2. ITEMS       — inventory; some choices only appear if you own a thing
//   3. WEATHER     — multi-turn states that modify each turn's drain
//   4. FORCES      — currents that move the raft against your will
//   5. HINTS       — environmental clues (birds/whales/seaweed) that bear north
//
// Adding new content = adding a DATA entry to the arrays below. No new code.
// ===========================================================================

const STEP = 90; // world units the raft travels per turn

const game = {
  day: 1,
  raft: { x: 0, y: 0 },        // world-space position. North = -y.
  heading: null,
  resources: { health: 100, food: 100, water: 100, raft: 100, sanity: 100 },
  items: {},                    // { net: true, tarp: true, ... }
  memories: [],
  weather: "clear",             // clear | sun | waves
  weatherTurns: 0,
  current: null,                // { dx, dy, turns } pushing the raft
  usedEvents: {},               // once-only events that have fired
  calmTurns: 0,                 // guaranteed quiet turns before the next event
  // --- Identity / progression (a roguelike: who you are is hidden at first) ---
  persona: null,                // the hidden truth of this run, chosen at boot
  identityStage: 0,             // 0 amnesiac · 1 profession+skill · 2 destination
  skills: {},                   // unlocked abilities, e.g. { medicine: true }
  recall: 0,                    // meaningful memory fragments recovered
  sensed: {},                   // compass directions whose CHARACTER you've felt
  bearingKnown: false,          // have you DEDUCED which way to go?
  believedDir: null,            // the way you THINK is home — may be a lie of a broken mind
  believedReliable: true,       // was the bearing deduced with a clear head?
  flashQueue: [],               // pending cinematic reveals, shown one at a time
  alive: true,
  won: false,
  paused: true,                 // starts paused: the main menu blocks play until New Game
  reached: {},
};

const debris = [
  { x: 120, y: -70, seen: false, event: "cargoCrate", kind: "crate" },
  { x: -210, y: 90,  seen: false, kind: "barrel" },
  { x: 70,   y: 210, seen: false, kind: "plank" },
  { x: -140, y: -180, seen: false, kind: "barrel" },
  { x: 300,  y: 30,  seen: false, kind: "plank" },
];

// VISIBLE WORLD OBJECTS — drawn in the sea, scattered in ALL directions so any
// persona (north/south/east/west) meets some on the way to their destination.
// Each has a `kind` (how it's drawn) and an `event` (fires when you reach it).
const world = [
  // near the raft — first contact in any direction
  { kind: "birds",  x: 150,  y: -110, r: 70, seen: false, event: "birdFlock" },
  { kind: "whale",  x: -120, y: 80,   r: 78, seen: false, event: "whalePod" },
  // north (cold)
  { kind: "whale",  x: -70,  y: -300, r: 78, seen: false, event: "whalePod" },
  { kind: "island", x: 80,   y: -520, r: 100, seen: false, event: "island" },
  // south (warm)
  { kind: "birds",  x: 110,  y: 260,  r: 70, seen: false, event: "birdFlock" },
  { kind: "island", x: -90,  y: 520,  r: 100, seen: false, event: "island" },
  // east (shipping lane — wrecks)
  { kind: "wreck",  x: 300,  y: -40,  r: 74, seen: false, event: "shipwreck" },
  { kind: "wreck",  x: 540,  y: 60,   r: 74, seen: false, event: "shipwreck" },
  // west (open ocean)
  { kind: "whale",  x: -330, y: -30,  r: 78, seen: false, event: "whalePod" },
  { kind: "wreck",  x: -520, y: 90,   r: 74, seen: false, event: "shipwreck" },
];

// ===========================================================================
// PERSONAS — the heart of the redesign. Each run you ARE one of these, chosen
// at random and hidden. Recovering memories reveals your profession (granting a
// SKILL) and then your destination — which lies in a DIFFERENT direction with a
// different "character" you must read from the sea. Pure data: add a persona,
// get a whole new run. `guide.char` is the world-character you're drawn to;
// `dir` is the actual heading (which the player must deduce, not be told).
// ===========================================================================
const GOAL_DIST = 760; // how far toward your destination you must travel

const PERSONAS = [
  {
    id: "doctor", article: "a doctor",
    skill: { id: "medicine", name: "Field Medicine",
             desc: "You know wounds. Health you lose to events is halved." },
    guide: { char: "cold", dir: { dx: 0, dy: -1 }, dirName: "north",
             place: "the ice station you were flying relief to" },
    reveal: [
      "Your hands move on their own — tying a suture that isn't there. You were a doctor.",
      "It surfaces whole: the relief flight north to the ice station, the engines failing over white water. That station is where you must go.",
    ],
    ending: "The grey shore resolves into a research station, lights burning. They run out to meet the doctor they'd given up for dead.",
  },
  {
    id: "fisher", article: "a fisherman",
    skill: { id: "fishing", name: "Seasoned Fisher",
             desc: "The sea feeds you. Fishing always works, and never bites back." },
    guide: { char: "warm", dir: { dx: 0, dy: 1 }, dirName: "south",
             place: "the warm home shallows you fished your whole life" },
    reveal: [
      "The rope-burn on your palms feels like an old friend. You hauled nets for a living. You were a fisherman.",
      "You remember now: running south for the home shallows when the squall took your boat. That warm water is home — and home is where you're going.",
    ],
    ending: "The water turns turquoise and shallow, and there — the painted hulls of the home fleet. Someone on the dock shouts your name.",
  },
  {
    id: "sailor", article: "a merchant sailor",
    skill: { id: "navigation", name: "Dead Reckoning",
             desc: "You read the sea. You deduce your bearing with far less to go on." },
    guide: { char: "busy", dir: { dx: 1, dy: 0 }, dirName: "east",
             place: "the shipping lane where the freighters run" },
    reveal: [
      "You know these stars by heart — a hundred night watches on a freighter's bridge. You were a sailor.",
      "The chart comes back to you: the eastern shipping lane, the lane you were crossing when you went over the side. Reach it and someone will find you.",
    ],
    ending: "On the eastern horizon, a freighter's running lights. You fire your last strength into a wave of your arms, and the great hull turns toward you.",
  },
];

// ---------------------------------------------------------------------------
// ITEM METADATA — for the inventory display.
// ---------------------------------------------------------------------------
const ITEM_INFO = {
  net:       { name: "Fishing net", note: "lets you fish for food" },
  tarp:      { name: "Tarp",        note: "collects rainwater in storms" },
  knife:     { name: "Knife",       note: "a weapon, and a tool" },
  companion: { name: "Companion",   note: "eases the loneliness" },
};

const canvas = document.getElementById("ocean");
const ctx = canvas.getContext("2d");
const CX = canvas.width / 2;
const CY = canvas.height / 2;

// ===========================================================================
// PRESENTATION — runs every frame. Reads game state, never writes it.
// ===========================================================================
function frame(t) { draw(t / 1000); requestAnimationFrame(frame); }

function draw(time) {
  drawWater(time);
  drawWorldObjects(time);
  drawDebris(time);
  drawIce(time);
  drawHeading();
  drawRaft(time);
  drawObjective(time);
  drawWeather(time);
  drawVignette();
  drawCompass();
}

// ---- World object sprites (all hand-drawn, no assets) ---------------------
function drawWorldObjects(time) {
  for (const o of world) {
    const sx = CX + (o.x - game.raft.x);
    const sy = CY + (o.y - game.raft.y);
    const margin = o.kind === "island" ? 170 : 70;
    if (sx < -margin || sx > canvas.width + margin || sy < -margin || sy > canvas.height + margin) continue;
    if (o.kind === "island") drawIsland(sx, sy, time, o);
    else if (o.kind === "wreck") drawWreck(sx, sy, time, o);
    else if (o.kind === "whale") drawWhale(sx, sy, time, o);
    else if (o.kind === "birds") drawBirds(sx, sy, time, o);
  }
}

function drawIsland(sx, sy, time, o) {
  ctx.save(); ctx.translate(sx, sy);
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath(); ctx.ellipse(0, 22, 78, 18, 0, 0, 7); ctx.fill(); // shadow on water
  ctx.fillStyle = "#3a4048"; // rock mass
  ctx.beginPath();
  ctx.moveTo(-76, 20); ctx.lineTo(-44, -8); ctx.lineTo(-16, -30);
  ctx.lineTo(8, -16); ctx.lineTo(34, -34); ctx.lineTo(58, -8); ctx.lineTo(78, 20);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#586069"; // lit faces
  ctx.beginPath(); ctx.moveTo(-16, -30); ctx.lineTo(8, -16); ctx.lineTo(-4, 20); ctx.lineTo(-30, 20); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#e6eef4"; // snow caps
  ctx.beginPath(); ctx.moveTo(-16, -30); ctx.lineTo(-8, -22); ctx.lineTo(-22, -18); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(34, -34); ctx.lineTo(42, -24); ctx.lineTo(26, -22); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawWreck(sx, sy, time, o) {
  ctx.save(); ctx.translate(sx, sy);
  ctx.rotate(-0.22 + Math.sin(time * 0.8 + o.x) * 0.03); // listing, rocking
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.beginPath(); ctx.ellipse(0, 14, 40, 9, 0, 0, 7); ctx.fill();
  ctx.fillStyle = "#2b2420"; // hull breaking the surface
  ctx.beginPath();
  ctx.moveTo(-34, 2); ctx.quadraticCurveTo(0, 20, 34, 2);
  ctx.lineTo(26, -12); ctx.lineTo(-26, -12); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#171210"; ctx.lineWidth = 3; // snapped mast
  ctx.beginPath(); ctx.moveTo(-2, -12); ctx.lineTo(-12, -46); ctx.stroke();
  ctx.strokeStyle = "#3a2f28"; ctx.lineWidth = 2; // exposed ribs
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 10, -10); ctx.lineTo(i * 10, 4); ctx.stroke(); }
  ctx.restore();
}

function drawWhale(sx, sy, time, o) {
  const t = time * 0.7 + o.x;
  ctx.save(); ctx.translate(sx, sy);
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath(); ctx.ellipse(0, 10, 42, 10, 0, 0, 7); ctx.fill();
  ctx.fillStyle = "#28323c"; // long rounded back
  ctx.beginPath(); ctx.ellipse(0, 6, 40, 13, 0, Math.PI, 2 * Math.PI); ctx.fill();
  ctx.fillStyle = "#1c242c"; // dorsal hump
  ctx.beginPath(); ctx.ellipse(10, 0, 8, 7, 0, Math.PI, 2 * Math.PI); ctx.fill();
  // The tail fluke lifts and falls.
  const fl = Math.sin(t);
  if (fl > 0.3) {
    ctx.fillStyle = "#28323c";
    ctx.save(); ctx.translate(-38, 2); ctx.rotate(-0.5 - fl * 0.3);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-14, -10); ctx.lineTo(-4, 2); ctx.lineTo(-14, 10); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // The blow — a puff of spray from the blowhole.
  const blow = (Math.sin(t * 1.3) + 1) / 2;
  if (blow > 0.7) {
    ctx.fillStyle = `rgba(220,235,245,${(blow - 0.7) * 2})`;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath(); ctx.arc(12 + (i - 2) * 2, -10 - i * 3, 2.5 - i * 0.2, 0, 7); ctx.fill();
    }
  }
  ctx.restore();
}

function drawBirds(sx, sy, time, o) {
  ctx.save(); ctx.translate(sx, sy);
  ctx.strokeStyle = "rgba(18,22,28,0.85)"; ctx.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const a = time * 0.9 + i * 0.95;
    const bx = Math.cos(a) * (16 + (i % 3) * 7);
    const by = Math.sin(a) * (9 + (i % 3) * 4) - 14 - (i % 2) * 4;
    const flap = 3 + Math.sin(time * 6 + i) * 2; // wing beat
    ctx.beginPath();
    ctx.moveTo(bx - 5, by);
    ctx.quadraticCurveTo(bx, by - flap, bx, by);
    ctx.quadraticCurveTo(bx, by - flap, bx + 5, by);
    ctx.stroke();
  }
  ctx.restore();
}

// The gold guidance arrow appears ONLY once you've deduced your bearing — by
// recalling who you are and reading the sea's character. Until then there is no
// arrow: finding the way is the gameplay, not a given.
function drawObjective(time) {
  if (!game.bearingKnown || !game.believedDir) return;
  const dir = game.believedDir;
  const a = Math.atan2(dir.dy, dir.dx);
  // Park the arrow near the screen edge in the believed bearing's direction.
  const r = 200;
  const x = CX + Math.cos(a) * r;
  const y = CY + Math.sin(a) * r;
  // An unreliable (insane) bearing is an unsteady, sickly red instead of gold.
  const reliable = game.believedReliable;
  const jitter = reliable ? 0 : Math.sin(time * 11) * 2;
  const pulse = 0.45 + 0.2 * Math.sin(time * (reliable ? 2 : 6));
  const col = reliable ? `255,210,120` : `225,90,90`;
  ctx.save();
  ctx.translate(x + jitter, y + jitter);
  ctx.rotate(a);
  ctx.fillStyle = `rgba(${col},${pulse})`;
  ctx.beginPath();
  ctx.moveTo(18, 0); ctx.lineTo(2, -10); ctx.lineTo(2, -4);
  ctx.lineTo(-14, -4); ctx.lineTo(-14, 4); ctx.lineTo(2, 4); ctx.lineTo(2, 10);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // Label.
  ctx.fillStyle = `rgba(${col},${pulse + 0.25})`;
  ctx.font = "11px monospace"; ctx.textAlign = "center";
  ctx.fillText(dir.dirName.toUpperCase() + (reliable ? "" : " ?"), x + jitter, y - 16);
}

// The sea has a real CHARACTER that varies with direction — and reading it is
// how you deduce your way. North runs cold and icy; south runs warm and bright.
// 0..1 each, by how far you've gone that way.
function coldness() { return Math.max(0, Math.min(1, -game.raft.y / GOAL_DIST)); }
function warmth()   { return Math.max(0, Math.min(1,  game.raft.y / GOAL_DIST)); }

function drawWater(time) {
  const c = coldness(), w = warmth();
  // Cold north → steel grey. Warm south → bright teal. Neutral in between.
  let top = mix([14, 40, 56], [120, 140, 150], c);
  let bot = mix([8, 24, 36], [70, 92, 104], c);
  top = mix(top, [26, 110, 120], w);
  bot = mix(bot, [16, 76, 86], w);
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, rgb(top)); g.addColorStop(1, rgb(bot));
  ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);

  const amp = game.weather === "waves" ? 9 : 4; // rougher sea in high waves
  ctx.lineWidth = 2;
  for (let i = 0; i < 22; i++) {
    const baseY = (i * 26 - (game.raft.y * 0.6) % 26 + 26) % (canvas.height + 26) - 13;
    const phase = time * 0.6 + i * 0.7 + game.raft.x * 0.01;
    ctx.strokeStyle = `rgba(255,255,255,${0.04 + 0.03 * Math.sin(phase)})`;
    ctx.beginPath();
    for (let x = 0; x <= canvas.width; x += 12) {
      const y = baseY + Math.sin(phase + x * 0.03) * amp;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

function drawDebris(time) {
  for (const d of debris) {
    const sx = CX + (d.x - game.raft.x);
    const sy = CY + (d.y - game.raft.y) + Math.sin(time + d.x) * 2;
    if (sx < -20 || sx > canvas.width + 20 || sy < -20 || sy > canvas.height + 20) continue;
    ctx.save(); ctx.translate(sx, sy);
    if (d.kind === "barrel") {
      ctx.fillStyle = d.seen ? "#6b5a3a" : "#8a6e3a"; ctx.fillRect(-6, -9, 12, 18);
      ctx.strokeStyle = "#3a2e1a"; ctx.strokeRect(-6, -9, 12, 18);
      ctx.beginPath(); ctx.moveTo(-6, -2); ctx.lineTo(6, -2); ctx.moveTo(-6, 3); ctx.lineTo(6, 3); ctx.stroke();
    } else if (d.kind === "plank") {
      ctx.rotate(d.x); ctx.fillStyle = "#7a5a32";
      ctx.fillRect(-14, -3, 28, 6); ctx.strokeStyle = "#3a2a16"; ctx.strokeRect(-14, -3, 28, 6);
    } else {
      ctx.fillStyle = d.seen ? "#9a7a40" : "#caa46a"; ctx.fillRect(-9, -9, 18, 18);
      ctx.strokeStyle = "#5a4420"; ctx.lineWidth = 1.5; ctx.strokeRect(-9, -9, 18, 18);
      ctx.beginPath(); ctx.moveTo(-9, -9); ctx.lineTo(9, 9); ctx.moveTo(9, -9); ctx.lineTo(-9, 9); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawIce(time) {
  const c = coldness();
  if (c < 0.35) return;
  const count = Math.floor(c * 10);
  for (let i = 0; i < count; i++) {
    const wx = ((i * 137) % 600) - 300;
    const wy = ((i * 211) % 600) - 300 + (i % 2 ? -300 : 0);
    const sx = CX + (wx - (game.raft.x * 0.5) % 600);
    const sy = CY + (wy - (game.raft.y * 0.5) % 600);
    ctx.fillStyle = `rgba(225,238,245,${0.5 * c})`;
    ctx.beginPath();
    ctx.ellipse(sx, sy + Math.sin(time + i) * 2, 10 + (i % 4) * 4, 6 + (i % 3) * 3, i, 0, 7);
    ctx.fill();
  }
}

function drawHeading() {
  if (!game.heading) return;
  ctx.save(); ctx.translate(CX, CY);
  ctx.rotate(Math.atan2(game.heading.dy, game.heading.dx));
  ctx.strokeStyle = "rgba(255,210,127,0.9)"; ctx.fillStyle = "rgba(255,210,127,0.9)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(46, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(46, 0); ctx.lineTo(40, -5); ctx.lineTo(40, 5); ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawRaft(time) {
  const bob = Math.sin(time * 1.6) * (game.weather === "waves" ? 5 : 2);
  ctx.save(); ctx.translate(CX, CY + bob);
  ctx.rotate(Math.sin(time * 1.2) * (game.weather === "waves" ? 0.09 : 0.04));
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.beginPath(); ctx.ellipse(0, 4, 26, 14, 0, 0, 7); ctx.fill();
  const planks = ["#6e4a26", "#7d5530", "#6e4a26", "#82592f", "#6e4a26"];
  planks.forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect(-22 + i * 9, -16, 8, 32); });
  ctx.strokeStyle = "#3a2614"; ctx.lineWidth = 1; ctx.strokeRect(-22, -16, 44, 32);
  ctx.strokeStyle = "#caa46a"; ctx.beginPath(); ctx.moveTo(-22, -6); ctx.lineTo(22, -6); ctx.moveTo(-22, 8); ctx.lineTo(22, 8); ctx.stroke();
  ctx.strokeStyle = "#4a3218"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(2, -16); ctx.lineTo(2, -34); ctx.stroke();
  ctx.fillStyle = "rgba(220,210,190,0.85)";
  ctx.beginPath(); ctx.moveTo(2, -33); ctx.lineTo(16, -28); ctx.lineTo(2, -22); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#d8b48a";
  ctx.beginPath(); ctx.arc(-4, -4, 3.5, 0, 7); ctx.fill();
  ctx.fillStyle = "#b5562f";
  ctx.beginPath(); ctx.moveTo(-8, 8); ctx.lineTo(0, 8); ctx.lineTo(-2, -2); ctx.lineTo(-6, -2); ctx.closePath(); ctx.fill();
  // A companion sits beside you, if rescued.
  if (game.items.companion) {
    ctx.fillStyle = "#d8b48a"; ctx.beginPath(); ctx.arc(6, -3, 3, 0, 7); ctx.fill();
    ctx.fillStyle = "#3f6f8f"; ctx.beginPath(); ctx.moveTo(3, 8); ctx.lineTo(10, 8); ctx.lineTo(8, -1); ctx.lineTo(5, -1); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// Weather as a translucent full-screen mood overlay.
function drawWeather(time) {
  if (game.weather === "sun") {
    ctx.fillStyle = "rgba(255,196,120,0.10)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const g = ctx.createRadialGradient(canvas.width - 70, 60, 10, canvas.width - 70, 60, 120);
    g.addColorStop(0, "rgba(255,240,200,0.45)"); g.addColorStop(1, "rgba(255,240,200,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else if (game.weather === "waves") {
    ctx.fillStyle = "rgba(20,28,44,0.22)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
}

function drawVignette() {
  const g = ctx.createRadialGradient(CX, CY, canvas.height * 0.35, CX, CY, canvas.height * 0.75);
  g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.45)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function drawCompass() {
  const x = 42, y = 42, r = 24;
  ctx.save();
  ctx.fillStyle = "rgba(10,16,22,0.7)"; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.stroke();
  ctx.fillStyle = "#e05a5a";
  ctx.beginPath(); ctx.moveTo(x, y - r + 4); ctx.lineTo(x - 4, y); ctx.lineTo(x + 4, y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#d8e0ea"; ctx.font = "10px monospace"; ctx.textAlign = "center";
  ctx.fillText("N", x, y - r + 1);
  // If a current is active, show its pull as a blue arrow.
  if (game.current && game.current.turns > 0) {
    ctx.strokeStyle = "#4aa3e0"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + game.current.dx * 14, y + game.current.dy * 14); ctx.stroke();
  }
  // Progress toward the way you BELIEVE is home — only once you've deduced it.
  ctx.textAlign = "left";
  if (game.bearingKnown && game.believedDir) {
    const pct = Math.max(0, Math.round(believedProgress() * 100));
    ctx.fillStyle = game.believedReliable ? "#9ab" : "#e88";
    ctx.fillText(`to ${game.believedDir.dirName}: ${pct}%`, x + r + 8, y + 3);
  } else {
    ctx.fillStyle = "#7a8ea0";
    ctx.fillText(`bearing: unknown`, x + r + 8, y + 3);
  }
  ctx.restore();
}

// How far along your destination heading you've travelled, 0..1.
function destinationProgress() {
  if (!game.persona) return 0;
  const d = game.persona.guide.dir;
  return (game.raft.x * d.dx + game.raft.y * d.dy) / GOAL_DIST;
}

function mix(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t); }
function rgb(a) { return `rgb(${a[0] | 0},${a[1] | 0},${a[2] | 0})`; }

// ===========================================================================
// SIMULATION — what happens each turn.
// ===========================================================================
function applyTurnEffects(g) {
  let waterDrain = 8, sanityDrain = 3, raftDrain = 2;
  if (g.weather === "sun")   waterDrain += 6;            // scorching sun parches you
  if (g.weather === "waves") raftDrain  += 4;            // high waves batter the raft
  if (g.items.companion)     sanityDrain = Math.max(0, sanityDrain - 2); // company helps

  g.resources.water  -= waterDrain;
  g.resources.food   -= 5;
  g.resources.raft   -= raftDrain;
  g.resources.sanity -= sanityDrain;
  if (g.resources.water <= 0)  g.resources.health -= 12;
  if (g.resources.food <= 0)   g.resources.health -= 8;
  if (g.resources.raft <= 0)   g.resources.health -= 10; // a broken raft is a death sentence
  if (g.resources.sanity <= 0) g.resources.health -= 6;  // despair stops you eating, drinking, trying

  if (g.resources.health <= 0) {
    g.alive = false;
    setLog("Your strength gives out. The raft drifts on without you.");
  }
}

function tickWeather() {
  if (game.weatherTurns > 0) {
    game.weatherTurns--;
    if (game.weatherTurns === 0 && game.weather !== "clear") {
      game.weather = "clear";
      setLog("The weather settles.");
    }
  } else if (rng() < 0.22) {
    // Roll a new weather spell occasionally.
    game.weather = rng() < 0.5 ? "sun" : "waves";
    game.weatherTurns = 2 + Math.floor(rng() * 3);
    setLog(game.weather === "sun"
      ? "The clouds burn off. The sun turns brutal."
      : "The swell rises. High waves slam the raft.");
  }
}

function advanceTurn() {
  if (!game.alive || game.won || game.paused) return;

  // Movement = your heading + any current dragging you off course.
  if (game.heading) { game.raft.x += game.heading.dx * STEP; game.raft.y += game.heading.dy * STEP; }
  if (game.current && game.current.turns > 0) {
    game.raft.x += game.current.dx * STEP * 0.5;
    game.raft.y += game.current.dy * STEP * 0.5;
    game.current.turns--;
  }

  game.day += 1;
  tickWeather();
  applyTurnEffects(game);
  clampResources();
  updateUI();
  if (!game.alive) return;

  // Sensing the sea's character is itself a clue toward your bearing.
  senseEnvironment();
  if (game.paused) return;            // a deduction reveal opened — don't stack an event on it
  if (checkClarity()) return;         // a clearing mind corrects a false bearing

  // One interruption per turn, by priority. Each returns true if it fired.
  if (checkArrival()) return;         // reached your (deduced) destination → ending
  if (checkForEvents()) return;       // debris-anchored set-pieces (the crate)
  if (checkWorld()) return;           // visible objects: whales, wrecks, islands…
  rollRandomEncounter();              // the random pool: survivors, sharks, hints…
}

// As you travel, you FEEL the sea change — cold to the north, warm to the south.
// Crossing a threshold the first time teaches you that direction's character.
// This is the raw material of deduction: match what you sense to what you seek.
function senseEnvironment() {
  const feels = [
    { dir: "n", on: coldness() > 0.33, text: "The water here runs bitterly cold. Ice can't be far." },
    { dir: "s", on: warmth()   > 0.33, text: "The sea is warmer here, brighter — almost gentle." },
    { dir: "e", on: game.raft.x >  GOAL_DIST * 0.33, text: "The water is busy with ship-litter and oil sheen — a sea-lane runs near." },
    { dir: "w", on: game.raft.x < -GOAL_DIST * 0.33, text: "The sea grows vast and empty here, open ocean in every line." },
  ];
  for (const f of feels) {
    if (f.on && !game.sensed[f.dir]) {
      game.sensed[f.dir] = true;
      setLog(f.text);
      tryDeduce(); // a new sense might be the missing piece
    }
  }
}

// You can DEDUCE your bearing once you know (a) who you are / what you seek, and
// (b) you've felt the matching character of the sea. No arrow before that.
// SANITY: clear-headedness governs whether you can trust what you perceive.
function sanityTier() {
  const s = game.resources.sanity;
  return s >= 66 ? "lucid" : s >= 33 ? "frayed" : "breaking";
}
const DIRS = { north: { dx: 0, dy: -1 }, south: { dx: 0, dy: 1 }, east: { dx: 1, dy: 0 }, west: { dx: -1, dy: 0 } };
function dirNameOf(d) { for (const k in DIRS) if (DIRS[k].dx === d.dx && DIRS[k].dy === d.dy) return k; return "north"; }
function wrongDir(trueDir) { // a plausible-but-false bearing: 90° off the truth
  const perps = trueDir.dx === 0 ? [DIRS.east, DIRS.west] : [DIRS.north, DIRS.south];
  return perps[Math.floor(rng() * perps.length)];
}
// Progress toward the way you BELIEVE is home (what the UI shows you).
function believedProgress() {
  if (!game.believedDir) return 0;
  return (game.raft.x * game.believedDir.dx + game.raft.y * game.believedDir.dy) / GOAL_DIST;
}

function tryDeduce() {
  if (game.bearingKnown || !game.persona || game.identityStage < 2) return;
  // The sailor's Dead Reckoning lets them place it from memory alone.
  const keyMap = { north: "n", south: "s", east: "e", west: "w" };
  const sensedIt = game.sensed[keyMap[game.persona.guide.dirName]] || game.skills.navigation;
  if (!sensedIt) return;

  const g = game.persona.guide;
  game.bearingKnown = true;

  // A BREAKING mind deduces wrong — and feels certain of it. That's the gamble.
  if (sanityTier() === "breaking") {
    const wd = wrongDir(g.dir);
    game.believedDir = { dx: wd.dx, dy: wd.dy, dirName: dirNameOf(wd) };
    game.believedReliable = false;
    queueFlashback([
      "You force the pieces together — but your mind is fracturing, the horizon swimming, voices under the waves.",
      `You become certain, far too certain, that home lies to the ${game.believedDir.dirName}.`,
      "Some colder part of you whispers that you cannot trust a single thing you think right now.",
    ]);
  } else {
    game.believedDir = { dx: g.dir.dx, dy: g.dir.dy, dirName: g.dirName };
    game.believedReliable = true;
    queueFlashback([
      `It fits together, clear and cold. You sought ${g.char === "cold" ? "the cold" : g.char === "warm" ? "the warm shallows" : g.char === "busy" ? "the shipping lane" : "open water"}, and you've felt where it lies.`,
      `${g.place[0].toUpperCase() + g.place.slice(1)} is to the ${g.dirName}. Make for it.`,
    ]);
  }
  updateUI();
}

// Climb out of Breaking and the fever lifts: you realize a false bearing was a
// delusion, and the true way snaps into focus. The cure for a broken deduction
// is a survival act — restoring your sanity.
function checkClarity() {
  if (game.bearingKnown && game.believedDir && !game.believedReliable && sanityTier() !== "breaking") {
    const g = game.persona.guide;
    game.believedDir = { dx: g.dir.dx, dy: g.dir.dy, dirName: g.dirName };
    game.believedReliable = true;
    queueFlashback([
      "Your head clears all at once, like a fever breaking — and a cold dread comes with it.",
      `These waters were never right. ${g.place[0].toUpperCase() + g.place.slice(1)} lies to the ${g.dirName}. You'd been chasing a ghost.`,
    ]);
    updateUI();
    return true;
  }
  return false;
}

// Reached your destination — the run resolves with your persona's own ending.
function checkArrival() {
  if (game.won || !game.persona) return false;
  if (destinationProgress() >= 1) {
    game.won = true;
    queueFlashback([game.persona.ending, "— You survived, and you remember who you are. —"]);
    updateUI();
    return true;
  }
  return false;
}

// Reaching a visible world object fires its event (and burns it, so once-only
// events can't also pop up randomly later).
function findEvent(id) { return SETPIECES[id] || ENCOUNTERS.find((e) => e.id === id); }

function checkWorld() {
  for (const o of world) {
    if (o.seen) continue;
    if (Math.hypot(o.x - game.raft.x, o.y - game.raft.y) < (o.r || 70)) {
      o.seen = true;
      const ev = findEvent(o.event);
      if (!ev || (ev.once && game.usedEvents[ev.id])) continue; // don't re-fire a spent once-event
      if (ev.once) game.usedEvents[ev.id] = true;
      triggerEncounter(ev);
      return true;
    }
  }
  return false;
}

function clampResources() {
  for (const k in game.resources) game.resources[k] = Math.max(0, Math.min(100, game.resources[k]));
}

// ===========================================================================
// 1. ENCOUNTERS — the random pool. Each is pure DATA. To add an event, add an
//    object here. `once` = fires at most once. `requires` on a choice hides it
//    unless you own that item (this is how the net "unlocks" future options).
// ===========================================================================
// Every bold choice carries `risk: { chance, effects, outcome }` — a chance the
// gamble goes wrong and the bad branch REPLACES the reward. The cautious choice
// in each event has no risk: safe, but it gives you nothing. That tension —
// gamble for the prize, or play it safe and stay hungry — is the whole point.
const ENCOUNTERS = [
  {
    id: "survivor", once: true, weight: 3, minNorth: 1,
    title: "Another survivor",
    body: "A figure clings to a splintered door, barely conscious. They lock " +
          "eyes with you. Their pack looks heavy with supplies.",
    choices: [
      { label: "Pull them aboard (share what you have)",
        effects: { food: -15, water: -15, grant: "companion" },
        memory: "“You were on the flight too?” they whisper. “…going north, to the station.”",
        outcome: "They collapse beside you, breathing hard. You're not alone now.",
        risk: { chance: 0.3, effects: { water: -25, sanity: -12 },
          outcome: "You wake to find them gone — and half your water with them. You were a fool to trust." } },
      { label: "Take their pack, leave them",
        effects: { food: +30, water: +20, sanity: -25 },
        outcome: "You don't look back. You tell yourself you had no choice.",
        risk: { chance: 0.25, effects: { health: -15, sanity: -25 },
          outcome: "They don't let go without a fight. You win it — bleeding, and not proud." } },
      { label: "Wave and drift past",
        effects: { sanity: -8 },
        outcome: "They watch you go. The silence afterward is louder." },
    ],
  },
  {
    id: "driftingNet", once: true, weight: 3,
    title: "A tangle of netting",
    body: "A knot of fishing net drifts past, snagged with kelp. Hauling it in " +
          "means leaning out over the cold water.",
    choices: [
      { label: "Haul in the net", effects: { grant: "net" },
        outcome: "A fishing net, dried and coiled. Now you can work for your food.",
        risk: { chance: 0.25, effects: { health: -15, sanity: -5 },
          outcome: "You lean too far. The sea swallows you whole — you claw back aboard with nothing but the cold in your chest." } },
      { label: "Leave it", effects: {}, outcome: "Too much effort, too much risk. You let it pass." },
    ],
  },
  {
    id: "driftingTarp", once: true, weight: 2,
    title: "A floating tarpaulin",
    body: "A heavy canvas tarp, half-sunk. Useful for catching rain — if you " +
          "can wrestle it aboard without staving in a plank.",
    choices: [
      { label: "Drag it aboard", effects: { grant: "tarp", raft: -5 },
        outcome: "Awkward and heavy — but it'll catch rainwater in a storm.",
        risk: { chance: 0.22, effects: { raft: -18 },
          outcome: "The waterlogged canvas is heavier than it looked. Dragging it aboard splinters the raft's edge." } },
      { label: "Leave it", effects: {}, outcome: "You let it sink." },
    ],
  },
  {
    id: "toolbox", once: true, weight: 2,
    title: "A drifting toolbox",
    body: "A rusted toolbox bobs in the swell, latch still holding.",
    choices: [
      { label: "Pry it open", effects: { grant: "knife", raft: +10 },
        memory: "Inside: a fishing knife and a coil of wire. You patch the raft.",
        outcome: "A knife, and enough wire to mend the raft a little.",
        risk: { chance: 0.25, effects: { health: -12 },
          outcome: "The lid springs and the rusted blade lays your palm open to the bone." } },
      { label: "Ignore it", effects: {}, outcome: "Probably empty anyway." },
    ],
  },
  {
    id: "schoolOfFish", weight: 3,
    title: "A shimmer beneath the raft",
    body: "A dark school of fish wheels under you, silver flashing in the deep.",
    choices: [
      // Only appears if you own the net — the "unlock" in action. And even the
      // unlocked option is a gamble: the net catches things you don't want.
      { label: "Cast the net", requires: "net", tag: "fish", effects: { food: +35 },
        outcome: "The net comes up heavy and thrashing. You eat well tonight.",
        risk: { chance: 0.3, effects: { health: -25 },
          outcome: "Something in the net is not a fish. A banded sea snake strikes your wrist before you can fling it back." } },
      { label: "Grab one by hand", tag: "fish", effects: { food: +6, sanity: -2 },
        outcome: "Cold, slippery, mostly futile. You get a mouthful, no more.",
        risk: { chance: 0.2, effects: { health: -10 },
          outcome: "You overbalance and go in headfirst — surfacing empty-handed with a chill that won't leave your bones." } },
      { label: "Watch them pass", effects: {}, outcome: "Gone, into the dark." },
    ],
  },
  {
    id: "shipwreck", weight: 2, minNorth: 1,
    title: "A half-sunk wreck",
    body: "The ribs of a drowned trawler jut from the water, hull groaning. " +
          "There may be supplies below — or the whole thing may roll.",
    choices: [
      { label: "Climb in and scavenge",
        effects: { food: +25, water: +15, raft: -10 },
        memory: "A waterlogged chart, a course inked across it in someone's desperate hand.",
        outcome: "You grab what you can before the hull shifts.",
        risk: { chance: 0.35, effects: { health: -22, raft: -12 },
          outcome: "The hull rolls while you're inside. You barely escape as it drags under — taking skin and supplies with it." } },
      { label: "Keep your distance", effects: {}, outcome: "Not worth your life. You give it a wide berth." },
    ],
  },
  {
    id: "island", once: true, weight: 2, minNorth: 1,
    title: "A desolate island",
    body: "A spit of black rock breaks the horizon. No trees, but a thread of " +
          "meltwater runs down the ice-slick stones.",
    choices: [
      { label: "Go ashore and rest", effects: { water: +30, health: +15, sanity: +10 },
        memory: "On the rocks, a weathered marker post — ships once charted a route past here.",
        outcome: "Fresh water and solid ground. You feel human again.",
        risk: { chance: 0.2, effects: { health: -12, water: +10 },
          outcome: "The rocks are slick with ice. You fall hard on the climb, and limp back with only a mouthful of water." } },
      { label: "Press on", effects: {}, outcome: "You can't afford the detour. You sail past." },
    ],
  },
  {
    id: "shark", weight: 2,
    title: "A circling fin",
    body: "A grey fin cuts a slow ring around the raft, bumping the planks, " +
          "testing them.",
    choices: [
      { label: "Drive it off with the knife", requires: "knife",
        effects: { food: +18, health: -4 },
        outcome: "A brutal few minutes — but you eat shark tonight, and it doesn't return.",
        risk: { chance: 0.3, effects: { health: -25 },
          outcome: "It thrashes and takes a chunk of your leg before it dies. If it's even dead." } },
      { label: "Beat the water to scare it", effects: { raft: -8, sanity: -4 },
        outcome: "It works — barely — but you crack a plank doing it.",
        risk: { chance: 0.25, effects: { health: -18 },
          outcome: "A wave answers your splashing and pitches you over the side, into the ring it's been circling." } },
      { label: "Stay dead still and wait", effects: { sanity: -10 },
        outcome: "An eternity of held breath. Eventually it loses interest." },
    ],
  },
  {
    id: "storm", weight: 2,
    title: "A wall of black cloud",
    body: "The sky to windward goes the color of a bruise. Rain hammers down. " +
          "This will batter the raft — but rain is water.",
    choices: [
      { label: "Rig the tarp to catch rain", requires: "tarp",
        effects: { water: +40, raft: -10 },
        outcome: "The tarp bellies full of sweet rainwater. The raft groans but holds.",
        risk: { chance: 0.25, effects: { water: +15, raft: -20, lose: "tarp" },
          outcome: "A gust rips the tarp from your hands and out to sea — but not before it catches a little." } },
      { label: "Lash down and ride it out", effects: { raft: -16, sanity: -6, weather: "waves" },
        outcome: "You cling on as the sea tries to take you. Something cracks.",
        risk: { chance: 0.3, effects: { health: -16, raft: -22 },
          outcome: "A wave breaks clean over the raft and nearly takes you with it." } },
      { label: "Run before the wind", effects: { current: { dx: 0, dy: 1, turns: 2 }, raft: -6 },
        outcome: "You survive it — but the storm shoves you south, off your heading.",
        risk: { chance: 0.2, effects: { raft: -16, current: { dx: 0, dy: 1, turns: 3 } },
          outcome: "The following sea hammers the stern to splinters and drives you far off course." } },
    ],
  },
  {
    id: "doldrums", weight: 1,
    title: "Dead calm",
    body: "The wind dies. The sea turns to glass. Nothing moves but you, and " +
          "the slow drip of your own thoughts.",
    choices: [
      { label: "Endure it", effects: { sanity: -12 },
        memory: "In the stillness a face surfaces — someone waiting for you. North.",
        outcome: "Time stretches unbearably. But a memory floats up from the quiet.",
        risk: { chance: 0.2, effects: { sanity: -15, health: -6 },
          outcome: "The silence gnaws. You catch yourself staring too long at the water, too willing to slip in." } },
    ],
  },

  // ---- More single-decision events --------------------------------------
  {
    id: "container", weight: 2,
    title: "A refrigerated container",
    body: "A steel shipping container floats half-submerged, its seams hissing " +
          "where the seals have failed.",
    choices: [
      { label: "Break the seal and raid it", effects: { food: +40 },
        outcome: "Pallets of sealed rations, miraculously dry. You gorge.",
        risk: { chance: 0.3, effects: { health: -20 },
          outcome: "The hiss wasn't air — it was ammonia from the failed coolant. It sears your lungs before you can back off." } },
      { label: "Don't trust it", effects: {}, outcome: "Something about the hiss stops you. You let it drift." },
    ],
  },
  {
    id: "dolphins", weight: 2,
    title: "A pod of dolphins",
    body: "Dark fins rise around the raft — dolphins, riding your tiny wake, " +
          "rolling to watch you with one bright eye.",
    choices: [
      { label: "Watch them, and breathe", effects: { sanity: +14 },
        outcome: "For a while you are not alone, and not afraid. It's enough." },
      { label: "Try to spear one for food", effects: { food: +20, sanity: -16 },
        outcome: "You eat. You wish you hadn't had to.",
        risk: { chance: 0.3, effects: { health: -10, sanity: -16 },
          outcome: "You miss, gash your hand on the spear, and they vanish — leaving only the shame." } },
    ],
  },
  {
    id: "corpse", weight: 2, minNorth: 1,
    title: "A body in a life vest",
    body: "Someone floats facedown in a flight crew's life vest, the pockets " +
          "bulging. They've been here a while.",
    choices: [
      { label: "Search the vest", effects: { food: +15, water: +10, sanity: -16 },
        memory: "A laminated crew card. The photo — the uniform — could almost be you.",
        outcome: "You take what they no longer need, and try not to look at the face.",
        risk: { chance: 0.2, effects: { health: -10, sanity: -16 },
          outcome: "Whatever took them has been in the water too long. By morning you're feverish." } },
      { label: "Say a word and let them go", effects: { sanity: -4 },
        outcome: "You give them the only thing you can: a moment, and the open sea." },
    ],
  },
  {
    id: "bottle", once: true, weight: 2,
    title: "A bottle, sealed with wax",
    body: "A glass bottle knocks against the raft. There's a curl of paper " +
          "inside, dry behind the wax.",
    choices: [
      { label: "Break it open", effects: { sanity: +4 },
        memory: "Your own handwriting: 'Keep to the heading. Don't trust the calm.'",
        outcome: "It's your hand. You don't remember writing it. When did you write it?",
        risk: { chance: 0.15, effects: { sanity: -12 },
          outcome: "The words are yours — but the date on it is three weeks from now. You drop the bottle." } },
      { label: "Let it drift", effects: {}, outcome: "Some things are better unread." },
    ],
  },
  {
    id: "gulls", weight: 2,
    title: "Gulls settle on the raft",
    body: "A handful of grey gulls drop onto the mast and planks, folding their " +
          "wings, close enough to touch.",
    choices: [
      { label: "Lunge for one", effects: { food: +16 },
        outcome: "You get a grip and don't let go. Grim, but it's meat.",
        risk: { chance: 0.35, effects: { health: -6, sanity: -4 },
          outcome: "They explode into the air in a fury of beaks and you gash your arm on the mast for nothing." } },
      { label: "Let them rest (read where they came from)", effects: { sanity: +5 }, clue: true,
        memory: "Gulls don't stray far from land. You mark the quarter of the sky they flew in from.",
        outcome: "You share the raft a while. Their company steadies you — and tells you something." },
    ],
  },
  {
    id: "squall", weight: 2,
    title: "A sudden squall",
    body: "A hard line of wind races across the water toward you, kicking spray. " +
          "It's blowing north — your way.",
    choices: [
      { label: "Raise the sail and ride it north", effects: { current: { dx: 0, dy: -1, turns: 1 }, sanity: +4 },
        outcome: "You catch the wind and the raft leaps forward — northward, for free.",
        risk: { chance: 0.3, effects: { raft: -16, current: { dx: 0, dy: 1, turns: 1 } },
          outcome: "The gust is too much. It snaps your makeshift rigging and spins you backward." } },
      { label: "Furl everything and wait", effects: { sanity: -4 },
        outcome: "You let it pass. Safe, but you gain nothing from it." },
    ],
  },

  // ---- Events tied to visible world objects (`world: true` = never random) --
  {
    id: "whalePod", world: true,
    title: "A whale surfaces",
    body: "The water heaves and a vast dark back breaks the surface an arm's " +
          "length away. It breathes — a sound like a cathedral exhaling.",
    choices: [
      { label: "Read its heading and follow a while", clue: true,
        effects: { current: { dx: 0, dy: -1, turns: 1 }, sanity: +10 },
        memory: "Whales run to the cold feeding grounds in the north every year. Now you know where 'cold' lies — whether that is YOUR way is for you to judge.",
        outcome: "You trail its slow glide, learning the set of the sea from the oldest navigator there is.",
        risk: { chance: 0.25, effects: { raft: -15, health: -8 },
          outcome: "It breaches without warning. The wave it throws nearly rolls the raft, and you with it." } },
      { label: "Stay perfectly still and let it pass", effects: { sanity: +4 },
        outcome: "You hold your breath until it slips under. The sea closes over something enormous and gentle." },
    ],
  },
  {
    id: "birdFlock", world: true,
    title: "A feeding frenzy",
    body: "A cloud of seabirds wheels and plunges over a boil of water — fish, " +
          "thick and panicked, driven up from the deep.",
    choices: [
      { label: "Cast the net into the boil", requires: "net", tag: "fish", effects: { food: +35 },
        outcome: "You drop the net into the chaos and haul it up silver and thrashing.",
        risk: { chance: 0.25, effects: { food: +10, raft: -10 },
          outcome: "The net snags something far heavier than fish and tears half-free — and a fin slams the raft." } },
      { label: "Paddle in and scoop by hand", tag: "fish", effects: { food: +10, sanity: -2 },
        outcome: "Cold, frantic work. You get a few fish and a lot of seawater.",
        risk: { chance: 0.2, effects: { health: -8 },
          outcome: "You lean too far into the frenzy and the sea pulls you under for one black moment." } },
      { label: "Read the birds instead", effects: { sanity: +4 }, clue: true,
        memory: "Feeding flocks gather along the cold shelf near land. You note the quarter they work.",
        outcome: "You mark where they came from and where they return." },
    ],
  },

  // ---- A BRANCHING SCENE: one event, a chain of decisions ----------------
  // `nodes` + `start` make this a tree. A choice's `next` (on success OR its
  // risk branch) moves to another node. This is the "continuous line of
  // decisions all from the same first event."
  {
    id: "derelict", once: true, weight: 3, minNorth: 1,
    title: "A derelict sailboat",
    start: "approach",
    nodes: {
      approach: {
        body: "A small yacht wallows in the swell, mast snapped, no one on deck. " +
              "It rides low — it won't float much longer. You bring the raft alongside.",
        choices: [
          { label: "Climb aboard and go below", effects: {}, next: "cabin",
            outcome: "You haul yourself over the rail. The deck tilts under your weight." },
          { label: "Snatch what's on deck and shove off", effects: { food: +8 },
            outcome: "A coil of rope, a tin or two. You take them and back the raft away.",
            risk: { chance: 0.25, effects: { health: -12 },
              outcome: "The deck pitches as you reach. You go down hard between hull and raft before clawing free." } },
          { label: "Leave it — it's a tomb", effects: { sanity: -3 },
            outcome: "You've seen enough drowned boats. You sail on." },
        ],
      },
      cabin: {
        title: "Below decks",
        body: "The cabin is dim and ankle-deep in water. Charts float everywhere. " +
              "A locked supply hold is forward; the captain's logbook lies open on the table.",
        choices: [
          { label: "Read the logbook", effects: { sanity: -4 }, next: "hold",
            memory: "Last entry: '…engine dead, turning for home. If anyone finds this — keep to the heading. Don't drift.'",
            outcome: "Whoever ran before you was making for somewhere, too. They didn't make it." },
          { label: "Force the supply hold", effects: {}, next: "hold",
            outcome: "You put your shoulder to the swollen hatch." },
          { label: "Get out while you can", effects: {}, // ends the scene
            outcome: "The water's rising fast. You scramble back to the raft." },
        ],
      },
      hold: {
        title: "The supply hold",
        body: "The hatch gives. Inside: crates of water, dried food — and the " +
              "boat groans, settling lower with every second you linger.",
        choices: [
          { label: "Grab everything you can carry", effects: { food: +30, water: +25 },
            outcome: "You stuff your arms full and throw it all to the raft.",
            risk: { chance: 0.4, effects: { health: -22, water: +10 },
              outcome: "The boat rolls as you're elbow-deep in the hold. You barely tear free as it goes under, swallowing most of your haul." } },
          { label: "Take only what's quick and get out", effects: { food: +12, water: +12 },
            outcome: "You grab the nearest crate and go. Less, but you live to drink it." },
        ],
      },
    },
  },
];

// ===========================================================================
// 5. HINTS — environmental clues. They cost nothing and (for now) all bear
//    NORTH, rewarding the player for reading the world. Pure data + showFlashback.
// ===========================================================================
const HINTS = [
  ["A raft of torn seaweed drifts past. It grew somewhere — and the sea carried it here from one quarter of the horizon."],
  ["A skein of seabirds crosses the dusk. Birds make for land at nightfall; you watch which way they fade."],
  ["Far off, the spouts of whales — a slow procession, all of them holding one steady heading."],
  ["The swell changes rhythm, and the light on the water shifts. The sea is not the same in every direction."],
];

// ===========================================================================
// EVENT ENGINE — picks and runs encounters/hints. Generic, content-agnostic.
// ===========================================================================
function rollRandomEncounter() {
  // Cooldown: after any event, the sea stays empty for a turn or two so the
  // game can breathe. This is the fix for "it's a little too busy."
  if (game.calmTurns > 0) { game.calmTurns--; return false; }

  const roll = rng();
  if (roll < 0.18) { // an encounter
    // `minNorth` now means "min distance travelled in ANY direction / 100" —
    // some events only make sense once you're well out to sea.
    const traveled = Math.hypot(game.raft.x, game.raft.y) / 100;
    const pool = ENCOUNTERS.filter((e) =>
      !e.world && // world-object events fire only at their object, never randomly
      !(e.once && game.usedEvents[e.id]) && (e.minNorth ? traveled >= e.minNorth : true));
    if (pool.length) {
      const ev = weightedPick(pool);
      if (ev.once) game.usedEvents[ev.id] = true;
      triggerEncounter(ev);
      game.calmTurns = 2;
      return true;
    }
  } else if (roll < 0.30) { // a hint (atmospheric; doesn't reveal direction)
    queueFlashback(HINTS[Math.floor(rng() * HINTS.length)]);
    game.calmTurns = 1;
    return true;
  }
  return false;
}

function weightedPick(pool) {
  const total = pool.reduce((s, e) => s + (e.weight || 1), 0);
  let r = rng() * total;
  for (const e of pool) { r -= (e.weight || 1); if (r <= 0) return e; }
  return pool[pool.length - 1];
}

function triggerEncounter(ev) {
  game.paused = true;
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.innerHTML = `<div class="modal"></div>`;
  document.body.appendChild(overlay);
  // A multi-stage event has `nodes` + a `start`; a simple event IS its own node.
  const startNode = ev.nodes ? ev.nodes[ev.start] : ev;
  renderNode(ev, startNode, overlay);
}

// Render one decision node of an event (works for both simple events and one
// stop within a branching scene).
function renderNode(ev, node, overlay) {
  const title = node.title || ev.title;
  overlay.querySelector(".modal").innerHTML =
    `<h3>${title}</h3><p>${node.body}</p><div class="choices"></div>`;
  const box = overlay.querySelector(".choices");
  // Only show choices whose `requires` item the player owns.
  node.choices.filter((c) => !c.requires || game.items[c.requires]).forEach((c) => {
    const btn = document.createElement("button");
    btn.textContent = c.label;
    btn.onclick = () => resolveChoice(ev, c, overlay);
    box.appendChild(btn);
  });
}

// 2/3/4. EFFECT RESOLVER — interprets a choice's declarative effects, so all
// content stays as data. Handles resources, items, currents, weather, hints.
function resolveChoice(ev, choice, overlay) {
  // SKILL: a Seasoned Fisher never fails at fishing — the gamble is removed for
  // any choice tagged `fish`. This is identity changing the math of a decision.
  const fishSafe = choice.tag === "fish" && game.skills.fishing;

  // RISK: a choice may carry a chance of going wrong. Roll for it. If the bad
  // branch hits, it REPLACES the reward — unless a skill protects you.
  let result = choice, riskTriggered = false;
  if (!fishSafe && choice.risk && rng() < choice.risk.chance) { result = choice.risk; riskTriggered = true; }

  // Apply skill modifiers to the effects (without mutating the source data).
  const fx = applySkillsToEffects(choice, result);

  // Snapshot before/after so we can SHOW the player exactly what changed and why.
  const before = { ...game.resources };
  const itemsBefore = Object.keys(game.items);

  applyEffects(fx);
  if (result.memory) addMemory(result.memory); // recovering a fragment may reveal who you are
  if (choice.clue) addClue();                  // "reading the world" is a deduction step
  clampResources();
  if (game.resources.health <= 0) game.alive = false; // a risk can be fatal
  updateUI(); renderMemories(); renderInventory();
  setLog(result.outcome || "");

  const changes = describeChanges(before, itemsBefore, result.effects || {});
  // `next` points to a follow-up node, continuing the scene. The risk branch
  // can route somewhere different from success.
  showResult(ev, overlay, result, changes, riskTriggered);
}

// Build a human-readable list of what a choice did: resource deltas (the actual
// clamped change, not the raw number), items gained/lost, and world effects.
function describeChanges(before, itemsBefore, fx) {
  const out = [];
  const NAMES = { health: "Health", food: "Food", water: "Water", raft: "Raft", sanity: "Sanity" };
  for (const k in game.resources) {
    const d = Math.round(game.resources[k] - before[k]);
    if (d !== 0) out.push({ text: `${NAMES[k]} ${d > 0 ? "+" : ""}${d}`, up: d > 0 });
  }
  for (const k in game.items) if (!itemsBefore.includes(k))
    out.push({ text: `Gained: ${ITEM_INFO[k]?.name || k}`, up: true });
  for (const k of itemsBefore) if (!game.items[k])
    out.push({ text: `Lost: ${ITEM_INFO[k]?.name || k}`, up: false });
  if (fx.current) out.push({ text: "A current drags you off course", up: false });
  if (fx.weather) out.push({ text: "The weather turns", up: false });
  return out;
}

// Replace the choice modal with a result view: banner (if the risk hit), the
// outcome narrative, the itemized changes, and a Continue button.
function showResult(ev, overlay, result, changes, riskTriggered) {
  const banner = riskTriggered
    ? `<div class="result-head bad">⚠ The gamble didn't pay off</div>` : "";
  const list = changes.length
    ? `<div class="deltas">${changes.map((c) =>
        `<span class="delta ${c.up ? "up" : "down"}">${c.text}</span>`).join("")}</div>`
    : "";
  // If this branch leads to another node (and you're still alive), the button
  // advances the scene instead of closing it.
  const nextNode = (game.alive && !game.won && result.next && ev.nodes) ? ev.nodes[result.next] : null;
  overlay.querySelector(".modal").innerHTML =
    `${banner}<p>${result.outcome || ""}</p>${list}` +
    `<div class="choices"><button>${nextNode ? "Go on ▸" : "Continue ▸"}</button></div>`;
  overlay.querySelector("button").onclick = () => {
    if (nextNode) { renderNode(ev, nextNode, overlay); }
    else { overlay.remove(); game.paused = false; playNextFlashback(); } // show any reveals queued during this event
  };
}

function applyEffects(fx) {
  for (const k in fx) {
    if (k in game.resources) game.resources[k] += fx[k];
    else if (k === "grant")   game.items[fx.grant] = true;
    else if (k === "lose")    delete game.items[fx.lose];
    else if (k === "current") game.current = { ...fx.current };
    else if (k === "weather") { game.weather = fx.weather; game.weatherTurns = 3; }
  }
}

// ---------------------------------------------------------------------------
// Debris-anchored set-pieces (kept from before — the opening crate).
// ---------------------------------------------------------------------------
const SETPIECES = {
  cargoCrate: {
    title: "A floating cargo crate",
    body: "A weather-beaten crate bobs against the raft. The lid is jammed.",
    choices: [
      { label: "Pry it open", effects: { food: +30, water: +15, raft: -10 },
        memory: "The stencil reads 'RELIEF MANIFEST — 04'. You were aboard something that never arrived.",
        outcome: "Ration tins and a water pouch — and that stencilled word, snagging at your memory.",
        risk: { chance: 0.2, effects: { health: -10, raft: -10 },
          outcome: "The lid gives all at once and the crate's edge gashes your arm as it scrapes the raft." } },
      { label: "Leave it (stay safe)", effects: { sanity: -5 },
        outcome: "You let it drift past. Probably nothing. Probably." },
    ],
  },
};

function checkForEvents() {
  for (const d of debris) {
    if (d.seen || !d.event) continue;
    if (Math.hypot(d.x - game.raft.x, d.y - game.raft.y) < 75) {
      d.seen = true; triggerEncounter(SETPIECES[d.event]); return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// FLASHBACK QUEUE — cinematic modals (intro, memory reveals, deductions, the
// ending). Queued so a reveal triggered DURING an event waits until the event
// modal closes, instead of stacking on top of it.
// ---------------------------------------------------------------------------
function queueFlashback(lines) {
  game.flashQueue.push(lines);
  if (!game.paused) playNextFlashback();
}

function playNextFlashback() {
  if (game.paused || !game.flashQueue.length) return;
  const lines = game.flashQueue.shift();
  game.paused = true;
  const overlay = document.createElement("div");
  overlay.className = "overlay flashback";
  overlay.innerHTML = `<div class="modal">${lines.map((l) => `<p>${l}</p>`).join("")}` +
    `<div class="choices"><button>…</button></div></div>`;
  document.body.appendChild(overlay);
  overlay.querySelector("button").onclick = () => {
    overlay.remove();
    game.paused = false;
    if (game.won) updateUI(); else playNextFlashback(); // chain any queued reveals
  };
}

// ---- Memory & identity: recovering fragments slowly reveals who you are ----
function addMemory(text) {            // a meaningful fragment — counts toward identity
  game.memories.push(text);
  game.recall++;
  renderMemories();
  advanceIdentity();
}
function recordFragment(text) {       // record without advancing identity (no recursion)
  game.memories.push(text);
  renderMemories();
}

function advanceIdentity() {
  if (!game.persona) return;
  const p = game.persona;
  if (game.identityStage < 1 && game.recall >= 2) {
    game.identityStage = 1;
    game.skills[p.skill.id] = true; // memory becomes ABILITY — knowledge as power
    recordFragment(p.reveal[0]);
    queueFlashback(["Something surfaces from before the water…", p.reveal[0],
      `SKILL RECOVERED — ${p.skill.name}: ${p.skill.desc}`]);
    updateUI();
  } else if (game.identityStage < 2 && game.recall >= 4) {
    game.identityStage = 2;
    recordFragment(p.reveal[1]);
    queueFlashback(["The fog tears further…", p.reveal[1],
      "Now you know what you seek. Read the sea — the cold, the warmth, the lanes — and find which way it lies."]);
    tryDeduce(); // you may already have sensed where it is
    updateUI();
  }
}

// Reading a sign (birds, whales, seaweed) is a deduction step: once you know
// WHAT you seek, the wildlife tells you WHERE it lies.
function addClue() {
  if (!game.persona || game.identityStage < 2) return;
  const keyMap = { north: "n", south: "s", east: "e", west: "w" };
  game.sensed[keyMap[game.persona.guide.dirName]] = true;
  tryDeduce();
}

// Skill effects modify a choice's outcome without touching the source data.
function applySkillsToEffects(choice, result) {
  const fx = { ...(result.effects || {}) };
  if (game.skills.medicine && typeof fx.health === "number" && fx.health < 0)
    fx.health = Math.round(fx.health / 2);                       // Field Medicine
  if (choice.tag === "fish" && game.skills.fishing && typeof fx.food === "number" && fx.food > 0)
    fx.food = Math.round(fx.food * 1.5);                          // Seasoned Fisher
  return fx;
}

// ===========================================================================
// UI
// ===========================================================================
const BAR_COLORS = { health: "#e05a5a", food: "#caa46a", water: "#4aa3e0", raft: "#a08060", sanity: "#b07ad0" };

function buildBars() {
  const root = document.getElementById("bars");
  root.innerHTML = "";
  for (const key in game.resources) {
    const wrap = document.createElement("div");
    wrap.className = "bar-wrap";
    wrap.innerHTML =
      `<div class="bar-label"><span>${key}</span><span id="val-${key}"></span></div>` +
      `<div class="bar-track"><div class="bar-fill" id="bar-${key}"></div></div>`;
    root.appendChild(wrap);
  }
}

function updateUI() {
  const dayEl = document.getElementById("day");
  if (!game.alive) dayEl.textContent = `Day ${game.day} — lost at sea.`;
  else if (game.won) dayEl.textContent = `Day ${game.day} — you made it.`;
  else dayEl.textContent = `Day ${game.day}`;
  for (const key in game.resources) {
    const v = game.resources[key];
    const bar = document.getElementById(`bar-${key}`);
    bar.style.width = v + "%"; bar.style.background = BAR_COLORS[key];
    document.getElementById(`val-${key}`).textContent = Math.round(v);
  }
  const w = { clear: "Clear skies", sun: "☀ Scorching sun", waves: "≈ High waves" }[game.weather];
  const mind = { lucid: "Lucid", frayed: "Frayed", breaking: "Breaking" }[sanityTier()];
  const statusEl = document.getElementById("status");
  statusEl.textContent =
    `${w} · Mind: ${mind}` + (game.current && game.current.turns > 0 ? "  ·  current pulling you" : "");
  statusEl.style.color = { lucid: "#9fb4c6", frayed: "#d9b36a", breaking: "#e88" }[sanityTier()];

  // The objective line is now a DEDUCTION readout — it sharpens as you learn.
  const obj = document.getElementById("objective");
  if (game.won) obj.textContent = "✓ You made it home.";
  else if (!game.alive) obj.textContent = "✕ Lost at sea.";
  else if (game.bearingKnown) {
    const pct = Math.max(0, Math.min(100, Math.round(believedProgress() * 100)));
    obj.textContent = game.believedReliable
      ? `▲ Make for the ${game.believedDir.dirName.toUpperCase()} · ${pct}% there`
      : `▲ You're sure it's ${game.believedDir.dirName.toUpperCase()} · ${pct}% — but your mind is breaking…`;
  } else if (game.identityStage >= 2) {
    obj.textContent = `You seek ${game.persona.guide.place}. But which way? Read the sea.`;
  } else if (game.identityStage >= 1) {
    obj.textContent = `You were ${game.persona.article}. Where were you going? Remember more.`;
  } else {
    obj.textContent = "Who are you? Where were you going? Survive, and remember.";
  }

  renderSkills();
}

function renderSkills() {
  const el = document.getElementById("skills");
  if (!el) return;
  const owned = Object.keys(game.skills);
  if (!owned.length) { el.innerHTML = ""; return; }
  const meta = { medicine: PERSONAS[0].skill, fishing: PERSONAS[1].skill, navigation: PERSONAS[2].skill };
  el.innerHTML = "<div class='mem-title'>Skills</div>" +
    owned.map((k) => `<div class="item">✦ ${meta[k]?.name || k}<span>${meta[k]?.desc || ""}</span></div>`).join("");
}

function renderMemories() {
  const el = document.getElementById("memories");
  if (!game.memories.length) { el.innerHTML = ""; return; }
  el.innerHTML = "<div class='mem-title'>Fragments</div>" +
    game.memories.map((m) => `<div class="mem">“${m}”</div>`).join("");
}

function renderInventory() {
  const el = document.getElementById("inventory");
  const owned = Object.keys(game.items);
  if (!owned.length) { el.innerHTML = ""; return; }
  el.innerHTML = "<div class='mem-title'>Items</div>" +
    owned.map((k) => `<div class="item">▪ ${ITEM_INFO[k]?.name || k}<span>${ITEM_INFO[k]?.note || ""}</span></div>`).join("");
}

function setLog(text) { document.getElementById("log").textContent = text; }

// ===========================================================================
// INPUT
// ===========================================================================
canvas.addEventListener("click", (e) => {
  if (game.paused) return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left - CX, my = e.clientY - rect.top - CY;
  const len = Math.hypot(mx, my) || 1;
  game.heading = { dx: mx / len, dy: my / len };
});
document.getElementById("advance").addEventListener("click", advanceTurn);
window.addEventListener("keydown", (e) => { if (e.code === "Space") { e.preventDefault(); advanceTurn(); } });

// A tiny deterministic-ish RNG wrapper so randomness lives in one place
// (easy to seed later for reproducible playtests).
function rng() { return Math.random(); }

// ===========================================================================
// BOOT
// ===========================================================================
// At load we draw the world and bring up the menu, but DON'T start a run yet.
// game.paused is true, so input stays inert behind the menu overlay.
buildBars();
updateUI();
renderInventory();
requestAnimationFrame(frame);

// Begin an actual run. Called when the player chooses New Game. Picks the hidden
// persona (which decides your skill AND which way home lies), lifts the pause,
// then plays the intro flashback — which re-pauses itself until dismissed.
function startGame() {
  // Each run you ARE someone — chosen at random, and hidden from you.
  game.persona = PERSONAS[Math.floor(Math.random() * PERSONAS.length)];
  game.paused = false;

  // The intro plants amnesia and a goal — but NOT a direction. You must deduce it.
  queueFlashback([
    "You don't know your name. You don't know how you came to be here.",
    "Only the raft, the empty sea, and the certainty that you were going somewhere — that someone is waiting.",
    "Stay alive. The more you survive, the more you'll remember: who you are, and which way is home.",
    "Watch the water. The sea itself will tell you the way, if you learn to read it.",
  ]);
}

// ---- Menu wiring ----------------------------------------------------------
document.getElementById("new-game").addEventListener("click", () => {
  document.getElementById("menu").remove();
  startGame();
});
document.getElementById("how-to").addEventListener("click", () => {
  const body = document.getElementById("how-to-body");
  body.hidden = !body.hidden;
});

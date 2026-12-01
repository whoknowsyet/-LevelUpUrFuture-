"use strict";

const stage = document.querySelector("#stage");
const canvas = document.querySelector("#world");
const ctx = canvas.getContext("2d");
const ui = Object.fromEntries([
  "coins", "discoveries", "topic-labels", "intro", "toast", "toast-title", "toast-description", "toast-tile",
  "discovery", "discovery-icon", "discovery-title", "discovery-points", "continue-discovery",
  "caught", "caught-title", "continue-caught",
  "start", "audio", "restart", "details", "details-title",
  "workshop-name", "workshop-description", "result", "topics", "event-facts",
  "registration", "registration-link", "registration-qr", "dialog-action", "close-details"
].map(id => [id, document.getElementById(id)]));

const HEIGHT = 360;
const GROUND = 317;
const WORLD_WIDTH = 2560;
const GOAL = 2462;
const FRAME = 1000 / 60;
const BUG_START = 363;
const BUG_END = 1150;
const BUG_BITE_FRAMES = 24;
const PALETTE = {
  outline: "#21233a", cloud: "#fffdf3", cloudShadow: "#cde9fc",
  soil: "#a24631", mortar: "#602d30", grass: "#49ae4b",
  gold: "#ffbe51", butter: "#fff29a", orange: "#de802e", pink: "#f875ae"
};

const ground = [[0, 838], [890, 1582], [1630, WORLD_WIDTH]]
  .map(([start, end]) => ({ x: start, y: GROUND, w: end - start, h: HEIGHT - GROUND, kind: "ground" }));
const platforms = [
  [398, 273, 48, "pipe"], [480, 278, 82], [721, 257, 65], [940, 277, 81],
  [1119, 273, 52, "pipe"], [1240, 280, 89], [1329, 259, 74],
  [1475, 258, 68], [1696, 281, 42, "pipe"], [1910, 273, 86],
  [1996, 256, 66], [2220, 266, 51, "pipe"], [2317, 275, 65]
].map(([x, y, w, kind]) => ({ x, y, w, kind: kind || "ledge", h: kind ? GROUND - y : 18 }));
const blockLayout = [
  [244, 231, "brick"], [272, 231, "topic", 0], [300, 231, "coin"],
  [590, 220, "topic", 1], [618, 220, "brick"], [646, 220, "coin"],
  [1026, 231, "brick"], [1054, 231, "coin"],
  [1760, 229, "brick"], [1788, 229, "topic", 2], [1816, 229, "brick"],
  [2100, 222, "coin"], [2128, 222, "brick"]
];
const coinLayout = [
  [152, 285], [180, 285], [362, 279], [512, 249], [543, 249],
  [739, 230], [770, 230], [920, 274], [981, 250], [1205, 273],
  [1365, 230], [1511, 230], [1949, 244], [2339, 245]
];
const totalCoins = coinLayout.length + blockLayout.filter(block => block[2] === "coin").length;
const farHills = [[-82, 133], [123, 106], [309, 155], [569, 118], [742, 135], [1001, 104], [1231, 145]];
const foregroundHills = [[-66, 111], [264, 77], [589, 105], [822, 85], [1120, 97], [1380, 95]];
const clouds = [
  [-37, 91, 2.05], [132, 56, 1.1], [304, 112, .86], [504, 76, 1.25],
  [619, 47, 2.12], [880, 106, 1.24], [1060, 61, 1.55], [1220, 129, 1.07]
];
const bugSprites = ["bug", "bug-chomp"].map(name => {
  const sprite = new Image();
  sprite.src = `assets/${name}.png`;
  return sprite;
});
const bugJokes = [
  "خطأ 404: الأميرة غير موجودة!",
  "غريبة… كان يشتغل عندي!",
  "جرّبتي تطفّينه وتشغّلينه؟",
  "المرة الجاية اضغطي Ctrl + S قبل ما يلقاكِ الـBug!"
];

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

let viewWidth = 735;
let camera = 0;
let frame = 0;
let player, blocks, coins, particles, collected, discoveries, checkpoint, mode, toastEnd;
let bug;
let topicLabels;
let catches = 0;
let characterName = "";
const earnedRoles = new Set();
let audioContext;
let muted = false;
try { muted = localStorage.getItem("workshop-muted") === "true"; } catch {}
const keys = new Set();
const pointers = new Map();
const directionKeys = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "jump", KeyW: "jump", Space: "jump"
};

function reset(nextMode = "intro") {
  mode = nextMode;
  frame = 0;
  camera = 0;
  checkpoint = 83;
  collected = 0;
  earnedRoles.clear();
  discoveries = new Set();
  blocks = blockLayout.map(([x, y, kind, topic]) => ({ x, y, kind, topic, w: 28, h: 28, used: false, bump: 0 }));
  topicLabels = blocks.filter(block => block.kind === "topic").map(block => {
    const label = document.createElement("span");
    label.className = "topic-label";
    label.textContent = workshop.topics[block.topic].name;
    label.style.top = `${100 * (block.y - 10) / HEIGHT}%`;
    return { label, center: block.x + block.w / 2 };
  });
  ui["topic-labels"].replaceChildren(...topicLabels.map(({ label }) => label));
  coins = coinLayout.map(([x, y]) => ({ x, y, taken: false }));
  particles = [];
  bug = { phase: "waiting", x: 0, speed: 0, facing: 1, frames: 0 };
  player = { x: checkpoint, y: GROUND - 39, w: 19, h: 39, vx: 0, vy: 0, grounded: true, coyote: 6, jumpBuffer: 0, facing: 1 };
  clearInput();
  updateHUD();
  ui.toast.hidden = true;
  ui.intro.hidden = mode !== "intro";
}

function updateHUD() {
  ui.coins.textContent = `${collected} / ${totalCoins}${earnedRoles.size ? " + " + earnedRoles.size*3 : ""}`;
  ui.discoveries.textContent = `${discoveries.size} / ${workshop.topics.length}`;
}

function setMuted() {
  ui.audio.setAttribute("aria-pressed", String(!muted));
  ui.audio.querySelector("span").textContent = muted ? "صامت" : "الصوت";
  ui.audio.setAttribute("aria-label", muted ? "تشغيل الصوت" : "كتم الصوت");
}

function wakeAudio() {
  if (muted) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    audioContext ||= new Audio();
    if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
  } catch {}
}

const effects = {
  jump: [[260, .00, .11, 520]],
  bump: [[195, .00, .08, 85]],
  coin: [[730, .00, .08, 960], [1090, .065, .13, 1260]],
  discovery: [[450, .00, .10, 550], [660, .08, .11, 760], [880, .16, .16, 990]],
  bug: [[175, .00, .14, 290], [260, .13, .14, 180]],
  chomp: [[430, .00, .10, 138], [172, .10, .17, 78]],
  win: [[520, .00, .14, 520], [660, .13, .14, 660], [790, .26, .14, 790], [1040, .39, .27, 1040]]
};
function playSound(name) {
  if (muted || audioContext?.state !== "running") return;
  const now = audioContext.currentTime;
  for (const [from, delay, duration, to] of effects[name]) {
    const tone = audioContext.createOscillator();
    const volume = audioContext.createGain();
    const time = now + delay;
    tone.type = "triangle";
    tone.frequency.setValueAtTime(from, time);
    tone.frequency.exponentialRampToValueAtTime(to, time + duration);
    volume.gain.setValueAtTime(.001, time);
    volume.gain.linearRampToValueAtTime(.13, time + .012);
    volume.gain.exponentialRampToValueAtTime(.001, time + duration);
    tone.connect(volume).connect(audioContext.destination);
    tone.start(time);
    tone.stop(time + duration);
  }
}

function startGame() {
  if (!characterName) return;
  wakeAudio();
  reset("play");
  stage.focus({ preventScroll: true });
}

function clearInput() {
  keys.clear();
  pointers.clear();
  for (const button of document.querySelectorAll("[data-input]")) button.classList.remove("held");
  if (player) player.jumpBuffer = 0;
}

function down(action) {
  return [...keys].some(key => directionKeys[key] === action)
    || [...pointers.values()].some(entry => entry.action === action);
}

function gamePaused() {
  return ui.details.open || ui.discovery.open || ui.caught.open || roleRoom.open;
}

function pressJump() {
  player.jumpBuffer = 8;
}

document.addEventListener("keydown", event => {
  const action = directionKeys[event.code];
  if (!action || gamePaused() || bug.phase === "gulp" || event.altKey || event.metaKey || event.ctrlKey) return;
  if (mode === "intro") {
    if (!characterName || event.code !== "Space" || event.target.closest("button, a, input, select, textarea")) return;
    startGame();
  }
  if (mode !== "play" || (event.code === "Space" && event.target.closest("button:focus-visible, a:focus-visible"))) return;
  event.preventDefault();
  if (action === "jump" && !keys.has(event.code)) pressJump();
  keys.add(event.code);
});
document.addEventListener("keyup", event => keys.delete(event.code));
window.addEventListener("blur", clearInput);
document.addEventListener("visibilitychange", () => { if (document.hidden) clearInput(); });

for (const button of document.querySelectorAll("[data-input]")) {
  button.addEventListener("pointerdown", event => {
    if (event.button !== 0 || gamePaused() || bug.phase === "gulp" || mode !== "play") return;
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { action: button.dataset.input, button });
    button.classList.add("held");
    if (button.dataset.input === "jump") pressJump();
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(name, event => {
      pointers.delete(event.pointerId);
      if (![...pointers.values()].some(entry => entry.button === button)) button.classList.remove("held");
    });
  }
}

ui.start.addEventListener("click", startGame);
ui.audio.addEventListener("click", () => {
  muted = !muted;
  try { localStorage.setItem("workshop-muted", String(muted)); } catch {}
  setMuted();
  if (!muted) wakeAudio();
  ui.audio.blur();
});
ui.restart.addEventListener("click", () => {
  if (mode === "intro") reset();
  else startGame();
  ui.restart.blur();
});

function fillDetails() {
  ui["details-title"].textContent = workshop.title;
  ui["workshop-name"].textContent = workshop.name;
  ui["workshop-description"].textContent = workshop.description;
  document.querySelector(".intro-description").textContent = workshop.description;
  for (const topic of workshop.topics) {
    const label = document.createElement("span");
    label.textContent = topic.name;
    ui.topics.append(label);
  }
  for (const [label, value] of [["المكان", workshop.venue], ["التاريخ", workshop.date], ["الوقت", workshop.time]]) {
    const item = document.createElement("div");
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = value || "يُضاف لاحقًا";
    item.append(term, detail);
    ui["event-facts"].append(item);
  }
  const questionsLink = document.querySelector("#questions-link");
  if (workshop.questionsUrl) {
    questionsLink.href = workshop.questionsUrl;
    questionsLink.hidden = false;
  }
  const link = ui["registration-link"];
  const qr = ui["registration-qr"];
  if (workshop.registrationUrl) {
    try {
      const url = new URL(workshop.registrationUrl);
      if (["https:", "http:"].includes(url.protocol)) {
        link.href = url.href;
        link.hidden = false;
      }
    } catch {}
  }
  if (workshop.qrImage) {
    qr.src = workshop.qrImage;
    qr.hidden = false;
    qr.addEventListener("error", () => {
      qr.hidden = true;
      ui.registration.hidden = link.hidden;
    }, { once: true });
  }
  ui.registration.hidden = link.hidden && qr.hidden;
}

function openDiscovery(topic) {
  clearInput();
  ui["discovery-title"].textContent = topic.name;
  ui["discovery-icon"].src = topic.icon;
  const items = topic.points.map(([title, body]) => {
    const item = document.createElement("li");
    if (!body) {
      item.textContent = title;
      return item;
    }
    const name = document.createElement("strong");
    name.textContent = title;
    item.append(name, ` — ${body}`);
    return item;
  });
  ui["discovery-points"].replaceChildren(...items);
  document.querySelector("#choose-role").hidden = topic !== workshop.topics[2];
  document.querySelector("#role-prompt").hidden = topic !== workshop.topics[2];
  ui.discovery.showModal();
  ui.discovery.scrollTop = 0;
  ui["continue-discovery"].focus({ preventScroll: true });
}

ui["continue-discovery"].addEventListener("click", () => ui.discovery.close());
ui.discovery.addEventListener("close", () => stage.focus({ preventScroll: true }));

function openCaughtCard() {
  ui["caught-title"].textContent = bugJokes[catches % bugJokes.length];
  catches++;
  ui.caught.showModal();
  ui["continue-caught"].focus({ preventScroll: true });
}

ui["continue-caught"].addEventListener("click", () => ui.caught.close());
ui.caught.addEventListener("close", () => {
  bug.phase = "spent";
  respawn(Math.max(checkpoint, BUG_START - 52));
  clearInput();
  stage.focus({ preventScroll: true });
});

function showCompletion() {
  clearInput();
  ui.result.textContent = `أحسنتِ ${characterName}! · العملات ${collected} من ${totalCoins} · مكافآت الأدوار ${earnedRoles.size*3} · الاكتشافات ${discoveries.size} من ${workshop.topics.length}`;
  ui.details.showModal();
  ui["dialog-action"].focus({ preventScroll: true });
}

ui["close-details"].addEventListener("click", () => ui.details.close());
ui["dialog-action"].addEventListener("click", () => ui.details.close("replay"));
ui.details.addEventListener("close", () => {
  const replay = ui.details.returnValue === "replay";
  ui.details.returnValue = "";
  if (replay) startGame();
  else ui.restart.focus({ preventScroll: true });
});

function clamp(value, min, max) { return Math.max(min, Math.min(value, max)); }
function rect(x, y, width, height, color) {
  ctx.fillStyle = color;
  const left = Math.round(x);
  const top = Math.round(y);
  ctx.fillRect(left, top, Math.round(x + width) - left, Math.round(y + height) - top);
}
function overlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function burst(x, y, colors, count = 9, force = 1.5) {
  if (reducedMotion) count = Math.min(count, 3);
  for (let i = 0; i < count; i++) {
    particles.push({
      x, y, vx: (Math.random() - .5) * force * 3,
      vy: -.5 - Math.random() * force * 2, life: 16 + Math.random() * 19,
      color: colors[i % colors.length], size: 2 + Math.floor(Math.random() * 4)
    });
  }
}

function respawn(x = checkpoint) {
  Object.assign(player, { x, y: GROUND - player.h, vx: 0, vy: 0, grounded: true, coyote: 6, jumpBuffer: 0 });
  camera = clamp(x - viewWidth * .35, 0, Math.max(0, WORLD_WIDTH - viewWidth));
}

function showMessage(title, description, tile = "?", duration = 260) {
  ui["toast-title"].textContent = title;
  ui["toast-description"].textContent = description;
  ui["toast-tile"].textContent = tile;
  ui.toast.hidden = false;
  toastEnd = frame + duration;
}

function hitBlock(block) {
  block.bump = 12;
  burst(block.x + 14, block.y + 24, ["#ffd276", "#fff1ae", "#ef8a4a"], 6, 1.2);
  if (block.used || block.kind === "brick") {
    playSound("bump");
    return;
  }
  block.used = true;
  if (block.kind === "topic") {
    const topic = workshop.topics[block.topic];
    discoveries.add(block.topic);
    updateHUD();
    openDiscovery(topic);
    playSound("discovery");
    return;
  }
  const x = block.x + 14;
  const y = block.y + 4;
  const landingY = block.x === 646 ? 278 : GROUND - 29;
  coins.push({ x, y, taken: false, pop: { x, y, endX: x + 22, endY: landingY, age: 0 } });
  playSound("bump");
}

function bugY() {
  return GROUND - 52 + (reducedMotion || bug.phase === "gulp" ? 0 : Math.sin(frame / 7) * 3);
}

function updateBug() {
  const center = player.x + player.w / 2;
  if (bug.phase === "waiting") {
    if (center < BUG_START || center >= BUG_END) return;
    Object.assign(bug, { phase: "alert", x: center - 85, frames: 38 });
    showMessage("الـBug وراكِ!", "اركضي أو اقفزي فوقه.", "!", 120);
    burst(bug.x, bugY() + 23, ["#a45be3", "#ff8ec7", "#c8fa81"], 10, 1.6);
    playSound("bug");
    return;
  }
  if (bug.phase === "alert") {
    if (--bug.frames === 0) Object.assign(bug, { phase: "chasing", frames: 630 });
    return;
  }
  if (bug.phase !== "chasing") return;
  if (center >= BUG_END || --bug.frames === 0) {
    bug.phase = "spent";
    burst(bug.x, bugY() + 24, ["#b478f2", "#ffa4cf", "#ccfa81"], 11, 1.7);
    return;
  }

  const distance = center - bug.x;
  bug.facing = Math.sign(distance) || bug.facing;
  const chaseSpeed = Math.abs(distance) > 128 ? 4.15 : 3.24;
  bug.speed += (chaseSpeed - bug.speed) * .16;
  bug.x = clamp(bug.x + bug.facing * Math.min(bug.speed, Math.abs(distance)), 23, WORLD_WIDTH - 23);
  if (!overlap(player, { x: bug.x - 15, y: bugY() + 13, w: 30, h: 30 })) return;

  Object.assign(bug, { phase: "gulp", frames: BUG_BITE_FRAMES });
  clearInput();
  player.vx = 0;
  player.vy = 0;
  ui.toast.hidden = true;
  burst(bug.x, bugY() + 23, ["#ffb0d5", "#fff1a6", "#b788f5"], 16, 2.3);
  playSound("chomp");
}

function step() {
  frame++;
  for (const block of blocks) if (block.bump > 0) block.bump--;
  for (const particle of particles) {
    particle.x += particle.vx;
    particle.y += particle.vy;
    particle.vy += .16;
    particle.life--;
  }
  particles = particles.filter(particle => particle.life > 0);

  if (mode !== "play") return;
  if (bug.phase === "gulp") {
    if (bug.frames > 0 && --bug.frames === 0) openCaughtCard();
    return;
  }
  if (!ui.toast.hidden && frame >= toastEnd) ui.toast.hidden = true;
  const p = player;
  const left = down("left");
  const right = down("right");
  const move = Number(right) - Number(left);
  p.vx += (move * 3.75 - p.vx) * (move ? .32 : .44);
  if (Math.abs(p.vx) < .03) p.vx = 0;
  if (move) p.facing = move;

  p.coyote = p.grounded ? 6 : Math.max(p.coyote - 1, 0);
  if (p.jumpBuffer > 0) {
    if (p.coyote > 0) {
      p.vy = -9.55;
      p.grounded = false;
      p.coyote = 0;
      p.jumpBuffer = 0;
      burst(p.x + p.w / 2, p.y + p.h, ["#fff6da", "#c9edff", "#7eb0ee"], 7);
      playSound("jump");
    } else p.jumpBuffer--;
  }

  const solid = [...ground, ...platforms, ...blocks];
  p.x = clamp(p.x + p.vx, 0, WORLD_WIDTH - p.w);
  for (const item of solid) {
    if (!overlap(p, item)) continue;
    if (p.vx > 0) p.x = item.x - p.w;
    if (p.vx < 0) p.x = item.x + item.w;
    p.vx = 0;
  }
  p.vy = Math.min(11, p.vy + .43);
  p.y += p.vy;
  p.grounded = false;
  const contact = solid.filter(item => overlap(p, item));
  if (contact.length) {
    if (p.vy > 0) {
      p.y = Math.min(...contact.map(item => item.y)) - p.h;
      p.grounded = true;
    } else if (p.vy < 0) {
      const center = p.x + p.w / 2;
      const ceiling = Math.max(...contact.map(item => item.y + item.h));
      const block = contact
        .filter(item => blocks.includes(item) && item.y + item.h === ceiling)
        .sort((a, b) => Math.abs(a.x + a.w / 2 - center) - Math.abs(b.x + b.w / 2 - center))[0];
      p.y = ceiling;
      if (block) hitBlock(block);
    }
    p.vy = 0;
  }

  if (p.y > HEIGHT + 34) {
    if (bug.phase === "alert" || bug.phase === "chasing") bug.phase = "spent";
    respawn();
    showMessage("حاولي مرة أخرى", "اقفزي قبل حافة الأرض. عملاتك واكتشافاتك معكِ.", "!");
  }

  if (p.grounded) {
    if (p.x >= 896 && p.x < 1080) checkpoint = Math.max(checkpoint, 902);
    if (p.x >= 1635 && p.x < 1820) checkpoint = Math.max(checkpoint, 1643);
  }

  for (const coin of coins) {
    if (coin.taken) continue;
    if (coin.pop) {
      const pop = coin.pop;
      const progress = ++pop.age / 42;
      coin.x = pop.x + (pop.endX - pop.x) * progress;
      coin.y = pop.y + (pop.endY - pop.y) * progress - Math.sin(Math.PI * progress) * 62;
      if (progress >= 1) coin.pop = null;
      if (progress < .47) continue;
    }
    const y = coinY(coin);
    if (!overlap(p, { x: coin.x - 8, y: y - 9, w: 16, h: 18 })) continue;
    coin.taken = true;
    collected++;
    burst(coin.x, y, ["#fff6ae", "#ffcc55", "#ffab69"], 12, 1.8);
    updateHUD();
    playSound("coin");
  }

  const targetCamera = clamp(p.x - viewWidth * .36, 0, Math.max(0, WORLD_WIDTH - viewWidth));
  camera += (targetCamera - camera) * .12;
  if (!gamePaused()) updateBug();
  if (p.x + p.w / 2 >= GOAL) {
    mode = "won";
    ui.toast.hidden = true;
    playSound("win");
    burst(GOAL, GROUND - 61, ["#f98aba", "#ffcb6e", "#fff3c5"], 26, 3);
    showCompletion();
  }
}

function pixelShape(rows, x, y, scale, colors) {
  for (let row = 0; row < rows.length; row++) {
    const pixels = rows[row];
    let start = 0;
    for (let end = 1; end <= pixels.length; end++) {
      if (pixels[end] === pixels[start]) continue;
      const color = colors[pixels[start]];
      if (color) rect(x + start * scale, y + row * scale, (end - start) * scale, scale, color);
      start = end;
    }
  }
}

const playerSprite = [
  ".......oo..oo.......",
  "......oyyooyyo......",
  "......oyyyyyyo......",
  ".....ohyyttyyho.....",
  ".....oooooooooo.....",
  "....ohhhhhhhhhho....",
  "...ohHhhhHHhhhhho...",
  "...ohHHsHHHsshhho...",
  "...ohHssssssssHho...",
  "...ohsssoossssoho...",
  "...ohsssoossssoho...",
  "...ohsEssssssEsho...",
  "..oHhsssllsssshHo...",
  "..oHhHsssssssHhho...",
  "..ohhhoossoohhho....",
  "...oohoppophhho.....",
  "....ooppttppoo......",
  "....opwpTTpwpo......",
  "...owWoPppPoWwo.....",
  "...oWwoPPPPowWo.....",
  "...ooopPPPPpooo.....",
  ".....oppppppo.......",
  "....opPPPPPppo......",
  "...opPPwwoPPppo.....",
  "...opPwwwwPPppo.....",
  "..opPwwwwwwPPppo....",
  "..opPPwwwwwPPPpo....",
  "..opPPPPPPPppppo....",
  "..oooooooooooooo...."
];
const princessColors = {
  o: "#2c2037", h: "#59394d", H: "#8d5360", y: "#ffbc51", t: "#fff19c",
  T: "#43c7ce", s: "#ffe2bb", E: "#ed9783", l: "#b66171",
  p: "#c03877", P: "#f273ac", w: "#ffa7d2", W: "#fff0e2"
};
const characterPalettes = {
  hair: [ ["أسود", "#29242b", "#514650"], ["أحمر", "#8e3020", "#d65b38"], ["بني", "#593522", "#98633e"], ["أشقر", "#b98a36", "#f4d37b"] ],
  skin: [ ["فاتحة جدًا", "#ffe2bb", "#ed9783", "#b66171"], ["فاتحة", "#f4c9a1", "#d88d70", "#a65b59"], ["قمحية فاتحة", "#dfae80", "#b97555", "#874b42"], ["قمحية", "#bc865e", "#99543e", "#713d36"], ["سمراء", "#905d40", "#74412f", "#542b29"], ["داكنة", "#613d2d", "#4c2b23", "#351c20"] ],
  dress: [ ["وردي", "#f273ac", "#c03877", "#ffa7d2"], ["أزرق", "#5198ed", "#2458b0", "#a4d3ff"], ["بنفسجي", "#a477e6", "#663bb2", "#d7b5ff"], ["أخضر", "#54bb78", "#247a4b", "#a2edb4"], ["أحمر", "#e95b60", "#a62d3d", "#ffa6a4"], ["أصفر", "#f3c34c", "#b58024", "#fff09c"] ]
};
function previewCharacter() {
  const c = document.querySelector('#character-preview').getContext('2d');
  c.clearRect(0,0,84,120);
  playerSprite.forEach((row,y)=>[...row].forEach((key,x)=>{if(princessColors[key]) {c.fillStyle=princessColors[key];c.fillRect(2+x*4,2+y*4,4,4);}}));
}
function initCharacter() {
  const labels={hair:'لون الشعر',skin:'لون البشرة',dress:'لون الفستان'};
  for(const [type, choices] of Object.entries(characterPalettes)) {
    const group=document.querySelector('#'+type+'-options');
    const label=document.createElement('span'); label.className='color-label'; label.textContent=labels[type]; group.append(label);
    choices.forEach(([name,a,b,c],i)=>{
      const button=document.createElement('button'); button.type='button'; button.className='color-choice'; button.style.setProperty('--swatch',a); button.setAttribute('aria-label',name); button.title=name; button.setAttribute('aria-pressed','false');
      button.addEventListener('click',()=>{
        if(type==='hair') Object.assign(princessColors,{h:a,H:b});
        if(type==='skin') Object.assign(princessColors,{s:a,E:b,l:c});
        if(type==='dress') Object.assign(princessColors,{P:a,p:b,w:c});
        group.querySelectorAll('button').forEach(el=>el.setAttribute('aria-pressed',String(el===button))); previewCharacter();
      }); group.append(button); if(i===0) button.click();
    });
  }
  const input=document.querySelector('#character-name');
  document.querySelector('#confirm-character').addEventListener('click',()=>{
    if(!input.value.trim()){input.setCustomValidity('اكتبي اسمك أولًا');input.reportValidity();return;}
    characterName=input.value.trim();
    document.querySelector('.intro-description').textContent=`أهلًا ${characterName}! 👋 مستعدة لحضور ورش تعرّفك على عالم مجالات الحاسب؟`;
    document.querySelector('#customizer').hidden=true;
    document.querySelector('#intro-instructions').hidden=false;
    ui.start.focus({preventScroll:true});
  });
  input.addEventListener('input',()=>input.setCustomValidity(''));
  input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();document.querySelector('#confirm-character').click();}});
}
function drawNameTag(context, x, y, left, right) {
  if (!characterName) return;
  context.save();
  context.font = 'bold 15px Arial, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.direction = 'inherit';
  const maxText = Math.min(200, right - left - 20);
  const width = Math.min(context.measureText(characterName).width, maxText) + 14;
  x = Math.max(left + width / 2 + 2, Math.min(right - width / 2 - 2, x));
  y = Math.max(12, y);
  context.fillStyle = '#25182e';
  context.fillRect(x - width / 2, y - 11, width, 22);
  context.strokeStyle = '#ffce65';
  context.lineWidth = 1.5;
  context.strokeRect(x - width / 2, y - 11, width, 22);
  context.fillStyle = '#fff7e8';
  context.fillText(characterName, x, y, maxText);
  context.restore();
}
function drawPlayer() {
  const gulp = bug.phase === "gulp";
  const biteProgress = (BUG_BITE_FRAMES - bug.frames) / 10;
  if (gulp && biteProgress >= 1) return;
  const p = player;
  const walking = p.grounded && Math.abs(p.vx) > .4;
  const stride = walking ? (Math.floor(frame / 6) % 2 ? 2 : -2) : 0;
  const airborne = !p.grounded && mode !== "intro";
  const lift = walking && stride > 0 ? 1 : 0;
  const x = Math.round(p.x + p.w / 2);
  const y = Math.round(p.y + p.h - 46 - lift);
  ctx.save();
  if (gulp) {
    ctx.translate(x + (bug.x - x) * biteProgress, y + (bugY() + 26 - y) * biteProgress);
    ctx.scale(1 - biteProgress, 1 - biteProgress);
  } else ctx.translate(x, y);
  ctx.scale(p.facing, 1);
  pixelShape(playerSprite, -15, 0, 1.5, princessColors);
  rect(-9 + stride, 43 - Number(airborne) * 2, 8, 4, PALETTE.outline);
  rect(2 - stride, 43 - Number(airborne) * 4, 8, 4, PALETTE.outline);
  rect(-7 + stride, 43 - Number(airborne) * 2, 5, 2, princessColors.P);
  rect(4 - stride, 43 - Number(airborne) * 4, 5, 2, princessColors.P);
  ctx.restore();
}

// The bonus room never modifies the main-world player, coins or discoveries.
const roleRoom = document.querySelector("#role-room");
const roleCanvas = document.querySelector("#role-scene");
const rc = roleCanvas.getContext("2d");
const roleTitle = document.querySelector("#role-title");
const roleQuestion = document.querySelector("#role-question");
const roleOptions = document.querySelector("#role-options");
const roleFeedback = document.querySelector("#role-feedback");
const roleReturn = document.querySelector("#role-return");
const roleAgain = document.querySelector("#role-again");
const roleProgress = document.querySelector("#role-progress");
function updateRoleProgress(){roleProgress.textContent=`أكملتِ ${earnedRoles.size} من ${roles.length} أدوار`+(earnedRoles.size===roles.length?" · 🏆 وسام مستكشفة المستقبل":"");}
const roles = ["مطوّرة برمجيات","عالمة بيانات","مهندسة ذكاء اصطناعي","مختصة أمن سيبراني","رائدة أعمال تقنية","مهندسة حاسب"];

function miniGame(i){
 roleOptions.replaceChildren(); roleFeedback.textContent="";
 const el=(tag,text,parent=roleOptions)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
 const btn=(text,fn,parent=roleOptions)=>{const b=el("button",text,parent);b.type="button";b.onclick=fn;return b;};
 const done=(msg)=>{roleFeedback.textContent="أحسنتِ! "+msg; if(!earnedRoles.has(i)){earnedRoles.add(i);roleFeedback.textContent+=" • +٣ عملات إضافية";updateHUD();} roleOptions.querySelectorAll("button,input").forEach(b=>b.disabled=true);updateRoleProgress();roleAgain.hidden=false;playSound("discovery");};
 const row=()=>{const r=el("div","");r.className="mini-row";return r;};
 if(i===0){
 roleQuestion.textContent="برمجي الروبوت ليصل إلى النجمة. رتّبي الأوامر ثم شغّلي الكود.";
 const board=el("div","");board.className="mini-board";const seq=el("p", "الأوامر: —");let commands=[],pos=0,busy=false;
 const paint=()=>{board.replaceChildren();for(let j=0;j<9;j++)el("span",j===pos?"🤖":j===8?"⭐":j===4?"🧱":"·",board);};paint();
 const r=row();for(const [label,d] of [["→",1],["↓",3],["←",-1],["↑",-3]])btn(label,()=>{if(!busy&&commands.length<8){commands.push([label,d]);seq.textContent="الأوامر: "+commands.map(x=>x[0]).join(" ");}},r);
 btn("مسح الأوامر",()=>{if(!busy){commands=[];pos=0;paint();seq.textContent="الأوامر: —";}});
 btn("تشغيل الكود",async()=>{if(busy)return;busy=true;pos=0;paint();const v=roomVersion;for(const [,d] of commands){await new Promise(r=>setTimeout(r,300));if(v!==roomVersion)return;const n=pos+d;if(n<0||n>8||n===4||(Math.abs(d)===1&&Math.floor(n/3)!==Math.floor(pos/3))){roleFeedback.textContent="اصطدم الروبوت! عدّلي الأوامر.";busy=false;return;}pos=n;paint();}busy=false;if(pos===8)done("وصل الروبوت بفضل الكود الذي كتبته!");else roleFeedback.textContent="لم يصل بعد، أضيفي أوامر.";});
 }else if(i===1){
 roleQuestion.textContent="حلّلي مبيعات المتجر واختاري منتجين للاستثمار فيهما.";const values=[8,3,10,5];let selected=new Set();const chart=el("div","");chart.className="mini-chart";["كتب","أقلام","حقائب","دفاتر"].forEach((n,j)=>{const b=btn(n+" • "+values[j],()=>{if(selected.has(j))selected.delete(j);else if(selected.size<2)selected.add(j);b.classList.toggle("chosen",selected.has(j));},chart);b.style.setProperty("--bar",values[j]*10+"%");});btn("استثمري",()=>{if(selected.size!==2){roleFeedback.textContent="اختاري منتجين.";return;}const profit=[...selected].reduce((a,j)=>a+values[j]*5,0);if(profit===90)done("حققتِ ٩٠ ريالًا من الأرباح الافتراضية!");else roleFeedback.textContent="الأرباح "+profit+" ريالًا. ابحثي عن أعلى مبيعات.";});
 }else if(i===2){
 roleQuestion.textContent="صنّفي أمثلة التدريب، ثم اختبري النموذج الذكي.";const examples=["🐱","🐶","🐈","🐕"];let labels=[],k=0;const card=el("div",examples[0]);card.className="mini-animal";const r=row();const classify=(label)=>{labels.push(label);k++;card.textContent=examples[k]||"✓";if(k===4){r.hidden=true;train.disabled=false;}};btn("قطة",()=>classify("قطة"),r);btn("كلب",()=>classify("كلب"),r);const train=btn("تدريب النموذج",()=>{const correct=labels.filter((x,j)=>x===(j%2?"كلب":"قطة")).length;card.textContent="🐈‍⬛ ← "+labels[2];if(correct===4)done("نجح التصنيف! هذه محاكاة مبسطة تعتمد على الأمثلة المصنفة.");else{roleFeedback.textContent="بعض أمثلة التدريب خاطئة؛ أعيدي التصنيف.";labels=[];k=0;card.textContent=examples[0];r.hidden=false;train.disabled=true;}});train.disabled=true;
 }else if(i===3){
 roleQuestion.textContent="احمي صندوق البريد: احظري الرسائل المشبوهة واتركي الآمنة.";const messages=[["دعم مجهول • أرسلي كلمة مرورك",true],["معلمتك • موعد تسليم الواجب",false],["جائزة مجانية • رابط مجهول يطلب بياناتك",true],["زميلتك • اجتماع الفريق غدًا",false]];let blocked=new Set();messages.forEach(([m],j)=>{const b=btn("✉️ "+m,()=>{if(blocked.has(j))blocked.delete(j);else blocked.add(j);b.classList.toggle("chosen",blocked.has(j));b.textContent=(blocked.has(j)?"🚫 ":"✉️ ")+m;});});btn("فحص الحماية",()=>{if(messages.every((m,j)=>blocked.has(j)===m[1]))done("حميتِ البريد من الرسائل الاحتيالية!");else roleFeedback.textContent="راجعي الرسائل المحظورة؛ انتبهي لطلبات البيانات والروابط المجهولة.";});
 }else if(i===4){
 roleQuestion.textContent="لديك ١٠٠ وحدة ميزانية. وزّعيها لإطلاق تطبيقك.";const fields=["التطوير","التصميم","التسويق"].map(n=>{const l=el("label",n+" ");const input=el("input","",l);input.type="number";input.min=0;input.max=100;input.value=0;return input;});btn("إطلاق التطبيق 🚀",()=>{const v=fields.map(x=>Number(x.value));if(v.some(x=>!Number.isInteger(x)||x<0||x>100)||v.reduce((a,b)=>a+b,0)!==100){roleFeedback.textContent="وزّعي ١٠٠ وحدة بالضبط.";return;}if(v[0]>=40&&v[1]>=20&&v[2]>=20)done("انطلق التطبيق! ميزانية متوازنة في هذه المحاكاة.");else roleFeedback.textContent="التطبيق يحتاج تطويرًا (٤٠ على الأقل) وتصميمًا وتسويقًا (٢٠ لكل منهما).";});
 }else{
 roleQuestion.textContent="أصلحي الروبوت: اختاري قطعة ثم مكانها المناسب.";const parts=["🔋 البطارية","🧠 المعالج","👁️ المستشعر","⚙️ المحرك"];const slots=["التحكم","الحركة","الطاقة","استشعار العوائق"];const mapping=[1,3,0,2];let selected=-1,placed={};const r=row();const ps=parts.map((p,j)=>btn(p,()=>{selected=j;ps.forEach((b,k)=>b.classList.toggle("chosen",k===j));},r));const sr=row();slots.forEach((s,j)=>{const b=btn(s,()=>{if(selected<0)return;if(mapping[j]!==selected){roleFeedback.textContent="هذه القطعة لا تناسب هذا المكان.";return;}placed[j]=selected;b.textContent=s+" ✓ "+parts[selected];ps[selected].disabled=true;selected=-1;roleFeedback.textContent="قطعة في مكانها الصحيح!";},sr);});btn("تشغيل الروبوت",()=>{if(Object.keys(placed).length===4){const robot=el("div","🤖 ➜ ⭐");robot.className="mini-animal";done("الروبوت يعمل ويتجاوز العائق!");}else roleFeedback.textContent="ركّبي القطع الأربع أولًا.";});
 }
}
let roomVersion = 0;
function roomDraw(progress, underground) {
  rc.fillStyle = underground ? "#242044" : "#9cdbf4"; rc.fillRect(0,0,320,110);
  rc.fillStyle = underground ? "#47365e" : "#a24631"; rc.fillRect(0,90,320,20);
  for(let x=0;x<320;x+=20){rc.fillStyle=underground?"#655079":"#49ae4b";rc.fillRect(x,90,18,5);}
  const y = underground ? 43 : 5 + progress*65;
  rc.save(); rc.beginPath(); rc.rect(0,0,320, underground?90:61); rc.clip();
  playerSprite.forEach((row,j)=>[...row].forEach((c,i)=>{if(princessColors[c]){rc.fillStyle=princessColors[c];rc.fillRect(145+i*1.5,y+j*1.5,1.5,1.5);}})); rc.restore();
  if(!underground){rc.fillStyle="#164c35";rc.fillRect(136,60,48,50);rc.fillStyle="#36ad52";rc.fillRect(140,64,40,46);rc.fillStyle="#75df72";rc.fillRect(145,64,8,46);rc.fillStyle="#164c35";rc.fillRect(130,57,60,12);rc.fillStyle="#49c85d";rc.fillRect(133,59,54,7);}
  else {rc.fillStyle="#ffce65";for(const x of [42,265]){rc.fillRect(x,30,9,14);rc.fillStyle="#ffec9b";rc.fillRect(x+2,32,5,8);rc.fillStyle="#ffce65";} drawNameTag(rc,160,y-15,0,320);}
}
function roomButtons(items, action){roleOptions.replaceChildren();items.forEach((label,i)=>{const b=document.createElement("button");b.type="button";b.textContent=label;b.addEventListener("click",()=>action(i));roleOptions.append(b);});}
function enterRole(i){
 roleAgain.hidden=true; const role=roles[i], version=++roomVersion; roleTitle.textContent=role;roleQuestion.textContent="ننزل إلى التحدّي…";roleOptions.replaceChildren();roleFeedback.textContent="";roleReturn.disabled=true;
 const start=performance.now();function descend(now){if(version!==roomVersion||!roleRoom.open)return;const t=reducedMotion?1:Math.min(1,(now-start)/750);roomDraw(t,false);if(t<1){requestAnimationFrame(descend);return;}roomDraw(0,true);roleReturn.disabled=false;roleAgain.hidden=false;miniGame(i);}requestAnimationFrame(descend);
}
function showRoleMenu(){
 ++roomVersion; roleAgain.hidden=true; roleTitle.textContent="أي دور تتخيّلين نفسك فيه؟";
 roleQuestion.textContent="اختاري دورًا وانزلي بالأنبوب الأخضر إلى تحدّيك!";roleFeedback.textContent="";roleReturn.disabled=false;
 updateRoleProgress();roomDraw(0,false);roomButtons(roles.map((r,i)=>earnedRoles.has(i)?"✅ "+r:r),enterRole);
}
document.querySelector("#choose-role").addEventListener("click",()=>{clearInput();showRoleMenu();ui.discovery.close();roleRoom.showModal();});
roleAgain.addEventListener("click",showRoleMenu);
roleReturn.addEventListener("click",()=>{const version=++roomVersion;roleAgain.hidden=true;roleReturn.disabled=true;roleOptions.replaceChildren();roleQuestion.textContent="نرجع إلى المرحلة…";const start=performance.now();function rise(now){if(version!==roomVersion||!roleRoom.open)return;const t=reducedMotion?1:Math.min(1,(now-start)/650);roomDraw(1-t,false);if(t<1)requestAnimationFrame(rise);else roleRoom.close();}requestAnimationFrame(rise);});
roleRoom.addEventListener("close",()=>{roomVersion++;clearInput();stage.focus({preventScroll:true});});

function drawCloud(x, y, size) {
  const rows = [
    "..................CCCCCCCCCC..............",
    "...............CCCCCCCCCCCCCCCC...........",
    "..........CCCCCCCCCCCCCCCCCCCCCCCC........",
    ".......CCCCCCCCCCCCCCCCCCCCCCCCCCCCC......",
    "....CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC...",
    "..CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC.",
    "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
    "CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
    "..SSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSS..",
    "......SSSSSSSSSSSSSSSSSSSSSSSSSSSSSS......"
  ];
  pixelShape(rows, x, y, size * 2, { C: PALETTE.cloud, S: PALETTE.cloudShadow });
}

function drawHill(x, bottom, width, height, back) {
  const size = back ? 6 : 5;
  const rows = Math.ceil(height / size);
  for (let row = 0; row < rows; row++) {
    const inset = Math.round((rows - row - 1) * width / rows / 2 / size) * size;
    const y = bottom - (rows - row) * size;
    const rowWidth = width - 2 * inset;
    if (rowWidth < size) continue;
    rect(x + inset, y, rowWidth, size, back ? "#67bba6" : "#245c46");
    if (row > 0 && rowWidth >= 2 * size) {
      rect(x + inset + size, y, rowWidth - 2 * size, size, back ? "#87d1ad" : "#58b83d");
      if (!back && rowWidth >= 5 * size) rect(x + inset + 2 * size, y, size * 2, size, row % 5 < 3 ? "#7acd44" : "#61c340");
    }
  }
  if (!back) {
    rect(x + width * .33, bottom - height * .38, 6, 5, "#379d46");
    rect(x + width * .61, bottom - height * .2, 9, 5, "#379d46");
    rect(x + width * .51, bottom - height * .65, 5, 5, "#79cb43");
  }
}

function drawBug() {
  if (bug.phase === "waiting" || bug.phase === "spent") return;
  if (bug.x + 34 < camera || bug.x - 34 > camera + viewWidth) return;
  const gulp = bug.phase === "gulp";
  const chomping = gulp ? bug.frames >= 12 : bug.phase === "chasing" && frame % 22 < 7;
  const sprite = bugSprites[Number(chomping)];
  const y = Math.round(bugY());
  ctx.save();
  ctx.translate(Math.round(bug.x), y);
  ctx.scale(bug.facing, 1);
  if (sprite.complete && sprite.naturalWidth) ctx.drawImage(sprite, -26, 0, 52, 48);
  ctx.restore();
  if (bug.phase === "alert") {
    rect(bug.x - 6, y - 17, 12, 14, "#271935");
    rect(bug.x - 4, y - 15, 8, 10, "#ffce70");
    rect(bug.x - 1, y - 14, 2, 4, "#4b2045");
    rect(bug.x - 1, y - 8, 2, 2, "#4b2045");
  }
}

function drawSky() {
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND + 15);
  sky.addColorStop(0, "#5785eb");
  sky.addColorStop(.6, "#75acf3");
  sky.addColorStop(1, "#a9d7fa");
  rect(0, 0, viewWidth, HEIGHT, sky);
  for (let row = 0; row < 14; row++) {
    for (let col = 0; col < viewWidth / 25; col++) {
      const y = 13 + row * 22;
      const x = col * 27 + (row % 2) * 10;
      if ((row * 7 + col * 13) % 9 === 0) rect(x, y, 2, 2, "#e6f4ff53");
    }
  }
  for (const [x, y, size] of clouds) drawCloud(x - camera * .21, y, size);
  for (const [x, width] of farHills) drawHill(x - camera * .36, GROUND + 5, width, width * .65, true);
  for (const [x, width] of foregroundHills) drawHill(x - camera * .55, GROUND + 2, width * 1.32, width * .52, false);
  rect(0, GROUND + 1, viewWidth, HEIGHT - GROUND, "#466da4");
}

function drawBricks(x, y, width, height, ledge = false) {
  const size = 17;
  rect(x, y, width, height, PALETTE.mortar);
  for (let row = 0; row < Math.ceil(height / 12); row++) {
    const stagger = (row % 2) * -8;
    const first = stagger + size * Math.max(0, Math.floor((camera - x - stagger) / size));
    const last = Math.min(width, camera + viewWidth - x + size);
    for (let offset = first; offset < last; offset += size) {
      const left = Math.max(0, offset + 1);
      const brickWidth = Math.min(width, offset + size - 1) - left;
      const brickHeight = Math.min(11, height - row * 12);
      if (brickWidth < 2 || brickHeight < 1) continue;
      const variant = (Math.floor((x + offset) / 17) + row * 3) % 4;
      rect(x + left, y + row * 12, brickWidth, brickHeight, ["#c36543", "#d4754a", "#bc573b", "#cb6740"][(variant + 4) % 4]);
      rect(x + left, y + row * 12, brickWidth, 1, "#e88653");
      if (brickHeight > 4) rect(x + left, y + row * 12 + brickHeight - 2, brickWidth, 2, PALETTE.soil);
    }
  }
  rect(x, y, width, ledge ? 4 : 3, "#24583c");
  rect(x + 1, y + 2, width - 2, ledge ? 3 : 4, "#63c84a");
  const firstGrass = 7 + 19 * Math.max(0, Math.floor((camera - x - 7) / 19));
  const lastGrass = Math.min(width - 5, camera + viewWidth - x);
  for (let offset = firstGrass; offset < lastGrass; offset += 19) rect(x + offset, y + 5, 6, 2, "#388c44");
}

function drawPipe({ x, y, w, h }) {
  const bodyX = x + 5;
  const bodyW = w - 10;
  rect(bodyX, y + 7, bodyW, h - 7, "#183e32");
  rect(bodyX + 3, y + 9, bodyW - 6, h - 9, "#389841");
  rect(bodyX + 5, y + 9, 8, h - 9, "#79c64b");
  rect(x + w - 14, y + 9, 5, h - 9, "#27723c");
  rect(x, y, w, 13, "#193b31");
  rect(x + 3, y + 3, w - 6, 7, "#53af48");
  rect(x + 3, y + 3, w - 6, 2, "#94db58");
  rect(x + 7, y + 4, 8, 5, "#82cc50");
}

const question = ["11110", "10011", "00011", "00110", "01100", "00000", "01100"];
const diamond = ["00100", "01110", "11111", "01110", "00100"];
function drawBlock(block) {
  const { x, w, h } = block;
  const y = block.y - (block.bump ? Math.sin(block.bump / 12 * Math.PI) * 5 : 0);
  rect(x, y, w, h, "#2e2639");
  if (block.kind === "brick") {
    rect(x + 2, y + 2, w - 4, h - 4, "#c15a45");
    rect(x + 2, y + 2, w - 4, 2, "#ef9470");
    rect(x + 2, y + 12, w - 4, 2, "#763743");
    rect(x + 2, y + 22, w - 4, 2, "#763743");
    rect(x + 11, y + 4, 2, 8, "#763743");
    rect(x + 17, y + 14, 2, 8, "#763743");
    return;
  }
  const topic = block.kind === "topic";
  rect(x + 2, y + 2, w - 4, h - 4, block.used ? "#ab827d" : topic ? "#ffad55" : "#ffd066");
  rect(x + 2, y + 2, w - 4, 2, block.used ? "#c49d88" : "#ffef9a");
  rect(x + 2, y + h - 5, w - 4, 3, block.used ? "#805966" : "#dc713e");
  for (const dx of [4, w - 6]) {
    rect(x + dx, y + 5, 2, 2, "#713c47");
    rect(x + dx, y + h - 7, 2, 2, "#713c47");
  }
  if (!block.used) pixelShape(topic ? question : diamond, x + 8, y + (topic ? 6 : 8), 2, { 1: "#42314b" });
}

function coinY(coin) {
  return coin.y + (reducedMotion ? 0 : Math.sin(frame / 14 + coin.x) * 1.8);
}

function drawCoin(coin) {
  const y = coinY(coin);
  const squeeze = reducedMotion ? 0 : Math.floor((Math.sin(frame / 10 + coin.x / 23) + 1) * 1.5);
  const x = coin.x - 6 + squeeze;
  const w = 12 - squeeze * 2;
  rect(x + 2, y - 10, w - 4, 20, "#985431");
  rect(x, y - 7, w, 14, "#ad642b");
  rect(x + 2, y - 8, w - 4, 16, "#ffda65");
  rect(x + 1, y - 6, w - 2, 12, "#ffbe42");
  rect(x + 3, y - 6, 2, 11, "#fff29a");
  if (w > 8) rect(x + w - 4, y - 5, 2, 11, "#ed9238");
}

function drawSign(x, y, type) {
  rect(x + 22, y + 17, 5, GROUND - y - 17, "#72403d");
  rect(x, y, 47, 22, "#3f2a38");
  rect(x + 2, y + 2, 43, 18, "#da874d");
  rect(x + 2, y + 2, 43, 2, "#ffc076");
  if (type === "arrow") {
    pixelShape(["0000100", "0000110", "1111111", "1111111", "0000110", "0000100"], x + 13, y + 5, 2, { 1: "#643b43" });
  } else {
    ctx.fillStyle = "#48283e";
    ctx.font = "bold 10px Tahoma, Arial";
    ctx.textAlign = "center";
    ctx.fillText("النهاية", x + 23, y + 15);
  }
}
function drawFinish() {
  rect(GOAL + 23, 186, 5, GROUND - 186, "#454870");
  rect(GOAL + 23, 187, 2, GROUND - 187, "#fff2cd");
  rect(GOAL + 21, 182, 9, 8, "#ffbe51");
  rect(GOAL + 26, 193, 56, 38, "#492c48");
  rect(GOAL + 28, 195, 52, 34, "#f687b5");
  for (let row = 0; row < 4; row++) {
    for (let col = row % 2; col < 6; col += 2) rect(GOAL + 29 + col * 8, 197 + row * 7, 8, 7, "#ffe8c5");
  }
  drawSign(GOAL - 63, GROUND - 31, "finish");
}

function resize() {
  viewWidth = Math.max(200, Math.round(stage.clientWidth / Math.max(1, stage.clientHeight) * HEIGHT));
  canvas.width = viewWidth;
  canvas.height = HEIGHT;
  ctx.imageSmoothingEnabled = false;
  camera = mode === "intro" ? 0 : clamp(player.x - viewWidth * .36, 0, Math.max(0, WORLD_WIDTH - viewWidth));
}

function draw() {
  const cameraX = Math.round(camera);
  for (const { label, center } of topicLabels) {
    const screenX = center - cameraX;
    label.hidden = screenX < 0 || screenX > viewWidth;
    if (!label.hidden) label.style.left = `${100 * screenX / viewWidth}%`;
  }
  drawSky();
  ctx.save();
  ctx.translate(-cameraX, 0);
  for (const land of ground) drawBricks(land.x, land.y, land.w, land.h);
  for (const item of platforms) {
    if (item.x + item.w < camera || item.x > camera + viewWidth) continue;
    if (item.kind === "pipe") drawPipe(item);
    else drawBricks(item.x, item.y, item.w, item.h, true);
  }
  drawSign(110, GROUND - 34, "arrow");
  for (const block of blocks) if (block.x + block.w >= camera && block.x <= camera + viewWidth) drawBlock(block);
  for (const coin of coins) if (!coin.taken && coin.x >= camera - 10 && coin.x <= camera + viewWidth + 10) drawCoin(coin);
  if (GOAL + 85 >= camera && GOAL - 68 <= camera + viewWidth) drawFinish();
  for (const { x, y, size, color } of particles) rect(x, y, size, size, color);
  drawPlayer();
  drawBug();
  if (bug.phase !== "gulp") drawNameTag(ctx, Math.round(player.x + player.w / 2), Math.round(player.y + player.h - 63), cameraX, cameraX + viewWidth);
  ctx.restore();
}

let last = 0;
let elapsed = 0;
function animate(now) {
  elapsed += last ? Math.min(100, now - last) : 0;
  last = now;
  while (elapsed >= FRAME) {
    if (!gamePaused()) step();
    elapsed -= FRAME;
  }
  draw();
  requestAnimationFrame(animate);
}

fillDetails();
initCharacter();
setMuted();
reset();
new ResizeObserver(resize).observe(stage);
resize();
requestAnimationFrame(animate);

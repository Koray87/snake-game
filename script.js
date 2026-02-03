const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const scoreEl = document.getElementById("score");
const levelEl = document.getElementById("level");
const highScoreEl = document.getElementById("high-score");

const GRID_SIZE = 20;
const CELL_SIZE = Math.floor(canvas.width / GRID_SIZE);
const BASE_TICK_MS = 120;
const SPEED_STEP_MS = 8;
const SPEED_POINTS_STEP = 5;
const MIN_TICK_MS = 60;
const HIGH_SCORE_KEY = "snakeHighScore";
const MUSIC_PREF_KEY = "snakeMusicEnabled";
const COMBO_WINDOW_MS = 800;
const SPECIAL_FOOD_POINTS = 3;
const SPECIAL_FOOD_LIFETIME_MS = 3500;
const SPECIAL_FOOD_CHANCE = 0.2;
const DEATH_ANIM_MS = 700;
const LEVEL_POINTS_STEP = 10;
const LEVEL_SPEED_STEP_MS = 4;
const TRAIL_LIFETIME_MS = 180;
let audioCtx = null;
let bgmTimer = null;
let menuMusicButton = null;

const COLORS = {
  bg: "#000",
  snake: "#19c37d",
  snakeHead: "#4effa1",
  food: "#ff3b30",
  text: "#ffffff",
  overlay: "rgba(0, 0, 0, 0.6)",
};

function createRng(seed) {
  if (typeof seed !== "number") return Math.random;
  let t = seed >>> 0;
  return function rng() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function isOpposite(a, b) {
  return a.x + b.x === 0 && a.y + b.y === 0;
}

function inBounds(pos) {
  return pos.x >= 0 && pos.x < GRID_SIZE && pos.y >= 0 && pos.y < GRID_SIZE;
}

function positionsEqual(a, b) {
  return a.x === b.x && a.y === b.y;
}

function placeFood(snake, rng, blocked = []) {
  const open = [];
  for (let y = 0; y < GRID_SIZE; y += 1) {
    for (let x = 0; x < GRID_SIZE; x += 1) {
      if (
        !snake.some((p) => p.x === x && p.y === y) &&
        !blocked.some((p) => p && p.x === x && p.y === y)
      ) {
        open.push({ x, y });
      }
    }
  }
  if (open.length === 0) return null;
  const idx = Math.floor(rng() * open.length);
  return open[idx];
}

function playEatSound() {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    playTone(880, 0.06, 0.08, "square");
  } catch (err) {
    // Ignore audio errors (autoplay policies, unsupported contexts).
  }
}

function playTone(freq, gainValue, duration, type = "sine") {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.value = gainValue;
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function startBackgroundMusic() {
  try {
    if (!state || !state.musicEnabled) return;
    if (bgmTimer) return;
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    const notes = [262, 330, 392, 330, 294, 349, 440, 349];
    let idx = 0;
    bgmTimer = setInterval(() => {
      if (!audioCtx) return;
      playTone(notes[idx % notes.length], 0.02, 0.12, "triangle");
      idx += 1;
    }, 220);
  } catch (err) {
    // Ignore audio errors.
  }
}

function stopBackgroundMusic() {
  if (bgmTimer) {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }
}

function playGameOverSound() {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    playTone(220, 0.08, 0.12, "sawtooth");
    playTone(140, 0.08, 0.18, "sawtooth");
  } catch (err) {
    // Ignore audio errors (autoplay policies, unsupported contexts).
  }
}

function playMenuSound() {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    playTone(600, 0.04, 0.06, "triangle");
  } catch (err) {
    // Ignore audio errors (autoplay policies, unsupported contexts).
  }
}

function createInitialState(rng = Math.random, highScore = 0) {
  const startX = Math.floor(GRID_SIZE / 2) - 1;
  const startY = Math.floor(GRID_SIZE / 2);
  const snake = [
    { x: startX + 2, y: startY },
    { x: startX + 1, y: startY },
    { x: startX, y: startY },
  ];
  const food = placeFood(snake, rng);
  return {
    snake,
    dir: { x: 1, y: 0 },
    nextDir: { x: 1, y: 0 },
    food,
    specialFood: null,
    score: 0,
    highScore,
    comboCount: 0,
    lastEatAt: null,
    gameOver: false,
    gameOverAt: null,
    finalScore: null,
    deathPieces: null,
    paused: false,
    started: false,
    wallCollision: true,
    musicEnabled: loadMusicPref(),
    rng,
  };
}

function stepState(state) {
  if (state.gameOver || state.paused || !state.started) return state;

  const dir = state.nextDir;
  const head = state.snake[0];
  let newHead = { x: head.x + dir.x, y: head.y + dir.y };

  const now = performance.now();
  let specialFood = state.specialFood;
  if (specialFood && now >= specialFood.expiresAt) {
    specialFood = null;
  }

  if (state.wallCollision) {
    if (!inBounds(newHead)) {
      playGameOverSound();
      return {
        ...state,
        gameOver: true,
        gameOverAt: performance.now(),
        finalScore: state.score,
        deathPieces: createDeathPieces(state.snake, state.rng),
      };
    }
  } else {
    newHead = {
      x: (newHead.x + GRID_SIZE) % GRID_SIZE,
      y: (newHead.y + GRID_SIZE) % GRID_SIZE,
    };
  }

  const hitSelf = state.snake.some((p) => positionsEqual(p, newHead));
  if (hitSelf) {
    playGameOverSound();
    return {
      ...state,
      gameOver: true,
      gameOverAt: performance.now(),
      finalScore: state.score,
      deathPieces: createDeathPieces(state.snake, state.rng),
    };
  }

  const ateFood = state.food && positionsEqual(newHead, state.food);
  const ateSpecial = specialFood && positionsEqual(newHead, specialFood);
  const nextSnake = [newHead, ...state.snake];
  if (!ateFood && !ateSpecial) {
    nextSnake.pop();
  }

  const nextFood = ateFood
    ? placeFood(nextSnake, state.rng, specialFood ? [specialFood] : [])
    : state.food;
  let nextScore = state.score;
  let nextCombo = state.comboCount;
  let nextLastEatAt = state.lastEatAt;
  if (ateFood || ateSpecial) {
    const inWindow = state.lastEatAt !== null && now - state.lastEatAt <= COMBO_WINDOW_MS;
    nextCombo = inWindow ? state.comboCount + 1 : 1;
    const comboBonus = Math.max(0, nextCombo - 1);
    const basePoints = ateSpecial ? SPECIAL_FOOD_POINTS : 1;
    nextScore = state.score + basePoints + comboBonus;
    nextLastEatAt = now;
  }
  const nextHigh = Math.max(state.highScore, nextScore);
  if (nextHigh !== state.highScore) {
    saveHighScore(nextHigh);
  }
  if (ateFood || ateSpecial) {
    playEatSound();
  }

  let nextSpecialFood = specialFood;
  if (ateSpecial) {
    nextSpecialFood = null;
  }
  if (ateFood && !nextSpecialFood && Math.random() < SPECIAL_FOOD_CHANCE) {
    const spawned = placeFood(nextSnake, state.rng, nextFood ? [nextFood] : []);
    if (spawned) {
      nextSpecialFood = {
        x: spawned.x,
        y: spawned.y,
        expiresAt: now + SPECIAL_FOOD_LIFETIME_MS,
      };
    }
  }

  return {
    ...state,
    snake: nextSnake,
    dir,
    nextDir: dir,
    food: nextFood,
    specialFood: nextSpecialFood,
    score: nextScore,
    highScore: nextHigh,
    comboCount: nextCombo,
    lastEatAt: nextLastEatAt,
    gameOver: nextFood === null ? true : state.gameOver,
    gameOverAt:
      nextFood === null ? performance.now() : state.gameOverAt,
    finalScore: nextFood === null ? nextScore : state.finalScore,
  };
}

function drawCell(x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
}

function drawGlowCell(x, y, color, glowColor) {
  ctx.save();
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = CELL_SIZE * 0.6;
  ctx.fillStyle = color;
  ctx.fillRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
  ctx.restore();
}

function createDeathPieces(snake, rng) {
  return snake.map((segment, idx) => {
    const angle = rng() * Math.PI * 2;
    const speed = 40 + rng() * 60;
    return {
      x: segment.x * CELL_SIZE,
      y: segment.y * CELL_SIZE,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      isHead: idx === 0,
    };
  });
}

function drawDeathPieces(pieces, elapsedMs) {
  const t = Math.min(1, elapsedMs / DEATH_ANIM_MS);
  const alpha = 1 - t;
  pieces.forEach((piece) => {
    const px = piece.x + piece.vx * (elapsedMs / 1000);
    const py = piece.y + piece.vy * (elapsedMs / 1000);
    ctx.fillStyle = piece.isHead ? `rgba(78, 255, 161, ${alpha})` : `rgba(25, 195, 125, ${alpha})`;
    ctx.fillRect(px, py, CELL_SIZE, CELL_SIZE);
  });
}

function drawSnakeHeadEyes(head, dir) {
  const cx = head.x * CELL_SIZE;
  const cy = head.y * CELL_SIZE;
  const eyeOffset = CELL_SIZE * 0.2;
  const eyeRadius = CELL_SIZE * 0.12;
  const pupilRadius = CELL_SIZE * 0.05;
  let ex1 = cx + CELL_SIZE * 0.35;
  let ey1 = cy + CELL_SIZE * 0.35;
  let ex2 = cx + CELL_SIZE * 0.65;
  let ey2 = cy + CELL_SIZE * 0.35;

  if (dir.y === 1) {
    ey1 = cy + CELL_SIZE * 0.6;
    ey2 = cy + CELL_SIZE * 0.6;
  } else if (dir.y === -1) {
    ey1 = cy + CELL_SIZE * 0.28;
    ey2 = cy + CELL_SIZE * 0.28;
  } else if (dir.x === 1) {
    ex1 = cx + CELL_SIZE * 0.6;
    ex2 = cx + CELL_SIZE * 0.6;
  } else if (dir.x === -1) {
    ex1 = cx + CELL_SIZE * 0.28;
    ex2 = cx + CELL_SIZE * 0.28;
  }

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(ex1, ey1, eyeRadius, 0, Math.PI * 2);
  ctx.arc(ex2, ey2, eyeRadius, 0, Math.PI * 2);
  ctx.fill();

  const pxOffsetX = dir.x * eyeOffset;
  const pxOffsetY = dir.y * eyeOffset;
  ctx.fillStyle = "#111111";
  ctx.beginPath();
  ctx.arc(ex1 + pxOffsetX, ey1 + pxOffsetY, pupilRadius, 0, Math.PI * 2);
  ctx.arc(ex2 + pxOffsetX, ey2 + pxOffsetY, pupilRadius, 0, Math.PI * 2);
  ctx.fill();
}

function drawGridBackground() {
  const level = getLevel(state.score);
  const tone = Math.min(level - 1, 10);
  const lightness = 4 + tone * 0.8;
  ctx.fillStyle = `hsl(140, 12%, ${lightness}%)`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
  ctx.lineWidth = 1;
  const t = performance.now() / 1000;
  const offsetX = (t * 4) % CELL_SIZE;
  const offsetY = (t * 2) % CELL_SIZE;
  for (let i = 1; i < GRID_SIZE; i += 1) {
    const posX = (i * CELL_SIZE + offsetX) % canvas.width;
    const posY = (i * CELL_SIZE + offsetY) % canvas.height;
    ctx.beginPath();
    ctx.moveTo(posX + 0.5, 0);
    ctx.lineTo(posX + 0.5, canvas.height);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, posY + 0.5);
    ctx.lineTo(canvas.width, posY + 0.5);
    ctx.stroke();
  }
}

function drawState(state) {
  drawGridBackground();

  if (state.started && !state.gameOver) {
    const now = performance.now();
    trail = trail.filter((t) => now - t.time <= TRAIL_LIFETIME_MS);
    trail.forEach((t) => {
      const alpha = 1 - (now - t.time) / TRAIL_LIFETIME_MS;
      ctx.fillStyle = `rgba(25, 195, 125, ${alpha * 0.35})`;
      ctx.fillRect(t.x * CELL_SIZE, t.y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
    });
  }

  if (state.food) {
    drawCell(state.food.x, state.food.y, COLORS.food);
  }
  if (state.specialFood) {
    drawGlowCell(state.specialFood.x, state.specialFood.y, "#3b82f6", "rgba(59, 130, 246, 0.7)");
  }

  if (state.gameOver && state.deathPieces) {
    const elapsed = Math.max(0, performance.now() - (state.gameOverAt || performance.now()));
    drawDeathPieces(state.deathPieces, elapsed);
  } else {
    state.snake.forEach((segment, idx) => {
      if (idx === 0) {
        drawGlowCell(segment.x, segment.y, COLORS.snakeHead, "rgba(78, 255, 161, 0.7)");
      } else {
        drawCell(segment.x, segment.y, COLORS.snake);
      }
    });
    if (state.snake.length > 0) {
      drawSnakeHeadEyes(state.snake[0], state.dir);
    }
  }

  if (!state.started || state.paused || state.gameOver) {
    let alpha = 0.6;
    if (state.gameOver) {
      const elapsed = Math.max(0, performance.now() - (state.gameOverAt || performance.now()));
      alpha = Math.min(0.6, (elapsed / 500) * 0.6);
    }
    ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.textAlign = "center";
    if (!state.started && !state.gameOver) {
      const panelWidth = 260;
      const panelHeight = 180;
      const px = (canvas.width - panelWidth) / 2;
      const py = (canvas.height - panelHeight) / 2;

      ctx.fillStyle = "rgba(10, 10, 10, 0.85)";
      ctx.fillRect(px, py, panelWidth, panelHeight);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
      ctx.strokeRect(px, py, panelWidth, panelHeight);

      ctx.fillStyle = COLORS.text;
      const pulse = 0.6 + Math.sin(performance.now() / 350) * 0.2;
      ctx.font = "22px Arial";
      ctx.shadowColor = "rgba(78, 255, 161, 0.6)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = `rgba(255, 255, 255, ${pulse})`;
      ctx.fillText("Snake", canvas.width / 2, py + 34);
      ctx.shadowBlur = 0;

      ctx.font = "12px Arial";
      ctx.fillStyle = "#c9c9c9";
      ctx.fillText("Press Space to Start", canvas.width / 2, py + 64);
      ctx.fillText(
        `Walls: ${state.wallCollision ? "On" : "Off"} (Left/Right)`,
        canvas.width / 2,
        py + 86
      );
      ctx.fillText("Move: Arrows or WASD", canvas.width / 2, py + 108);
      ctx.fillText("Pause: Space   Restart: R   Fullscreen: F", canvas.width / 2, py + 128);

      const buttonWidth = 160;
      const buttonHeight = 28;
      const bx = (canvas.width - buttonWidth) / 2;
      const by = py + 144;
      menuMusicButton = { x: bx, y: by, w: buttonWidth, h: buttonHeight };

      ctx.fillStyle = "rgba(30, 30, 30, 0.9)";
      ctx.fillRect(bx, by, buttonWidth, buttonHeight);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
      ctx.strokeRect(bx, by, buttonWidth, buttonHeight);
      ctx.fillStyle = "#c9c9c9";
      ctx.font = "12px Arial";
      ctx.fillText(
        `Music: ${state.musicEnabled ? "ON" : "OFF"}`,
        canvas.width / 2,
        by + 18
      );
    } else {
      menuMusicButton = null;
      ctx.fillStyle = COLORS.text;
      ctx.font = "24px Arial";
      ctx.fillText(
        state.gameOver ? "Game Over" : "Paused",
        canvas.width / 2,
        canvas.height / 2 - 10
      );
      ctx.font = "14px Arial";
      if (state.gameOver) {
        const elapsed = Math.max(0, performance.now() - (state.gameOverAt || performance.now()));
        const shownScore = Math.floor(
          Math.min(1, elapsed / 900) * (state.finalScore ?? state.score)
        );
        ctx.fillText(`Score: ${shownScore}`, canvas.width / 2, canvas.height / 2 + 10);
        ctx.fillText(
          "Press R to restart",
          canvas.width / 2,
          canvas.height / 2 + 30
        );
      } else {
      ctx.fillText(
        state.gameOver ? "Press R to restart" : "Press Space to resume",
        canvas.width / 2,
        canvas.height / 2 + 18
      );
      }
    }
    ctx.textAlign = "left";
  }
}

function updateScoreboard(state) {
  if (scoreEl) scoreEl.textContent = String(state.score);
  if (levelEl) levelEl.textContent = String(getLevel(state.score));
  if (highScoreEl) highScoreEl.textContent = String(state.highScore);
}

function loadHighScore() {
  const stored = Number(localStorage.getItem(HIGH_SCORE_KEY));
  return Number.isFinite(stored) ? stored : 0;
}

function loadMusicPref() {
  const stored = localStorage.getItem(MUSIC_PREF_KEY);
  if (stored === null) return false;
  return stored === "true";
}

function saveMusicPref(value) {
  localStorage.setItem(MUSIC_PREF_KEY, value ? "true" : "false");
}

function saveHighScore(value) {
  localStorage.setItem(HIGH_SCORE_KEY, String(value));
}

function getTickMs(score) {
  const steps = Math.floor(score / SPEED_POINTS_STEP);
  const level = getLevel(score);
  return Math.max(
    MIN_TICK_MS,
    BASE_TICK_MS - steps * SPEED_STEP_MS - (level - 1) * LEVEL_SPEED_STEP_MS
  );
}

function getLevel(score) {
  return Math.floor(score / LEVEL_POINTS_STEP) + 1;
}

let rng = createRng();
let state = createInitialState(rng, loadHighScore());
let lastTime = 0;
let accumulator = 0;
let trail = [];

function gameLoop(timestamp) {
  if (!lastTime) lastTime = timestamp;
  const delta = timestamp - lastTime;
  lastTime = timestamp;
  accumulator += delta;

  const tickMs = getTickMs(state.score);
  while (accumulator >= tickMs) {
    state = stepState(state);
    if (state.started && !state.gameOver) {
      const head = state.snake[0];
      if (head) {
        trail.push({ x: head.x, y: head.y, time: performance.now() });
      }
    }
    accumulator -= tickMs;
  }

  updateScoreboard(state);
  drawState(state);
  requestAnimationFrame(gameLoop);
}

function setDirection(next) {
  if (state.gameOver) return;
  if (isOpposite(state.dir, next)) return;
  state.nextDir = next;
}

function resetGame() {
  rng = createRng();
  state = {
    ...createInitialState(rng, state.highScore),
    wallCollision: state.wallCollision,
    musicEnabled: state.musicEnabled,
  };
  accumulator = 0;
  trail = [];
  updateScoreboard(state);
}

function toggleFullscreen() {
  const doc = document;
  if (!doc.fullscreenElement) {
    const target = canvas;
    if (target.requestFullscreen) {
      target.requestFullscreen();
    }
  } else if (doc.exitFullscreen) {
    doc.exitFullscreen();
  }
}

function togglePause() {
  if (state.gameOver) return;
  if (!state.started) {
    playMenuSound();
    if (state.musicEnabled) startBackgroundMusic();
    state = { ...state, started: true, paused: false };
    return;
  }
  state = { ...state, paused: !state.paused };
}

window.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  if (key && state.musicEnabled) startBackgroundMusic();
  if (!state.started && !state.gameOver) {
    if (key === "arrowleft" || key === "a") {
      playMenuSound();
      state = { ...state, wallCollision: false };
      return;
    }
    if (key === "arrowright" || key === "d") {
      playMenuSound();
      state = { ...state, wallCollision: true };
      return;
    }
  }
  if (key === "arrowup" || key === "w") setDirection({ x: 0, y: -1 });
  if (key === "arrowdown" || key === "s") setDirection({ x: 0, y: 1 });
  if (key === "arrowleft" || key === "a") setDirection({ x: -1, y: 0 });
  if (key === "arrowright" || key === "d") setDirection({ x: 1, y: 0 });
  if (key === "p" || key === " ") togglePause();
  if (key === "f") toggleFullscreen();
  if (key === "m") {
    const next = !state.musicEnabled;
    state = { ...state, musicEnabled: next };
    saveMusicPref(next);
    playMenuSound();
    if (next) startBackgroundMusic();
    else stopBackgroundMusic();
  }
  if (key === "r") resetGame();
});

canvas.addEventListener("click", (event) => {
  if (!menuMusicButton || state.started || state.gameOver) return;
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  if (
    x >= menuMusicButton.x &&
    x <= menuMusicButton.x + menuMusicButton.w &&
    y >= menuMusicButton.y &&
    y <= menuMusicButton.y + menuMusicButton.h
  ) {
    const next = !state.musicEnabled;
    state = { ...state, musicEnabled: next };
    saveMusicPref(next);
    playMenuSound();
    if (next) startBackgroundMusic();
    else stopBackgroundMusic();
  }
});

let touchStart = null;
canvas.addEventListener("touchstart", (event) => {
  if (event.touches.length !== 1) return;
  const touch = event.touches[0];
  touchStart = { x: touch.clientX, y: touch.clientY };
});

canvas.addEventListener("touchend", (event) => {
  if (!touchStart) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - touchStart.x;
  const dy = touch.clientY - touchStart.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.max(absX, absY) < 10) return;
  if (absX > absY) {
    setDirection({ x: dx > 0 ? 1 : -1, y: 0 });
  } else {
    setDirection({ x: 0, y: dy > 0 ? 1 : -1 });
  }
  touchStart = null;
});

function createTouchControls() {
  const container = document.createElement("div");
  container.id = "touch-controls";
  container.style.position = "fixed";
  container.style.left = "0";
  container.style.right = "0";
  container.style.bottom = "12px";
  container.style.display = "flex";
  container.style.justifyContent = "center";
  container.style.pointerEvents = "auto";
  container.style.zIndex = "10";

  const pad = document.createElement("div");
  pad.style.display = "grid";
  pad.style.gridTemplateColumns = "repeat(3, 56px)";
  pad.style.gridTemplateRows = "repeat(3, 56px)";
  pad.style.gap = "8px";
  pad.style.padding = "10px 14px";
  pad.style.background = "rgba(0, 0, 0, 0.45)";
  pad.style.border = "1px solid rgba(255, 255, 255, 0.12)";
  pad.style.borderRadius = "14px";
  pad.style.backdropFilter = "blur(4px)";

  const makeBtn = (label, onPress) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    btn.style.width = "56px";
    btn.style.height = "56px";
    btn.style.background = "#1b1b1b";
    btn.style.color = "#fff";
    btn.style.border = "1px solid #555";
    btn.style.borderRadius = "10px";
    btn.style.fontSize = "18px";
    btn.style.touchAction = "none";
    const handleStart = (event) => {
      event.preventDefault();
      onPress();
    };
    const handleEnd = (event) => {
      event.preventDefault();
    };
    btn.addEventListener("touchstart", handleStart, { passive: false });
    btn.addEventListener("touchend", handleEnd, { passive: false });
    btn.addEventListener("touchcancel", handleEnd, { passive: false });
    return btn;
  };

  const empty = document.createElement("div");

  pad.appendChild(empty.cloneNode());
  pad.appendChild(makeBtn("▲", () => setDirection({ x: 0, y: -1 })));
  pad.appendChild(empty.cloneNode());
  pad.appendChild(makeBtn("◀", () => setDirection({ x: -1, y: 0 })));
  pad.appendChild(makeBtn("▶", () => setDirection({ x: 1, y: 0 })));
  pad.appendChild(empty.cloneNode());
  pad.appendChild(makeBtn("▼", () => setDirection({ x: 0, y: 1 })));
  pad.appendChild(empty.cloneNode());

  const startBtn = document.createElement("button");
  startBtn.type = "button";
  startBtn.textContent = "Start";
  startBtn.style.marginRight = "12px";
  startBtn.style.height = "56px";
  startBtn.style.padding = "0 18px";
  startBtn.style.background = "#1b1b1b";
  startBtn.style.color = "#fff";
  startBtn.style.border = "1px solid #555";
  startBtn.style.borderRadius = "10px";
  startBtn.style.fontSize = "16px";
  startBtn.style.touchAction = "none";
  startBtn.addEventListener("touchstart", (event) => {
    event.preventDefault();
    togglePause();
  }, { passive: false });
  startBtn.addEventListener("touchend", (event) => {
    event.preventDefault();
  }, { passive: false });
  startBtn.addEventListener("touchcancel", (event) => {
    event.preventDefault();
  }, { passive: false });

  container.appendChild(startBtn);
  container.appendChild(pad);
  document.body.appendChild(container);
  return container;
}

function handleTouchControlsVisibility() {
  const isSmallScreen = window.matchMedia("(max-width: 900px)").matches;
  const hasTouch = "ontouchstart" in window;
  if (isSmallScreen && hasTouch) {
    if (!document.getElementById("touch-controls")) {
      createTouchControls();
    }
  } else {
    const existing = document.getElementById("touch-controls");
    if (existing) existing.remove();
  }
}

if ("ontouchstart" in window) {
  handleTouchControlsVisibility();
  window.addEventListener("resize", handleTouchControlsVisibility);
}

window.addEventListener(
  "touchmove",
  (event) => {
    if (state.started && !state.gameOver) event.preventDefault();
  },
  { passive: false }
);

canvas.addEventListener(
  "touchmove",
  (event) => {
    event.preventDefault();
  },
  { passive: false }
);

updateScoreboard(state);
requestAnimationFrame(gameLoop);

(() => {
  "use strict";

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score");
  const bestScoreEl = document.getElementById("best-score");
  const levelEl = document.getElementById("level");
  const pauseBtn = document.getElementById("pause-btn");

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlaySubtitle = document.getElementById("overlay-subtitle");
  const overlayStats = document.getElementById("overlay-stats");
  const startBtn = document.getElementById("start-btn");

  const STORAGE_KEY = "neon_dodger_best_score";
  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const MAX_LEVEL = 5;
  const LEVEL_DURATION = 15; // seconds per level

  const STATES = Object.freeze({
    START: "start",
    PLAYING: "playing",
    LEVEL_COMPLETE: "level_complete",
    WIN: "win",
    LOSE: "lose",
  });

  const state = {
    mode: STATES.START,
    paused: false,
    score: 0,
    bestScore: Number(localStorage.getItem(STORAGE_KEY) || 0),
    level: 1,
    levelTimer: 0,
    elapsed: 0,
    spawnTimer: 0,
    orbTimer: 0,
    lastTime: 0,
    pointerActive: false,
    keys: {
      left: false,
      right: false,
    },
    player: {
      x: WIDTH / 2,
      y: HEIGHT - 54,
      width: 44,
      height: 18,
      speed: 360,
    },
    hazards: [],
    orbs: [],
    particles: [],
  };

  bestScoreEl.textContent = String(state.bestScore);

  function resetGame() {
    state.score = 0;
    state.level = 1;
    state.levelTimer = 0;
    state.elapsed = 0;
    state.paused = false;
    state.spawnTimer = 0;
    state.orbTimer = 1.2;
    state.hazards = [];
    state.orbs = [];
    state.particles = [];
    state.player.x = WIDTH / 2;
    updateHud();
  }

  function startGame() {
    resetGame();
    state.mode = STATES.PLAYING;
    state.lastTime = performance.now();
    hideOverlay();
    pauseBtn.textContent = "Pause";
  }

  function startNextLevel() {
    state.level += 1;
    state.levelTimer = 0;
    state.hazards = [];
    state.orbs = [];
    state.player.x = WIDTH / 2;
    state.mode = STATES.PLAYING;
    state.paused = false;
    state.lastTime = performance.now();
    updateHud();
    hideOverlay();
    pauseBtn.textContent = "Pause";
  }

  function togglePause() {
    if (state.mode !== STATES.PLAYING) return;
    state.paused = !state.paused;
    if (state.paused) {
      pauseBtn.textContent = "Resume";
      showOverlay("Paused", "Take a breather. Ready when you are.", "", "Resume");
    } else {
      state.lastTime = performance.now();
      pauseBtn.textContent = "Pause";
      hideOverlay();
    }
  }

  function saveBestScore() {
    if (state.score > state.bestScore) {
      state.bestScore = Math.floor(state.score);
      localStorage.setItem(STORAGE_KEY, String(state.bestScore));
    }
  }

  function triggerLevelComplete() {
    if (state.level >= MAX_LEVEL) {
      triggerWin();
      return;
    }
    state.mode = STATES.LEVEL_COMPLETE;
    saveBestScore();
    updateHud();
    showOverlay(
      `Level ${state.level} Complete!`,
      "Get ready for the next wave.",
      `Score: ${Math.floor(state.score)}`,
      `Start Level ${state.level + 1}`
    );
  }

  function triggerWin() {
    state.mode = STATES.WIN;
    saveBestScore();
    updateHud();
    showOverlay(
      "You Win!",
      `You cleared all ${MAX_LEVEL} levels!`,
      `Final Score: ${Math.floor(state.score)}`,
      "Play Again"
    );
  }

  function triggerLose() {
    state.mode = STATES.LOSE;
    saveBestScore();
    updateHud();
    showOverlay(
      "Game Over",
      "You collided with a falling block.",
      `Final Score: ${Math.floor(state.score)}  •  Level ${state.level}`,
      "Play Again"
    );
  }

  function showOverlay(title, subtitle, statsText, buttonLabel) {
    overlayTitle.textContent = title;
    overlaySubtitle.textContent = subtitle;
    if (statsText) {
      overlayStats.textContent = statsText;
      overlayStats.classList.remove("hidden");
    } else {
      overlayStats.classList.add("hidden");
    }
    startBtn.textContent = buttonLabel;
    overlay.classList.remove("hidden");
  }

  function hideOverlay() {
    overlay.classList.add("hidden");
  }

  function updateHud() {
    scoreEl.textContent = String(Math.floor(state.score));
    bestScoreEl.textContent = String(state.bestScore);
    levelEl.textContent = String(state.level);
  }

  function spawnHazard() {
    const size = 24 + Math.random() * 28;
    const speed = 170 + state.level * 28 + Math.random() * 75;
    state.hazards.push({
      x: size / 2 + Math.random() * (WIDTH - size),
      y: -size,
      size,
      speed,
    });
  }

  function spawnOrb() {
    const radius = 9;
    state.orbs.push({
      x: radius + 12 + Math.random() * (WIDTH - (radius + 12) * 2),
      y: -radius,
      radius,
      speed: 150 + state.level * 18,
    });
  }

  function emitParticles(x, y, color, count) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 140;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        color,
      });
    }
  }

  function clampPlayer() {
    const half = state.player.width / 2;
    if (state.player.x < half) state.player.x = half;
    if (state.player.x > WIDTH - half) state.player.x = WIDTH - half;
  }

  function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return (
      Math.abs(ax - bx) * 2 < aw + bw &&
      Math.abs(ay - by) * 2 < ah + bh
    );
  }

  function update(dt) {
    state.elapsed += dt;
    state.levelTimer += dt;
    state.score += dt * (10 + state.level * 2);

    if (state.levelTimer >= LEVEL_DURATION) {
      triggerLevelComplete();
      return;
    }

    const moveDir = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
    if (moveDir !== 0) {
      state.player.x += moveDir * state.player.speed * dt;
      clampPlayer();
    }

    const spawnInterval = Math.max(0.22, 0.78 - state.level * 0.055);
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnHazard();
      state.spawnTimer = spawnInterval;
    }

    state.orbTimer -= dt;
    if (state.orbTimer <= 0) {
      spawnOrb();
      state.orbTimer = 2.4 + Math.random() * 1.6;
    }

    for (let i = state.hazards.length - 1; i >= 0; i -= 1) {
      const h = state.hazards[i];
      h.y += h.speed * dt;

      if (
        rectsOverlap(
          state.player.x,
          state.player.y,
          state.player.width,
          state.player.height,
          h.x,
          h.y,
          h.size,
          h.size
        )
      ) {
        emitParticles(state.player.x, state.player.y, "#f43f5e", 22);
        triggerLose();
        return;
      }

      if (h.y - h.size / 2 > HEIGHT) {
        state.hazards.splice(i, 1);
      }
    }

    for (let i = state.orbs.length - 1; i >= 0; i -= 1) {
      const orb = state.orbs[i];
      orb.y += orb.speed * dt;

      if (
        rectsOverlap(
          state.player.x,
          state.player.y,
          state.player.width,
          state.player.height,
          orb.x,
          orb.y,
          orb.radius * 2,
          orb.radius * 2
        )
      ) {
        state.score += 50;
        emitParticles(orb.x, orb.y, "#fbbf24", 14);
        state.orbs.splice(i, 1);
        continue;
      }

      if (orb.y - orb.radius > HEIGHT) {
        state.orbs.splice(i, 1);
      }
    }

    for (let i = state.particles.length - 1; i >= 0; i -= 1) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) {
        state.particles.splice(i, 1);
      }
    }

    updateHud();
  }

  function drawGrid() {
    ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
    ctx.lineWidth = 1;
    const step = 40;

    for (let x = step; x < WIDTH; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HEIGHT);
      ctx.stroke();
    }

    for (let y = step; y < HEIGHT; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WIDTH, y);
      ctx.stroke();
    }
  }

  function render() {
    ctx.fillStyle = "#050811";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawGrid();

    // Orbs
    for (const orb of state.orbs) {
      ctx.save();
      ctx.fillStyle = "#fbbf24";
      ctx.shadowColor = "#fbbf24";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Hazards
    for (const h of state.hazards) {
      ctx.save();
      ctx.fillStyle = "#f43f5e";
      ctx.shadowColor = "#f43f5e";
      ctx.shadowBlur = 12;
      ctx.fillRect(h.x - h.size / 2, h.y - h.size / 2, h.size, h.size);
      ctx.restore();
    }

    // Player
    ctx.save();
    ctx.fillStyle = "#22d3ee";
    ctx.shadowColor = "#22d3ee";
    ctx.shadowBlur = 16;
    ctx.fillRect(
      state.player.x - state.player.width / 2,
      state.player.y - state.player.height / 2,
      state.player.width,
      state.player.height
    );
    ctx.restore();

    // Particles
    for (const p of state.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      ctx.restore();
    }
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - state.lastTime) / 1000);
    state.lastTime = now;

    if (state.mode === STATES.PLAYING && !state.paused) {
      update(dt);
    }
    render();
    requestAnimationFrame(loop);
  }

  function setPointerX(clientX) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = WIDTH / rect.width;
    state.player.x = (clientX - rect.left) * scaleX;
    clampPlayer();
  }

  window.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
      state.keys.left = true;
    } else if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
      state.keys.right = true;
    } else if (event.key === " " || event.key === "p" || event.key === "P") {
      if (state.mode === STATES.PLAYING) {
        event.preventDefault();
        togglePause();
      }
    }
  });

  window.addEventListener("keyup", (event) => {
    if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
      state.keys.left = false;
    } else if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
      state.keys.right = false;
    }
  });

  canvas.addEventListener("pointerdown", (event) => {
    if (state.mode !== STATES.PLAYING || state.paused) return;
    state.pointerActive = true;
    setPointerX(event.clientX);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!state.pointerActive || state.mode !== STATES.PLAYING || state.paused) return;
    setPointerX(event.clientX);
  });

  window.addEventListener("pointerup", () => {
    state.pointerActive = false;
  });

  pauseBtn.addEventListener("click", togglePause);
  startBtn.addEventListener("click", () => {
    if (state.mode === STATES.PLAYING && state.paused) {
      togglePause();
    } else if (state.mode === STATES.LEVEL_COMPLETE) {
      startNextLevel();
    } else {
      startGame();
    }
  });

  state.lastTime = performance.now();
  requestAnimationFrame(loop);
})();

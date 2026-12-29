(() => {
  "use strict";

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score");
  const targetEl = document.getElementById("target");
  const livesEl = document.getElementById("lives");
  const multiplierEl = document.getElementById("multiplier");
  const timeEl = document.getElementById("time");
  const statusEl = document.getElementById("status");
  const levelEl = document.getElementById("level");
  const muteBtn = document.getElementById("mute-btn");
  const pauseBtn = document.getElementById("pause-btn");

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlaySubtitle = document.getElementById("overlay-subtitle");
  const overlayStats = document.getElementById("overlay-stats");
  const startBtn = document.getElementById("start-btn");

  const STORAGE_KEY = "neon_dodger_best_score";
  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const WALL_THICKNESS = 16;
  const MAX_LEVEL = 2;

  function getLevelDuration(level) {
    if (level === 1) return 45;
    if (level === 2) return 60;
    return 60 + (level - 2) * 15;
  }

  function getLevelTarget(level) {
    if (level === 1) return 800;
    if (level === 2) return 2500;
    return 2500 + (level - 2) * 1000;
  }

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
    lives: 3,
    multiplier: 1,
    bestMultiplier: 1,
    riskCooldown: 0,
    shieldTimer: 0,
    tutorialStep: 1, // 1: move, 2: collect orb, 3: risk pass, 4: complete
    moveDistance: 0,
    bestScore: Number(localStorage.getItem(STORAGE_KEY) || 0),
    level: 1,
    levelTimer: 0,
    elapsed: 0,
    spawnTimer: 0,
    orbTimer: 0,
    lastTime: 0,
    muted: false,
    pointerActive: false,
    keys: {
      left: false,
      right: false,
      up: false,
      down: false,
    },
    rafId: null,
    player: {
      x: WIDTH / 2,
      y: HEIGHT - WALL_THICKNESS - 34,
      width: 44,
      height: 18,
      radius: 16,
      speed: 360,
    },
    hazards: [],
    patrols: [],
    orbs: [],
    particles: [],
    floatingTexts: [],
  };

  bestScoreEl.textContent = String(state.bestScore);

  let audioCtx = null;

  function ensureAudio() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function playTone(freq, duration, type = "sine", volume = 0.14, delay = 0) {
    if (state.muted) return;
    ensureAudio();
    if (!audioCtx) return;

    const now = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playSound(kind) {
    if (state.muted) return;
    if (kind === "collect") {
      playTone(660, 0.09, "triangle", 0.14, 0);
      playTone(880, 0.12, "triangle", 0.14, 0.06);
    } else if (kind === "risk") {
      playTone(520, 0.08, "sine", 0.12, 0);
      playTone(780, 0.12, "sine", 0.12, 0.06);
    } else if (kind === "hit") {
      playTone(180, 0.18, "sawtooth", 0.16, 0);
      playTone(110, 0.22, "sawtooth", 0.16, 0.08);
    } else if (kind === "win") {
      playTone(523.25, 0.12, "triangle", 0.15, 0);
      playTone(659.25, 0.12, "triangle", 0.15, 0.1);
      playTone(783.99, 0.14, "triangle", 0.15, 0.2);
      playTone(1046.5, 0.28, "triangle", 0.16, 0.32);
    } else if (kind === "lose") {
      playTone(300, 0.16, "sawtooth", 0.15, 0);
      playTone(220, 0.18, "sawtooth", 0.15, 0.14);
      playTone(150, 0.28, "sawtooth", 0.15, 0.28);
    }
  }

  function toggleMute() {
    state.muted = !state.muted;
    muteBtn.textContent = state.muted ? "Unmute" : "Mute";
  }

  function clearInputs() {
    state.keys.left = false;
    state.keys.right = false;
    state.keys.up = false;
    state.keys.down = false;
    state.pointerActive = false;
  }

  function resetPlayerPosition() {
    state.player.x = WIDTH / 2;
    state.player.y = HEIGHT - WALL_THICKNESS - 34;
  }

  function spawnLevelPatrols() {
    state.patrols = [];
    const patrolSpeed = 65 + state.level * 8;
    const laneTemplates = [
      {
        x: WIDTH * 0.3,
        y: HEIGHT * 0.34,
        vx: patrolSpeed,
        vy: 0,
        minX: WALL_THICKNESS + 90,
        maxX: WIDTH - WALL_THICKNESS - 90,
        minY: 0,
        maxY: HEIGHT,
        size: 24,
      },
      {
        x: WIDTH * 0.7,
        y: HEIGHT * 0.58,
        vx: -patrolSpeed,
        vy: 0,
        minX: WALL_THICKNESS + 90,
        maxX: WIDTH - WALL_THICKNESS - 90,
        minY: 0,
        maxY: HEIGHT,
        size: 24,
      },
      {
        x: WIDTH * 0.5,
        y: HEIGHT * 0.45,
        vx: 0,
        vy: patrolSpeed * 0.85,
        minX: 0,
        maxX: WIDTH,
        minY: WALL_THICKNESS + 70,
        maxY: HEIGHT - WALL_THICKNESS - 95,
        size: 22,
      },
    ];

    const count = Math.min(laneTemplates.length, Math.max(3, state.level));
    for (let i = 0; i < count; i += 1) {
      state.patrols.push({ ...laneTemplates[i] });
    }

    if (state.level >= 2) {
      // Crossing diagonal hazards through the centre (leaving safer outer edge routes)
      state.patrols.push(
        {
          x: WIDTH * 0.3,
          y: HEIGHT * 0.28,
          vx: 90 + state.level * 6,
          vy: 65 + state.level * 4,
          minX: WALL_THICKNESS + 110,
          maxX: WIDTH - WALL_THICKNESS - 110,
          minY: WALL_THICKNESS + 80,
          maxY: HEIGHT - WALL_THICKNESS - 80,
          size: 22,
        },
        {
          x: WIDTH * 0.7,
          y: HEIGHT * 0.28,
          vx: -(90 + state.level * 6),
          vy: 65 + state.level * 4,
          minX: WALL_THICKNESS + 110,
          maxX: WIDTH - WALL_THICKNESS - 110,
          minY: WALL_THICKNESS + 80,
          maxY: HEIGHT - WALL_THICKNESS - 80,
          size: 22,
        }
      );

      // Circular orbiting hazards in the centre
      state.patrols.push(
        {
          x: WIDTH * 0.38 + 70,
          y: HEIGHT * 0.5,
          orbitCenterX: WIDTH * 0.38,
          orbitCenterY: HEIGHT * 0.5,
          orbitRadius: 70,
          angle: 0,
          angularSpeed: 1.4 + state.level * 0.1,
          size: 20,
        },
        {
          x: WIDTH * 0.62 - 70,
          y: HEIGHT * 0.5,
          orbitCenterX: WIDTH * 0.62,
          orbitCenterY: HEIGHT * 0.5,
          orbitRadius: 70,
          angle: Math.PI,
          angularSpeed: -(1.4 + state.level * 0.1),
          size: 20,
        }
      );
    }

    if (state.level >= 4) {
      // Extra central orbiters for higher levels
      state.patrols.push({
        x: WIDTH * 0.5 + 95,
        y: HEIGHT * 0.5,
        orbitCenterX: WIDTH * 0.5,
        orbitCenterY: HEIGHT * 0.5,
        orbitRadius: 95,
        angle: Math.PI / 2,
        angularSpeed: 1.7,
        size: 22,
      });
    }
  }

  function resetGame() {
    state.score = 0;
    state.lives = 3;
    state.multiplier = 1;
    state.bestMultiplier = 1;
    state.riskCooldown = 0;
    state.shieldTimer = 0;
    state.tutorialStep = 1;
    state.moveDistance = 0;
    state.level = 1;
    state.levelTimer = 0;
    state.elapsed = 0;
    state.paused = false;
    state.spawnTimer = 0;
    state.orbTimer = 1.2;
    state.hazards = [];
    state.orbs = [];
    state.particles = [];
    state.floatingTexts = [];
    clearInputs();
    resetPlayerPosition();
    spawnLevelPatrols();
    updateHud();
  }

  function startGame() {
    resetGame();
    state.mode = STATES.PLAYING;
    state.lastTime = performance.now();
    updateHud();
    hideOverlay();
    pauseBtn.textContent = "Pause";
  }

  function startNextLevel() {
    state.level += 1;
    state.levelTimer = 0;
    state.hazards = [];
    state.orbs = [];
    clearInputs();
    resetPlayerPosition();
    spawnLevelPatrols();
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
    clearInputs();
    updateHud();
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
    clearInputs();
    saveBestScore();
    updateHud();
    showOverlay(
      `Level ${state.level} Complete!`,
      "Awesome job! You reached the target score.",
      `Score: ${Math.floor(state.score)}  •  Best Multiplier: x${Number(state.bestMultiplier.toFixed(1))}`,
      `Continue to Level ${state.level + 1}`
    );
  }

  function triggerWin() {
    state.mode = STATES.WIN;
    clearInputs();
    saveBestScore();
    updateHud();
    playSound("win");
    showOverlay(
      "You Win!",
      `You cleared all ${MAX_LEVEL} levels!`,
      `Final Score: ${Math.floor(state.score)}  •  Best Multiplier: x${Number(state.bestMultiplier.toFixed(1))}`,
      "Play Again"
    );
  }

  function triggerLose(reason = "You collided with a falling block.") {
    state.mode = STATES.LOSE;
    clearInputs();
    saveBestScore();
    updateHud();
    playSound("lose");
    showOverlay(
      "Game Over",
      reason,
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

  function getStatusLabel() {
    if (state.mode === STATES.START) return "Ready";
    if (state.mode === STATES.PLAYING) return state.paused ? "Paused" : "Playing";
    if (state.mode === STATES.LEVEL_COMPLETE) return "Cleared";
    if (state.mode === STATES.WIN) return "Win";
    if (state.mode === STATES.LOSE) return "Lose";
    return "Ready";
  }

  function updateHud() {
    const targetScore = getLevelTarget(state.level);
    const timeLeft = Math.max(0, Math.ceil(getLevelDuration(state.level) - state.levelTimer));
    levelEl.textContent = String(state.level);
    scoreEl.textContent = String(Math.floor(state.score));
    targetEl.textContent = String(targetScore);
    multiplierEl.textContent = `x${Number(state.multiplier.toFixed(1))}`;
    timeEl.textContent = `${timeLeft}s`;
    livesEl.textContent = String(state.lives);
    statusEl.textContent = getStatusLabel();
  }

  function handlePlayerHit(color) {
    if (state.shieldTimer > 0) return;
    state.lives -= 1;
    state.multiplier = 1;
    state.riskCooldown = 1.5;
    playSound("hit");
    emitParticles(state.player.x, state.player.y, color, 22);
    if (state.lives <= 0) {
      state.lives = 0;
      triggerLose();
      return;
    }
    state.shieldTimer = 1.5;
    updateHud();
  }

  function spawnHazard() {
    const size = 24 + Math.random() * 26;
    const speed = 170 + state.level * 28 + Math.random() * 75;
    const minX = WALL_THICKNESS + size / 2;
    const maxX = WIDTH - WALL_THICKNESS - size / 2;
    state.hazards.push({
      x: minX + Math.random() * (maxX - minX),
      y: WALL_THICKNESS - size,
      size,
      speed,
    });
  }

  function spawnOrb() {
    const radius = 9;
    const minX = WALL_THICKNESS + radius + 16;
    const maxX = WIDTH - WALL_THICKNESS - radius - 16;
    const minY = WALL_THICKNESS + radius + 16;
    const maxY = HEIGHT - WALL_THICKNESS - radius - 16;
    const minDistanceFromPlayer = 180;

    let x = minX;
    let y = minY;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      x = minX + Math.random() * (maxX - minX);
      y = minY + Math.random() * (maxY - minY);
      if (Math.hypot(x - state.player.x, y - state.player.y) >= minDistanceFromPlayer) {
        break;
      }
    }

    state.orbs.push({
      x,
      y,
      radius,
      speed: 110 + state.level * 15,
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
    const r = state.player.radius;
    const minX = WALL_THICKNESS + r;
    const maxX = WIDTH - WALL_THICKNESS - r;
    const minY = WALL_THICKNESS + r;
    const maxY = HEIGHT - WALL_THICKNESS - r;
    if (state.player.x < minX) state.player.x = minX;
    if (state.player.x > maxX) state.player.x = maxX;
    if (state.player.y < minY) state.player.y = minY;
    if (state.player.y > maxY) state.player.y = maxY;
  }

  function circlesOverlap(ax, ay, ar, bx, by, br) {
    return Math.hypot(ax - bx, ay - by) <= ar + br;
  }

  function spawnFloatingText(x, y, text, color) {
    state.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 0.9,
      maxLife: 0.9,
    });
  }

  function updateRiskZoneState(entity, riskRadius) {
    const inRisk = circlesOverlap(
      state.player.x,
      state.player.y,
      state.player.radius,
      entity.x,
      entity.y,
      riskRadius
    );
    if (entity.inRiskZone && !inRisk && state.riskCooldown <= 0 && state.shieldTimer <= 0) {
      state.multiplier = Math.min(5, state.multiplier + 0.5);
      if (state.multiplier > state.bestMultiplier) {
        state.bestMultiplier = state.multiplier;
      }
      const safeBonus = Math.round(25 * state.multiplier);
      state.score += safeBonus;
      state.riskCooldown = 1.5;
      if (state.tutorialStep === 3) {
        state.tutorialStep = 4;
      }
      playSound("risk");
      emitParticles(state.player.x, state.player.y, "#38f27c", 8);
      spawnFloatingText(state.player.x, state.player.y - 22, `+${safeBonus} SAFE!`, "#38f27c");
      updateHud();
    }
    entity.inRiskZone = inRisk;
  }

  function update(dt) {
    state.elapsed += dt;
    state.levelTimer += dt;
    if (state.riskCooldown > 0) {
      state.riskCooldown = Math.max(0, state.riskCooldown - dt);
    }
    if (state.shieldTimer > 0) {
      state.shieldTimer = Math.max(0, state.shieldTimer - dt);
    }
    state.score += dt * (10 + state.level * 2) * state.multiplier;

    if (state.levelTimer >= getLevelDuration(state.level)) {
      const targetScore = getLevelTarget(state.level);
      if (state.score >= targetScore) {
        triggerLevelComplete();
      } else {
        triggerLose("Time's up! You didn't reach the target score.");
      }
      return;
    }

    let moveX = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
    let moveY = (state.keys.down ? 1 : 0) - (state.keys.up ? 1 : 0);
    if (moveX !== 0 || moveY !== 0) {
      const length = Math.hypot(moveX, moveY);
      moveX /= length;
      moveY /= length;
      state.player.x += moveX * state.player.speed * dt;
      state.player.y += moveY * state.player.speed * dt;
      if (state.tutorialStep === 1) {
        state.moveDistance += state.player.speed * dt;
        if (state.moveDistance >= 60) {
          state.tutorialStep = 2;
        }
      }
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
        circlesOverlap(
          state.player.x,
          state.player.y,
          state.player.radius,
          h.x,
          h.y,
          h.size * 0.5
        )
      ) {
        state.hazards.splice(i, 1);
        handlePlayerHit("#f43f5e");
        if (state.mode !== STATES.PLAYING) return;
        continue;
      }

      updateRiskZoneState(h, h.size * 1.8);

      if (h.y - h.size / 2 > HEIGHT) {
        state.hazards.splice(i, 1);
      }
    }

    for (const p of state.patrols) {
      if (typeof p.orbitRadius === "number") {
        p.angle += p.angularSpeed * dt;
        p.x = p.orbitCenterX + Math.cos(p.angle) * p.orbitRadius;
        p.y = p.orbitCenterY + Math.sin(p.angle) * p.orbitRadius;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        if (p.vx !== 0 && (p.x <= p.minX || p.x >= p.maxX)) {
          p.vx *= -1;
          p.x = Math.max(p.minX, Math.min(p.maxX, p.x));
        }
        if (p.vy !== 0 && (p.y <= p.minY || p.y >= p.maxY)) {
          p.vy *= -1;
          p.y = Math.max(p.minY, Math.min(p.maxY, p.y));
        }
      }

      if (
        circlesOverlap(
          state.player.x,
          state.player.y,
          state.player.radius,
          p.x,
          p.y,
          p.size * 0.5
        )
      ) {
        handlePlayerHit("#ff2e93");
        if (state.mode !== STATES.PLAYING) return;
      }

      updateRiskZoneState(p, p.size * 1.9);
    }

    for (let i = state.orbs.length - 1; i >= 0; i -= 1) {
      const orb = state.orbs[i];
      orb.y += orb.speed * dt;

      if (
        circlesOverlap(
          state.player.x,
          state.player.y,
          state.player.radius,
          orb.x,
          orb.y,
          orb.radius
        )
      ) {
        const orbPoints = Math.round(100 * state.multiplier);
        state.score += orbPoints;
        state.multiplier = Math.min(5, state.multiplier + 1);
        if (state.multiplier > state.bestMultiplier) {
          state.bestMultiplier = state.multiplier;
        }
        if (state.tutorialStep === 2) {
          state.tutorialStep = 3;
        }
        playSound("collect");
        emitParticles(orb.x, orb.y, "#fbbf24", 14);
        spawnFloatingText(orb.x, orb.y - 12, `+${orbPoints}`, "#ffd500");
        state.orbs.splice(i, 1);
        updateHud();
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

    for (let i = state.floatingTexts.length - 1; i >= 0; i -= 1) {
      const ft = state.floatingTexts[i];
      ft.y -= 36 * dt;
      ft.life -= dt;
      if (ft.life <= 0) {
        state.floatingTexts.splice(i, 1);
      }
    }

    updateHud();
  }

  function drawGrid() {
    ctx.strokeStyle = "rgba(0, 240, 255, 0.08)";
    ctx.lineWidth = 1;
    const step = 40;

    for (let x = WALL_THICKNESS + step; x < WIDTH - WALL_THICKNESS; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, WALL_THICKNESS);
      ctx.lineTo(x, HEIGHT - WALL_THICKNESS);
      ctx.stroke();
    }

    for (let y = WALL_THICKNESS + step; y < HEIGHT - WALL_THICKNESS; y += step) {
      ctx.beginPath();
      ctx.moveTo(WALL_THICKNESS, y);
      ctx.lineTo(WIDTH - WALL_THICKNESS, y);
      ctx.stroke();
    }
  }

  function drawWalls() {
    ctx.save();
    ctx.fillStyle = "#2b1654";
    ctx.fillRect(0, 0, WIDTH, WALL_THICKNESS); // Top
    ctx.fillRect(0, HEIGHT - WALL_THICKNESS, WIDTH, WALL_THICKNESS); // Bottom
    ctx.fillRect(0, 0, WALL_THICKNESS, HEIGHT); // Left
    ctx.fillRect(WIDTH - WALL_THICKNESS, 0, WALL_THICKNESS, HEIGHT); // Right

    ctx.strokeStyle = "#00f0ff";
    ctx.lineWidth = 2;
    ctx.shadowColor = "#00f0ff";
    ctx.shadowBlur = 10;
    ctx.strokeRect(
      WALL_THICKNESS,
      WALL_THICKNESS,
      WIDTH - WALL_THICKNESS * 2,
      HEIGHT - WALL_THICKNESS * 2
    );
    ctx.restore();
  }

  function drawHazardWarningRing(hx, hy, radius) {
    const inRange = circlesOverlap(
      state.player.x,
      state.player.y,
      state.player.radius,
      hx,
      hy,
      radius
    );

    ctx.save();
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = inRange ? 2.5 : 1.5;
    ctx.strokeStyle = inRange ? "#ffd500" : "rgba(255, 79, 163, 0.45)";
    if (inRange) {
      ctx.shadowColor = "#ffd500";
      ctx.shadowBlur = 12;
      ctx.fillStyle = "rgba(255, 46, 147, 0.14)";
    }
    ctx.beginPath();
    ctx.arc(hx, hy, radius, 0, Math.PI * 2);
    if (inRange) {
      ctx.fill();
    }
    ctx.stroke();
    ctx.restore();
  }

  function render() {
    ctx.fillStyle = "#080416";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    drawGrid();
    drawWalls();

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

    // Patrol hazards
    for (const p of state.patrols) {
      drawHazardWarningRing(p.x, p.y, p.size * 1.9);
      ctx.save();
      ctx.fillStyle = "#ff8c00";
      ctx.shadowColor = "#ff8c00";
      ctx.shadowBlur = 12;
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }

    // Hazards
    for (const h of state.hazards) {
      drawHazardWarningRing(h.x, h.y, h.size * 1.8);
      ctx.save();
      ctx.fillStyle = "#f43f5e";
      ctx.shadowColor = "#f43f5e";
      ctx.shadowBlur = 12;
      ctx.fillRect(h.x - h.size / 2, h.y - h.size / 2, h.size, h.size);
      ctx.restore();
    }

    // Player (bright, multi-shape arcade craft)
    const px = state.player.x;
    const py = state.player.y;
    const hw = state.player.width / 2;
    const hh = state.player.height / 2;

    ctx.save();
    ctx.shadowColor = "#00f0ff";
    ctx.shadowBlur = 18;

    // Outer wings / hull
    ctx.fillStyle = "#00f0ff";
    ctx.beginPath();
    ctx.moveTo(px, py - hh - 8);
    ctx.lineTo(px + hw, py + hh);
    ctx.lineTo(px + hw * 0.45, py + hh * 0.55);
    ctx.lineTo(px - hw * 0.45, py + hh * 0.55);
    ctx.lineTo(px - hw, py + hh);
    ctx.closePath();
    ctx.fill();

    // Bright inner cockpit/core
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(px, py - 1, 5, 0, Math.PI * 2);
    ctx.fill();

    // Thruster glow
    ctx.fillStyle = "#ffd500";
    ctx.beginPath();
    ctx.arc(px, py + hh + 2, 4, 0, Math.PI * 2);
    ctx.fill();

    // Shield indicator
    if (state.shieldTimer > 0) {
      ctx.strokeStyle = "#38f27c";
      ctx.lineWidth = 2.5;
      ctx.shadowColor = "#38f27c";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(px, py, state.player.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Particles
    for (const p of state.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      ctx.restore();
    }

    // Floating score / bonus text
    for (const ft of state.floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.font = "bold 16px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = ft.color;
      ctx.shadowColor = ft.color;
      ctx.shadowBlur = 8;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    // Step-by-step tutorial prompt
    if (state.mode === STATES.PLAYING && state.tutorialStep < 4) {
      const prompts = {
        1: "Step 1: Move with Arrow Keys or WASD",
        2: "Step 2: Collect a glowing orb!",
        3: "Step 3: Try a risk pass (enter & exit a dashed ring)",
      };
      const msg = prompts[state.tutorialStep];
      if (msg) {
        ctx.save();
        ctx.fillStyle = "rgba(18, 8, 38, 0.85)";
        ctx.strokeStyle = "#00f0ff";
        ctx.lineWidth = 1.5;
        ctx.fillRect(WIDTH / 2 - 210, WALL_THICKNESS + 10, 420, 32);
        ctx.strokeRect(WIDTH / 2 - 210, WALL_THICKNESS + 10, 420, 32);
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 14px 'Trebuchet MS', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(msg, WIDTH / 2, WALL_THICKNESS + 26);
        ctx.restore();
      }
    }
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - state.lastTime) / 1000);
    state.lastTime = now;

    if (state.mode === STATES.PLAYING && !state.paused) {
      update(dt);
    }
    render();
    state.rafId = requestAnimationFrame(loop);
  }

  function startLoop() {
    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
    }
    state.lastTime = performance.now();
    state.rafId = requestAnimationFrame(loop);
  }

  function setPointerPos(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = WIDTH / rect.width;
    const scaleY = HEIGHT / rect.height;
    state.player.x = (clientX - rect.left) * scaleX;
    state.player.y = (clientY - rect.top) * scaleY;
    clampPlayer();
  }

  window.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") {
      state.keys.left = true;
    } else if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") {
      state.keys.right = true;
    } else if (event.key === "ArrowUp" || event.key === "w" || event.key === "W") {
      state.keys.up = true;
    } else if (event.key === "ArrowDown" || event.key === "s" || event.key === "S") {
      state.keys.down = true;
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
    } else if (event.key === "ArrowUp" || event.key === "w" || event.key === "W") {
      state.keys.up = false;
    } else if (event.key === "ArrowDown" || event.key === "s" || event.key === "S") {
      state.keys.down = false;
    }
  });

  canvas.addEventListener("pointerdown", (event) => {
    if (state.mode !== STATES.PLAYING || state.paused) return;
    state.pointerActive = true;
    setPointerPos(event.clientX, event.clientY);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!state.pointerActive || state.mode !== STATES.PLAYING || state.paused) return;
    setPointerPos(event.clientX, event.clientY);
  });

  window.addEventListener("pointerup", () => {
    state.pointerActive = false;
  });

  muteBtn.addEventListener("click", toggleMute);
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

  startLoop();
})();

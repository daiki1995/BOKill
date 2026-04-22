// ============================
// 『歩き女に棘がある』
// ============================
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// --- Player Image ---
const playerImg = new Image();
playerImg.src = 'togenashi.png';
const PLAYER_IMG_W = 110;
const PLAYER_IMG_H = 128;

const playerThornImg = new Image();
playerThornImg.src = 'togedashi.png';
const PLAYER_THORN_IMG_W = 160;
const PLAYER_THORN_IMG_H = 160;

// --- Enemy Images ---
const straightUncleImg = new Image();
straightUncleImg.src = 'straightuncle.png';
const slideUncleImg = new Image();
slideUncleImg.src = 'slideuncle.png';
const homingUncleImg = new Image();
homingUncleImg.src = 'Hominguncle.png';
const stealthUncleImg = new Image();
stealthUncleImg.src = 'Stelthuncle.png';
const ENEMY_IMG_W = 36;
const ENEMY_IMG_H = 44;

// --- Canvas sizing ---
const BASE_W = 400;
const BASE_H = 700;
let scale = 1;

function resizeCanvas() {
  const wRatio = window.innerWidth / BASE_W;
  const hRatio = window.innerHeight / BASE_H;
  scale = Math.min(wRatio, hRatio, 2);
  canvas.width = BASE_W * scale;
  canvas.height = BASE_H * scale;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// --- Audio (Web Audio API for SE) ---
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) audioCtx = new AudioCtx();
}

// --- BGM ---
const bgm = new Audio('BGM.mp3');
bgm.loop = true;
bgm.volume = 0.4;
function playSound(freq, duration, type = 'square') {
  ensureAudio();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}
function playHitSE() {
  playSound(880, 0.15, 'square');
  setTimeout(() => playSound(1200, 0.1, 'sine'), 50);
}
function playJustSE() {
  playSound(1046, 0.1, 'square');
  setTimeout(() => playSound(1318, 0.1, 'square'), 60);
  setTimeout(() => playSound(1568, 0.15, 'sine'), 120);
}
function playMissSE() {
  playSound(200, 0.3, 'sawtooth');
}

// --- Game Constants ---
const PLAYER_SIZE = 20;
const THORN_RADIUS = 50;
const THORN_DURATION = 500;  // ms
const THORN_COOLDOWN = 300;  // ms
const JUST_WINDOW = 120;     // ms - just counter window
const ENEMY_SIZE = 18;
const MAX_LIFE = 5;
const GOAL_SCORE = 30;       // win condition: defeat 30 enemies
const SPAWN_INTERVAL_INIT = 1200; // ms
const SPAWN_INTERVAL_MIN = 400;

// --- Game State ---
let state = 'title'; // title, playing, result
let player, enemies, particles, effects, bgLines;
let score, combo, maxCombo, life, distance;
let thornActive, thornTimer, thornCooldownTimer;
let spawnTimer, spawnInterval, difficultyTimer;
let shakeAmount, shakeDuration;
let lastTime;

function initGame() {
  player = { x: BASE_W / 2, y: BASE_H - 100, targetX: BASE_W / 2 };
  enemies = [];
  particles = [];
  effects = [];
  bgLines = [];
  for (let i = 0; i < 12; i++) {
    bgLines.push({ y: Math.random() * BASE_H, x: 50 + Math.random() * (BASE_W - 100) });
  }
  score = 0;
  combo = 0;
  maxCombo = 0;
  life = MAX_LIFE;
  distance = 0;
  thornActive = false;
  thornTimer = 0;
  thornCooldownTimer = 0;
  spawnTimer = 0;
  spawnInterval = SPAWN_INTERVAL_INIT;
  difficultyTimer = 0;
  shakeAmount = 0;
  shakeDuration = 0;
  lastTime = performance.now();
}

// --- Enemy Factory ---
function spawnEnemy() {
  const types = ['straight', 'slide', 'homing', 'stealth'];
  // Weight: more basic enemies early, more complex later
  const weights = [
    Math.max(5, 10 - score * 0.2),
    Math.min(5, score * 0.15),
    Math.min(4, score * 0.1),
    Math.min(3, score * 0.08)
  ];
  const totalW = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * totalW;
  let type = 'straight';
  for (let i = 0; i < types.length; i++) {
    r -= weights[i];
    if (r <= 0) { type = types[i]; break; }
  }

  const baseSpeed = 1.5 + Math.min(score * 0.05, 2);
  const ex = 40 + Math.random() * (BASE_W - 80);

  const enemy = {
    x: ex,
    y: -ENEMY_SIZE,
    type: type,
    speed: baseSpeed,
    alive: true,
    flyingOff: false,
    flySpeed: 0,
    flashTimer: 0,
    // Slide specific
    slidePhase: 'approach', // approach -> slide
    slideDir: Math.random() < 0.5 ? -1 : 1,
    // Stealth specific
    wobblePhase: Math.random() * Math.PI * 2,
    stealthChargeTimer: 0,
    stealthCharging: false,
  };
  enemies.push(enemy);
}

// --- Input ---
let inputDown = false;
function onInput() {
  ensureAudio();
  if (state === 'title') {
    initGame();
    state = 'playing';
    bgm.currentTime = 0;
    bgm.play();
    return;
  }
  if (state === 'result') {
    bgm.pause();
    state = 'title';
    return;
  }
  if (state === 'playing') {
    activateThorn();
  }
}
function activateThorn() {
  if (thornActive || thornCooldownTimer > 0) return;
  thornActive = true;
  thornTimer = THORN_DURATION;
}

// Mouse/Touch for player movement only on playing
let pointerX = BASE_W / 2;
function onPointerMove(cx) {
  const rect = canvas.getBoundingClientRect();
  pointerX = (cx - rect.left) / scale;
  pointerX = Math.max(PLAYER_SIZE, Math.min(BASE_W - PLAYER_SIZE, pointerX));
}

canvas.addEventListener('mousedown', (e) => { e.preventDefault(); onInput(); });
canvas.addEventListener('mousemove', (e) => { onPointerMove(e.clientX); });
canvas.addEventListener('touchstart', (e) => { e.preventDefault(); onInput(); if (e.touches[0]) onPointerMove(e.touches[0].clientX); });
canvas.addEventListener('touchmove', (e) => { e.preventDefault(); if (e.touches[0]) onPointerMove(e.touches[0].clientX); });
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'KeyZ') { e.preventDefault(); onInput(); }
});

// --- Particles ---
function addParticles(x, y, color, count, speedMul = 1) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const sp = (1 + Math.random() * 3) * speedMul;
    particles.push({
      x, y,
      vx: Math.cos(angle) * sp,
      vy: Math.sin(angle) * sp,
      life: 300 + Math.random() * 400,
      maxLife: 300 + Math.random() * 400,
      color: color,
      size: 2 + Math.random() * 3
    });
  }
}

function addEffect(text, x, y, color = '#FFD700', big = false) {
  effects.push({ text, x, y, life: 1000, maxLife: 1000, color, big });
}

// --- Update ---
function update(dt) {
  if (state !== 'playing') return;

  // Player movement (smooth follow pointer)
  player.targetX = pointerX;
  player.x += (player.targetX - player.x) * 0.12;

  // Thorn logic
  if (thornActive) {
    thornTimer -= dt;
    if (thornTimer <= 0) {
      thornActive = false;
      thornCooldownTimer = THORN_COOLDOWN;
    }
  }
  if (thornCooldownTimer > 0) {
    thornCooldownTimer -= dt;
  }

  // Spawn enemies
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnEnemy();
    spawnTimer = spawnInterval;
  }

  // Difficulty ramp
  difficultyTimer += dt;
  if (difficultyTimer > 3000) {
    difficultyTimer = 0;
    spawnInterval = Math.max(SPAWN_INTERVAL_MIN, spawnInterval - 50);
  }

  // Update enemies
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];

    if (e.flyingOff) {
      e.y -= e.flySpeed * (dt / 16);
      e.flySpeed *= 0.98;
      e.flashTimer -= dt;
      if (e.y < -100) { enemies.splice(i, 1); }
      continue;
    }

    // Movement AI
    switch (e.type) {
      case 'straight':
        // Walk straight down, passing through the player's lane
        {
          e.y += e.speed * (dt / 16);
        }
        break;

      case 'slide':
        {
          if (e.slidePhase === 'approach') {
            // Move down on offset side
            e.x += e.slideDir * 0.3 * (dt / 16);
            e.y += e.speed * (dt / 16);
            // When very close, start slide
            if (Math.abs(e.y - player.y) < 50) {
              e.slidePhase = 'slide';
            }
          } else {
            // Slide horizontally toward player
            const dx = player.x - e.x;
            e.x += Math.sign(dx) * e.speed * 1.8 * (dt / 16);
            e.y += e.speed * 0.3 * (dt / 16);
          }
        }
        break;

      case 'homing':
        {
          const dx = player.x - e.x;
          const dy = player.y - e.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > 0) {
            e.x += (dx / dist) * e.speed * 0.8 * (dt / 16);
            e.y += (dy / dist) * e.speed * 0.8 * (dt / 16);
          }
        }
        break;

      case 'stealth':
        {
          // Wobble randomly, then charge
          e.wobblePhase += dt * 0.003;
          if (!e.stealthCharging) {
            e.x += Math.sin(e.wobblePhase) * 1.5 * (dt / 16);
            e.y += e.speed * 0.6 * (dt / 16);
            if (Math.abs(e.y - player.y) < 180) {
              e.stealthCharging = true;
              e.stealthChargeTimer = 300;
              // Pick random direction to lunge
              const angle = Math.atan2(player.y - e.y, player.x - e.x) + (Math.random() - 0.5) * 1.2;
              e.chargeVx = Math.cos(angle) * e.speed * 2.5;
              e.chargeVy = Math.sin(angle) * e.speed * 2.5;
            }
          } else {
            e.stealthChargeTimer -= dt;
            if (e.stealthChargeTimer > 0) {
              // Flash/warning
              e.flashTimer = 100;
            } else {
              e.x += e.chargeVx * (dt / 16);
              e.y += e.chargeVy * (dt / 16);
            }
          }
        }
        break;
    }

    // Collision with player
    const dx = player.x - e.x;
    const dy = player.y - e.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < PLAYER_SIZE + ENEMY_SIZE) {
      if (thornActive) {
        // Counter!
        const isJust = thornTimer > THORN_DURATION - JUST_WINDOW;
        e.flyingOff = true;
        e.flySpeed = isJust ? 18 : 10;
        e.flashTimer = 200;
        score++;
        combo++;
        maxCombo = Math.max(maxCombo, combo);

        if (isJust) {
          playJustSE();
          addParticles(e.x, e.y, '#FFD700', 20, 2);
          addEffect('SHOKU-AI!', e.x, e.y - 30, '#FFD700', true);
          addEffect('×2', e.x + 40, e.y - 10, '#FF6B6B', false);
        } else {
          playHitSE();
          addParticles(e.x, e.y, '#FF69B4', 12);
          if (combo > 1) {
            addEffect(combo + ' COMBO!', player.x, player.y - 60, '#FF69B4', false);
          }
        }

        // Win check
        if (score >= GOAL_SCORE) {
          state = 'result';
        }
      } else {
        // Miss!
        playMissSE();
        life--;
        combo = 0;
        shakeAmount = 8;
        shakeDuration = 300;
        addParticles(player.x, player.y, '#FF0000', 8);
        enemies.splice(i, 1);

        if (life <= 0) {
          state = 'result';
        }
        continue;
      }
    }

    // Remove enemies that go off screen
    if (e.y > BASE_H + 50 || e.x < -50 || e.x > BASE_W + 50) {
      enemies.splice(i, 1);
    }
  }

  // Update particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * (dt / 16);
    p.y += p.vy * (dt / 16);
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }

  // Update effects
  for (let i = effects.length - 1; i >= 0; i--) {
    effects[i].life -= dt;
    effects[i].y -= 0.5 * (dt / 16);
    if (effects[i].life <= 0) effects.splice(i, 1);
  }

  // Background scroll
  distance += dt * 0.1;
  for (const line of bgLines) {
    line.y += 3 * (dt / 16);
    if (line.y > BASE_H + 10) {
      line.y = -10;
      line.x = 50 + Math.random() * (BASE_W - 100);
    }
  }

  // Screen shake
  if (shakeDuration > 0) {
    shakeDuration -= dt;
    if (shakeDuration <= 0) shakeAmount = 0;
  }
}

// --- Draw ---
function draw() {
  ctx.save();

  // Screen shake
  if (shakeAmount > 0) {
    const sx = (Math.random() - 0.5) * shakeAmount * 2;
    const sy = (Math.random() - 0.5) * shakeAmount * 2;
    ctx.translate(sx, sy);
  }

  // Background
  ctx.fillStyle = '#16213e';
  ctx.fillRect(0, 0, BASE_W, BASE_H);

  // Road
  ctx.fillStyle = '#1a1a2e';
  ctx.fillRect(60, 0, BASE_W - 120, BASE_H);

  // Road lines (scrolling)
  ctx.strokeStyle = '#2a2a4e';
  ctx.lineWidth = 2;
  ctx.setLineDash([20, 15]);
  for (const line of bgLines) {
    ctx.beginPath();
    ctx.moveTo(line.x, line.y);
    ctx.lineTo(line.x, line.y + 15);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Sidewalk edges
  ctx.strokeStyle = '#e94560';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(60, 0); ctx.lineTo(60, BASE_H);
  ctx.moveTo(BASE_W - 60, 0); ctx.lineTo(BASE_W - 60, BASE_H);
  ctx.stroke();

  if (state === 'title') {
    drawTitle();
    ctx.restore();
    return;
  }

  if (state === 'result') {
    drawGame();
    drawResult();
    ctx.restore();
    return;
  }

  drawGame();
  drawUI();
  ctx.restore();
}

function drawGame() {
  // Enemies
  for (const e of enemies) {
    ctx.save();
    ctx.translate(e.x, e.y);

    if (e.flyingOff) {
      const alpha = Math.max(0, e.flashTimer / 200);
      ctx.globalAlpha = 0.3 + alpha * 0.7;
      ctx.rotate(e.y * 0.05);
    }

    // Enemy body
    const colors = {
      straight: '#e94560',
      slide: '#f5a623',
      homing: '#9b59b6',
      stealth: '#3498db'
    };
    const col = colors[e.type] || '#e94560';

    // Flash warning for stealth charge
    if (e.flashTimer > 0 && !e.flyingOff) {
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(0, 0, ENEMY_SIZE + 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Body (おじさん)
    if (e.type === 'straight' && straightUncleImg.complete && straightUncleImg.naturalWidth > 0) {
      ctx.drawImage(straightUncleImg, -ENEMY_IMG_W / 2, -ENEMY_IMG_H / 2, ENEMY_IMG_W, ENEMY_IMG_H);
    } else if (e.type === 'slide' && slideUncleImg.complete && slideUncleImg.naturalWidth > 0) {
      ctx.drawImage(slideUncleImg, -ENEMY_IMG_W / 2, -ENEMY_IMG_H / 2, ENEMY_IMG_W, ENEMY_IMG_H);
    } else if (e.type === 'homing' && homingUncleImg.complete && homingUncleImg.naturalWidth > 0) {
      ctx.drawImage(homingUncleImg, -ENEMY_IMG_W / 2, -ENEMY_IMG_H / 2, ENEMY_IMG_W, ENEMY_IMG_H);
    } else if (e.type === 'stealth' && stealthUncleImg.complete && stealthUncleImg.naturalWidth > 0) {
      ctx.drawImage(stealthUncleImg, -ENEMY_IMG_W / 2, -ENEMY_IMG_H / 2, ENEMY_IMG_W, ENEMY_IMG_H);
    } else {
      ctx.fillStyle = col;
      // Head
      ctx.beginPath();
      ctx.arc(0, -10, 8, 0, Math.PI * 2);
      ctx.fill();
      // Body
      ctx.fillRect(-7, -4, 14, 16);
      // Arms
      ctx.fillRect(-12, 0, 5, 10);
      ctx.fillRect(7, 0, 5, 10);
      // Legs
      ctx.fillRect(-6, 12, 5, 8);
      ctx.fillRect(1, 12, 5, 8);
    }

    // Type indicator
    ctx.fillStyle = '#FFF';
    ctx.font = '8px sans-serif';
    ctx.textAlign = 'center';
    const labels = { straight: '直', slide: 'ス', homing: '追', stealth: '隠' };
    ctx.fillText(labels[e.type] || '', 0, -18);

    ctx.restore();
  }

  // Player
  ctx.save();
  ctx.translate(player.x, player.y);

  // Cooldown indicator
  if (thornCooldownTimer > 0) {
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = '#888';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, THORN_RADIUS * (thornCooldownTimer / THORN_COOLDOWN), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Player body (歩き女)
  if (thornActive && playerThornImg.complete && playerThornImg.naturalWidth > 0) {
    ctx.drawImage(playerThornImg, -PLAYER_THORN_IMG_W / 2, -PLAYER_THORN_IMG_H / 2, PLAYER_THORN_IMG_W, PLAYER_THORN_IMG_H);
  } else if (playerImg.complete && playerImg.naturalWidth > 0) {
    ctx.drawImage(playerImg, -PLAYER_IMG_W / 2, -PLAYER_IMG_H / 2, PLAYER_IMG_W, PLAYER_IMG_H);
  }

  ctx.restore();

  // Particles
  for (const p of particles) {
    const alpha = p.life / p.maxLife;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Effects text
  for (const ef of effects) {
    const alpha = ef.life / ef.maxLife;
    const scale2 = ef.big ? 1.5 + (1 - alpha) * 0.5 : 1 + (1 - alpha) * 0.3;
    ctx.save();
    ctx.translate(ef.x, ef.y);
    ctx.scale(scale2, scale2);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ef.color;
    ctx.font = ef.big ? 'bold 22px sans-serif' : 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeText(ef.text, 0, 0);
    ctx.fillText(ef.text, 0, 0);
    ctx.restore();
  }
}

function drawUI() {
  // Score
  ctx.fillStyle = '#FFF';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SCORE: ' + score + ' / ' + GOAL_SCORE, 10, 30);

  // Combo
  if (combo > 0) {
    ctx.fillStyle = '#FFD700';
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(combo + ' COMBO', BASE_W - 10, 30);
  }

  // Life (hearts)
  ctx.textAlign = 'left';
  ctx.font = '20px sans-serif';
  for (let i = 0; i < MAX_LIFE; i++) {
    ctx.fillStyle = i < life ? '#e94560' : '#333';
    ctx.fillText('♥', 10 + i * 25, BASE_H - 20);
  }

  // Thorn status
  ctx.textAlign = 'center';
  ctx.font = '12px sans-serif';
  if (thornActive) {
    ctx.fillStyle = '#FF69B4';
    ctx.fillText('☆ THORN ACTIVE ☆', BASE_W / 2, BASE_H - 18);
  } else if (thornCooldownTimer > 0) {
    ctx.fillStyle = '#666';
    ctx.fillText('cooldown...', BASE_W / 2, BASE_H - 18);
  } else {
    ctx.fillStyle = '#AAA';
    ctx.fillText('TAP / SPACE でトゲ展開', BASE_W / 2, BASE_H - 18);
  }
}

function drawTitle() {
  // Title background effect
  const t = performance.now() * 0.001;

  ctx.fillStyle = '#FF69B4';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('歩き女に棘がある', BASE_W / 2, 200);

  ctx.fillStyle = '#e94560';
  ctx.font = '14px sans-serif';
  ctx.fillText('あるきおんなにとげがある', BASE_W / 2, 230);

  // Animated thorn pattern
  ctx.strokeStyle = '#FF69B4';
  ctx.lineWidth = 1.5;
  ctx.globalAlpha = 0.3;
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + t;
    const r1 = 40;
    const r2 = 65 + Math.sin(t * 2 + i) * 10;
    ctx.beginPath();
    ctx.moveTo(BASE_W / 2 + Math.cos(angle) * r1, 300 + Math.sin(angle) * r1);
    ctx.lineTo(BASE_W / 2 + Math.cos(angle) * r2, 300 + Math.sin(angle) * r2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Player preview
  ctx.save();
  ctx.translate(BASE_W / 2, 300);
  if (playerImg.complete && playerImg.naturalWidth > 0) {
    ctx.drawImage(playerImg, -PLAYER_IMG_W / 2, -PLAYER_IMG_H / 2, PLAYER_IMG_W, PLAYER_IMG_H);
  }
  ctx.restore();

  ctx.fillStyle = '#FFF';
  ctx.font = '16px sans-serif';
  ctx.fillText('タップ / SPACE でスタート', BASE_W / 2, 420);

  ctx.fillStyle = '#999';
  ctx.font = '11px sans-serif';
  ctx.fillText('マウス / タッチで左右移動', BASE_W / 2, 450);
  ctx.fillText('ぶつかりおじさんを撃退せよ！', BASE_W / 2, 475);

  // Enemy type preview
  ctx.fillStyle = '#666';
  ctx.font = '10px sans-serif';
  ctx.fillText('— 敵タイプ —', BASE_W / 2, 520);

  const enemyInfo = [
    { label: '直進', color: '#e94560', desc: '真っ直ぐ向かってくる' },
    { label: 'スライド', color: '#f5a623', desc: '直前でスライドしてくる' },
    { label: 'ホーミング', color: '#9b59b6', desc: '常に追尾してくる' },
    { label: 'ステルス', color: '#3498db', desc: '突然突っ込んでくる' },
  ];
  for (let i = 0; i < enemyInfo.length; i++) {
    const ei = enemyInfo[i];
    const ey = 545 + i * 22;
    ctx.fillStyle = ei.color;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(ei.label, BASE_W / 2 - 10, ey);
    ctx.fillStyle = '#AAA';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(ei.desc, BASE_W / 2 + 10, ey);
  }
  ctx.textAlign = 'center';
}

function drawResult() {
  // Overlay
  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.fillRect(0, 0, BASE_W, BASE_H);

  const win = life > 0;
  ctx.textAlign = 'center';

  ctx.fillStyle = win ? '#FFD700' : '#e94560';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(win ? 'STAGE CLEAR!' : 'GAME OVER', BASE_W / 2, 220);

  ctx.fillStyle = '#FFF';
  ctx.font = '18px sans-serif';
  ctx.fillText('撃退したおじさん: ' + score + '人', BASE_W / 2, 300);

  ctx.fillStyle = '#FFD700';
  ctx.font = '18px sans-serif';
  ctx.fillText('最高コンボ: ' + maxCombo, BASE_W / 2, 340);

  // Rating
  let rating = '☆';
  if (maxCombo >= 5) rating = '☆☆';
  if (maxCombo >= 10) rating = '☆☆☆';
  if (maxCombo >= 15 && win) rating = '☆☆☆☆';
  if (maxCombo >= 20 && win && life === MAX_LIFE) rating = '☆☆☆☆☆';

  ctx.fillStyle = '#FF69B4';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(rating, BASE_W / 2, 400);

  ctx.fillStyle = '#AAA';
  ctx.font = '14px sans-serif';
  ctx.fillText('タップでタイトルに戻る', BASE_W / 2, 480);
}

// --- Main Loop ---
function gameLoop(now) {
  const dt = Math.min(now - lastTime, 50); // cap delta
  lastTime = now;

  update(dt);
  draw();

  requestAnimationFrame(gameLoop);
}

initGame();
lastTime = performance.now();
requestAnimationFrame(gameLoop);

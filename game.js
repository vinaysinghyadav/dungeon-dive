const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

const TILE = 32;
const ROOM_W = 19, ROOM_H = 15;

// ─── State ───────────────────────────────────────────────────────────────────
let state, keys = {}, lastTime = 0, attackCooldown = 0, potionCooldown = 0;
let totalKills = 0;

// ─── Enemy templates ─────────────────────────────────────────────────────────
function enemyTemplate(floor) {
  const scale = 1 + (floor - 1) * 0.12;
  const isBoss = floor % 5 === 0;
  if (isBoss) {
    return {
      type: 'boss', color: '#dc2626', size: 2.2,
      hp: Math.floor(60 * scale), maxHp: Math.floor(60 * scale),
      atk: Math.floor(8 * scale), def: 2, speed: 0.6,
      xp: 50, label: '👹 BOSS'
    };
  }
  const types = [
    { type:'slime',    color:'#4ade80', size:0.7, hp:6,  maxHp:6,  atk:2, def:0, speed:0.8, xp:5,  label:'Slime'    },
    { type:'skeleton', color:'#e5e7eb', size:0.9, hp:10, maxHp:10, atk:4, def:1, speed:1.2, xp:10, label:'Skeleton' },
    { type:'orc',      color:'#fb923c', size:1.1, hp:18, maxHp:18, atk:6, def:2, speed:1.5, xp:18, label:'Orc'      },
  ];
  const idx = Math.min(Math.floor((floor - 1) / 3), 2);
  const t = { ...types[idx] };
  t.hp = Math.floor(t.hp * scale);
  t.maxHp = t.hp;
  t.atk = Math.floor(t.atk * scale);
  return t;
}

// ─── Map generation ───────────────────────────────────────────────────────────
function buildRoom(type, floor) {
  const tiles = [];
  for (let y = 0; y < ROOM_H; y++) {
    tiles[y] = [];
    for (let x = 0; x < ROOM_W; x++) {
      const wall = x === 0 || y === 0 || x === ROOM_W-1 || y === ROOM_H-1;
      tiles[y][x] = wall ? 1 : 0;
    }
  }
  // Add pillars for variety
  if (type === 'normal') {
    [[4,4],[4,10],[14,4],[14,10]].forEach(([px,py]) => { tiles[py][px] = 1; });
  }

  const enemies = [];
  const items = [];
  const cx = Math.floor(ROOM_W/2), cy = Math.floor(ROOM_H/2);

  if (type === 'normal') {
    const count = 2 + Math.floor(floor / 2);
    for (let i = 0; i < Math.min(count, 6); i++) {
      let ex, ey;
      do { ex = 2 + Math.floor(Math.random()*(ROOM_W-4)); ey = 2 + Math.floor(Math.random()*(ROOM_H-4)); }
      while (tiles[ey][ex] === 1 || (Math.abs(ex-cx)<3 && Math.abs(ey-cy)<3));
      const tmpl = enemyTemplate(floor);
      enemies.push({ ...tmpl, x: ex*TILE+TILE/2, y: ey*TILE+TILE/2, attackTimer: 0, aggroed: false });
    }
  }

  if (type === 'boss') {
    const tmpl = enemyTemplate(floor);
    enemies.push({ ...tmpl, x: cx*TILE+TILE/2, y: 3*TILE+TILE/2, attackTimer: 0, aggroed: false });
  }

  if (type === 'treasure') {
    items.push(randomLoot(floor, cx*TILE+TILE/2, cy*TILE+TILE/2));
    items.push(randomLoot(floor, (cx+2)*TILE+TILE/2, cy*TILE+TILE/2));
  }

  return { tiles, enemies, items, cleared: type === 'treasure' || type === 'start', type, doors: {} };
}

function generateFloor(floor) {
  const isBossFloor = floor % 5 === 0;
  const rooms = {};

  if (isBossFloor) {
    rooms['0,0'] = buildRoom('start', floor);
    rooms['1,0'] = buildRoom('boss', floor);
    rooms['0,0'].doors.right = '1,0';
    rooms['1,0'].doors.left  = '0,0';
    return { rooms, current: '0,0', floor };
  }

  // Generate connected rooms via random walk
  const keys = ['0,0'];
  rooms['0,0'] = buildRoom('start', floor);

  const dirs = [{dx:1,dy:0,d:'right',opp:'left'},{dx:-1,dy:0,d:'left',opp:'right'},{dx:0,dy:1,d:'down',opp:'up'},{dx:0,dy:-1,d:'up',opp:'down'}];

  for (let attempt = 0; attempt < 40 && keys.length < 8; attempt++) {
    const base = keys[Math.floor(Math.random()*keys.length)];
    const [bx,by] = base.split(',').map(Number);
    const dir = dirs[Math.floor(Math.random()*dirs.length)];
    const nk = `${bx+dir.dx},${by+dir.dy}`;
    if (!rooms[nk]) {
      const type = keys.length === 7 ? 'treasure' : (Math.random()<0.2 ? 'treasure' : 'normal');
      rooms[nk] = buildRoom(type, floor);
      rooms[base].doors[dir.d] = nk;
      rooms[nk].doors[dir.opp] = base;
      keys.push(nk);
    }
  }

  // Place stairs in the last room
  const lastKey = keys[keys.length-1];
  const lr = rooms[lastKey];
  lr.stairsX = Math.floor(ROOM_W/2)*TILE + TILE/2;
  lr.stairsY = Math.floor(ROOM_H/2)*TILE + TILE/2;

  return { rooms, current: '0,0', floor };
}

// ─── Loot ────────────────────────────────────────────────────────────────────
function randomLoot(floor, x, y) {
  const tier = floor <= 3 ? 1 : floor <= 7 ? 2 : 3;
  const roll = Math.random();
  if (roll < 0.4) return { type:'potion', icon:'🧪', x, y, label:'Potion', tier };
  if (roll < 0.7) return { type:'weapon', icon:'⚔️', x, y, label:`Sword +${tier}`, bonus: tier, tier };
  return { type:'armor', icon:'🛡️', x, y, label:`Shield +${tier}`, bonus: tier, tier };
}

// ─── Init ────────────────────────────────────────────────────────────────────
function initGame() {
  totalKills = 0;
  state = {
    floor: 1,
    map: generateFloor(1),
    player: {
      x: Math.floor(ROOM_W/2)*TILE + TILE/2,
      y: Math.floor(ROOM_H/2)*TILE + TILE/2,
      hp: 20, maxHp: 20,
      atk: 4, def: 1,
      weapon: null, armor: null, potions: 0,
      speed: 120,
      attackFlash: 0,
    },
    messages: [],
    gameOver: false,
  };
  resizeCanvas();
  updateHUD();
}

// ─── HUD ─────────────────────────────────────────────────────────────────────
function updateHUD() {
  const p = state.player;
  document.getElementById('hp-bar').style.width = Math.max(0, (p.hp/p.maxHp)*100) + '%';
  document.getElementById('hp-text').textContent = `${Math.max(0,p.hp)}/${p.maxHp}`;
  document.getElementById('atk-val').textContent = p.atk;
  document.getElementById('def-val').textContent = p.def;
  document.getElementById('floor-val').textContent = state.floor;
  document.getElementById('slot-weapon').textContent = p.weapon ? '⚔️' : '🗡️';
  document.getElementById('slot-armor').textContent  = p.armor  ? '🛡️' : '👕';
  document.getElementById('potion-count').textContent = p.potions;
}

function addMessage(msg, color='#fbbf24') {
  const log = document.getElementById('log');
  const el = document.createElement('div');
  el.className = 'log-msg';
  el.textContent = msg;
  el.style.color = color;
  log.prepend(el);
  setTimeout(() => el.remove(), 3000);
}

// ─── Canvas ───────────────────────────────────────────────────────────────────
function resizeCanvas() {
  canvas.width  = ROOM_W * TILE;
  canvas.height = ROOM_H * TILE;
}

// ─── Game loop ────────────────────────────────────────────────────────────────
function gameLoop(ts) {
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;

  if (!state.gameOver) {
    update(dt);
    render();
  }

  requestAnimationFrame(gameLoop);
}

// ─── Update ───────────────────────────────────────────────────────────────────
function update(dt) {
  const p = state.player;
  const room = state.map.rooms[state.map.current];

  // Movement
  let dx = 0, dy = 0;
  if (keys['w'] || keys['arrowup'])    dy = -1;
  if (keys['s'] || keys['arrowdown'])  dy =  1;
  if (keys['a'] || keys['arrowleft'])  dx = -1;
  if (keys['d'] || keys['arrowright']) dx =  1;

  if (dx !== 0 && dy !== 0) { dx *= 0.707; dy *= 0.707; }

  const spd = p.speed * dt;
  movePlayer(p, dx*spd, 0, room.tiles);
  movePlayer(p, 0, dy*spd, room.tiles);

  // Attack cooldown
  if (attackCooldown > 0) attackCooldown -= dt;
  if (p.attackFlash > 0) p.attackFlash -= dt;
  if (potionCooldown > 0) potionCooldown -= dt;

  // Enemy update
  room.enemies.forEach(e => {
    const distX = p.x - e.x, distY = p.y - e.y;
    const dist = Math.sqrt(distX*distX + distY*distY);

    // Aggro
    if (dist < TILE * 6) e.aggroed = true;

    if (e.aggroed) {
      // Chase
      const spd2 = e.speed * TILE * dt;
      const nx = e.x + (distX/dist)*spd2;
      const ny = e.y + (distY/dist)*spd2;
      if (!collidesWall(nx, e.y, room.tiles)) e.x = nx;
      if (!collidesWall(e.x, ny, room.tiles)) e.y = ny;

      // Attack player
      if (dist < TILE * 1.2) {
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 1.2;
          const dmg = Math.max(1, e.atk - p.def);
          p.hp -= dmg;
          addMessage(`${e.label} hits you for ${dmg}!`, '#f87171');
          updateHUD();
          if (p.hp <= 0) triggerGameOver();
        }
      }
    }
  });

  // Pick up items
  room.items = room.items.filter(item => {
    const dx2 = p.x - item.x, dy2 = p.y - item.y;
    if (Math.sqrt(dx2*dx2+dy2*dy2) < TILE*0.9) {
      pickupItem(item);
      return false;
    }
    return true;
  });

  // Check room cleared
  if (!room.cleared && room.enemies.length === 0) {
    room.cleared = true;
    addMessage('Room cleared!', '#4ade80');
  }

  // Stairs
  if (room.cleared && room.stairsX !== undefined) {
    const dx2 = p.x - room.stairsX, dy2 = p.y - room.stairsY;
    if (Math.sqrt(dx2*dx2+dy2*dy2) < TILE*0.8) nextFloor();
  }

  // Door transitions
  checkDoorTransition(p, room);
}

function movePlayer(p, dx, dy, tiles) {
  const nx = p.x + dx, ny = p.y + dy;
  if (!collidesWall(nx, ny, tiles)) { p.x = nx; p.y = ny; }
}

function collidesWall(x, y, tiles) {
  const r = TILE*0.38;
  const pts = [[x-r,y-r],[x+r,y-r],[x-r,y+r],[x+r,y+r]];
  return pts.some(([px,py]) => {
    const tx = Math.floor(px/TILE), ty = Math.floor(py/TILE);
    return ty<0||ty>=ROOM_H||tx<0||tx>=ROOM_W || tiles[ty][tx]===1;
  });
}

function checkDoorTransition(p, room) {
  const margin = TILE * 0.6;
  const midX = Math.floor(ROOM_W / 2) * TILE + TILE / 2;
  const midY = Math.floor(ROOM_H / 2) * TILE + TILE / 2;
  const transitions = [
    { cond: p.x < margin,                     dir:'left',  nx: (ROOM_W-2.5)*TILE, ny: midY },
    { cond: p.x > (ROOM_W-1)*TILE - margin,   dir:'right', nx: 2.5*TILE,          ny: midY },
    { cond: p.y < margin,                     dir:'up',    nx: midX, ny: (ROOM_H-2.5)*TILE },
    { cond: p.y > (ROOM_H-1)*TILE - margin,   dir:'down',  nx: midX, ny: 2.5*TILE          },
  ];
  for (const t of transitions) {
    if (t.cond && room.doors[t.dir]) {
      state.map.current = room.doors[t.dir];
      state.player.x = t.nx;
      state.player.y = t.ny;
      break;
    }
  }
}

// ─── Combat ───────────────────────────────────────────────────────────────────
function playerAttack() {
  if (attackCooldown > 0) return;
  attackCooldown = 0.5;
  state.player.attackFlash = 0.15;
  const room = state.map.rooms[state.map.current];
  let hit = false;
  room.enemies = room.enemies.filter(e => {
    const dx = state.player.x - e.x, dy = state.player.y - e.y;
    const dist = Math.sqrt(dx*dx+dy*dy);
    if (dist < TILE * 1.8) {
      const dmg = Math.max(1, state.player.atk - e.def);
      e.hp -= dmg;
      hit = true;
      if (e.hp <= 0) {
        addMessage(`${e.label} defeated! (+${e.xp} xp)`, '#a78bfa');
        totalKills++;
        if (Math.random() < 0.35) {
          const loot = randomLoot(state.floor, e.x, e.y);
          room.items.push(loot);
          addMessage(`${e.label} dropped ${loot.label}!`, '#fbbf24');
        }
        return false;
      }
      return true;
    }
    return true;
  });
  if (!hit) addMessage('No enemies in range.', '#6b7280');
}

function pickupItem(item) {
  const p = state.player;
  if (item.type === 'potion') {
    p.potions++;
    addMessage('Picked up a Potion!', '#4ade80');
  } else if (item.type === 'weapon') {
    if (!p.weapon || item.bonus > p.weapon.bonus) {
      if (p.weapon) p.atk -= p.weapon.bonus;
      p.weapon = item;
      p.atk += item.bonus;
      addMessage(`Equipped ${item.label}! ATK +${item.bonus}`, '#60a5fa');
    } else {
      addMessage(`Found ${item.label} (weaker than yours).`, '#6b7280');
    }
  } else if (item.type === 'armor') {
    if (!p.armor || item.bonus > p.armor.bonus) {
      if (p.armor) p.def -= p.armor.bonus;
      p.armor = item;
      p.def += item.bonus;
      addMessage(`Equipped ${item.label}! DEF +${item.bonus}`, '#60a5fa');
    } else {
      addMessage(`Found ${item.label} (weaker than yours).`, '#6b7280');
    }
  }
  updateHUD();
}

function usePotion() {
  if (potionCooldown > 0 || state.player.potions <= 0) return;
  potionCooldown = 0.5;
  const heal = Math.floor(state.player.maxHp * 0.4);
  state.player.hp = Math.min(state.player.maxHp, state.player.hp + heal);
  state.player.potions--;
  addMessage(`Used potion! +${heal} HP`, '#4ade80');
  updateHUD();
}

// ─── Floor transition ─────────────────────────────────────────────────────────
function nextFloor() {
  state.floor++;
  const isBossFloor = state.floor % 5 === 0;
  if (isBossFloor) {
    document.getElementById('boss-screen').style.display = 'flex';
  } else {
    loadNextFloor();
  }
}

function loadNextFloor() {
  state.map = generateFloor(state.floor);
  state.player.x = Math.floor(ROOM_W/2)*TILE + TILE/2;
  state.player.y = Math.floor(ROOM_H/2)*TILE + TILE/2;
  addMessage(`Floor ${state.floor}. Descending...`, '#818cf8');
  updateHUD();
}

// ─── Game over ───────────────────────────────────────────────────────────────
function triggerGameOver() {
  state.gameOver = true;
  document.getElementById('go-floor').textContent  = `Reached floor ${state.floor}`;
  document.getElementById('go-kills').textContent  = `Enemies defeated: ${totalKills}`;
  document.getElementById('gameover-screen').style.display = 'flex';
}

// ─── Rendering ────────────────────────────────────────────────────────────────
function render() {
  const room = state.map.rooms[state.map.current];
  const p = state.player;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Tiles
  for (let y = 0; y < ROOM_H; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      const t = room.tiles[y][x];
      ctx.fillStyle = t === 1 ? '#1e1b4b' : '#2d2b4e';
      ctx.fillRect(x*TILE, y*TILE, TILE, TILE);
      if (t === 1) {
        ctx.fillStyle = '#312e81';
        ctx.fillRect(x*TILE, y*TILE, TILE, 4);
      } else {
        ctx.strokeStyle = '#3d3b6e';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(x*TILE, y*TILE, TILE, TILE);
      }
    }
  }

  // Door indicators
  const doorColor = '#6366f1';
  Object.keys(room.doors).forEach(dir => {
    ctx.fillStyle = doorColor;
    const cx2 = Math.floor(ROOM_W/2)*TILE;
    const cy2 = Math.floor(ROOM_H/2)*TILE;
    if (dir==='right') ctx.fillRect((ROOM_W-1)*TILE, cy2+TILE/4, TILE, TILE/2);
    if (dir==='left')  ctx.fillRect(0, cy2+TILE/4, TILE, TILE/2);
    if (dir==='down')  ctx.fillRect(cx2+TILE/4, (ROOM_H-1)*TILE, TILE/2, TILE);
    if (dir==='up')    ctx.fillRect(cx2+TILE/4, 0, TILE/2, TILE);
  });

  // Stairs
  if (room.cleared && room.stairsX !== undefined) {
    ctx.fillStyle = '#f59e0b';
    ctx.font = `${TILE*1.2}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🕳️', room.stairsX, room.stairsY);
  }

  // Items
  room.items.forEach(item => {
    ctx.font = `${TILE*0.9}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.icon, item.x, item.y);
  });

  // Enemies
  room.enemies.forEach(e => {
    const r = (TILE/2) * e.size;
    ctx.beginPath();
    ctx.arc(e.x, e.y, r, 0, Math.PI*2);
    ctx.fillStyle = e.color;
    ctx.fill();
    // HP bar
    const bw = TILE * e.size * 1.4;
    const bh = 4;
    const bx = e.x - bw/2, by = e.y - r - 8;
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(bx, by, bw*(e.hp/e.maxHp), bh);
    // Label
    ctx.fillStyle = '#fff';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(e.label, e.x, e.y);
  });

  // Player
  const pr = TILE * 0.42;
  if (p.attackFlash > 0) {
    ctx.shadowColor = '#facc15';
    ctx.shadowBlur = 20;
  }
  ctx.beginPath();
  ctx.arc(p.x, p.y, pr, 0, Math.PI*2);
  ctx.fillStyle = '#facc15';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#1a1a2e';
  ctx.font = '14px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('🧙', p.x, p.y);

  // Attack range hint (subtle)
  if (attackCooldown <= 0) {
    ctx.strokeStyle = 'rgba(250,204,21,0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, TILE*1.8, 0, Math.PI*2);
    ctx.stroke();
  }
}

// ─── Input ────────────────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  if (e.key === ' ' || e.key === 'j') { e.preventDefault(); playerAttack(); }
  if (e.key === 'e' || e.key === 'E') usePotion();
});
document.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

// Buttons
document.getElementById('start-btn').addEventListener('click', () => {
  document.getElementById('start-screen').style.display = 'none';
  initGame();
  requestAnimationFrame(gameLoop);
});

document.getElementById('restart-btn').addEventListener('click', () => {
  document.getElementById('gameover-screen').style.display = 'none';
  initGame();
  state.gameOver = false;
});

document.getElementById('boss-ok-btn').addEventListener('click', () => {
  document.getElementById('boss-screen').style.display = 'none';
  loadNextFloor();
});

window.addEventListener('resize', resizeCanvas);

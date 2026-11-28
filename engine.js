const SAVE_KEY = 'orbita9_save_v3';
const SOUND_PREF_KEY = 'orbita9_sound_enabled';

let activeTab = 'base'; // 'base' | 'tech'
let soundEnabled = true;
let audioCtx = null;
let lastOxygenAlarmPulse = 0;

let gameState = {
  resources: {},
  population: {
    total: 3,
    max: 4
  },
  buildings: {},
  researchedTechs: [],
  oxygenZeroSeconds: 0,
  activeEvent: null,
  nextEventCountdown: 50,
  logs: [],
  lastSaveTime: Date.now()
};

// --- ЗВУКОВОЙ ДВИЖОК (Web Audio API) ---
function loadSoundPreference() {
  const saved = localStorage.getItem(SOUND_PREF_KEY);
  if (saved !== null) {
    soundEnabled = saved === 'true';
  }
}

function saveSoundPreference() {
  try {
    localStorage.setItem(SOUND_PREF_KEY, String(soundEnabled));
  } catch (e) {
    console.warn('Не удалось сохранить настройку звука:', e);
  }
}

function ensureAudioContext() {
  if (!soundEnabled) return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!audioCtx) {
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function unlockAudioOnGesture() {
  ensureAudioContext();
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  saveSoundPreference();
  if (soundEnabled) {
    ensureAudioContext();
    playClickSound();
  }
  renderSoundButton();
}

function renderSoundButton() {
  const btn = document.getElementById('btn-sound-toggle');
  if (!btn) return;
  btn.textContent = soundEnabled ? '🔊' : '🔇';
  btn.classList.toggle('muted', !soundEnabled);
  btn.title = soundEnabled ? 'Звук включён' : 'Звук выключен';
}

// Короткий механический клик (ручной сбор, рабочие, переключение)
function playClickSound() {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(520, now);
  osc.frequency.exponentialRampToValueAtTime(160, now + 0.045);

  gain.gain.setValueAtTime(0.14, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 0.05);
}

// Восходящий неоновый аккорд (постройка здания или изучение технологии)
function playNeonChordSound(isTech = false) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const freqs = isTech ? [440, 554.37, 659.25, 880] : [330, 440, 659.25];

  freqs.forEach((freq, idx) => {
    const startAt = now + idx * 0.055;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = isTech ? 'sine' : 'sawtooth';
    osc.frequency.setValueAtTime(freq, startAt);

    // Мягкий фильтр для неонового синтеза
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isTech ? 2600 : 1900, startAt);

    gain.gain.setValueAtTime(0.001, startAt);
    gain.gain.linearRampToValueAtTime(isTech ? 0.08 : 0.065, startAt + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.28);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(startAt);
    osc.stop(startAt + 0.3);
  });
}

// Мягкий сигнал при хорошем событии
function playGoodEventSound() {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99];

  notes.forEach((freq, i) => {
    const t = now + i * 0.08;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.075, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t);
    osc.stop(t + 0.36);
  });
}

// Тревожный низкий импульс при плохом событии или падении кислорода до нуля
function playBadAlertSound() {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  for (let i = 0; i < 2; i++) {
    const t = now + i * 0.22;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.linearRampToValueAtTime(82, t + 0.17);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, t);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(t);
    osc.stop(t + 0.19);
  }
}

// --- ИГРОВАЯ ЛОГИКА ---
function getRandomEventInterval() {
  const min = GAME_CONFIG.eventMinInterval;
  const max = GAME_CONFIG.eventMaxInterval;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getCurrentTimeStr() {
  const now = new Date();
  return now.toTimeString().slice(0, 8);
}

function addLog(text, type = 'info') {
  gameState.logs.unshift({
    time: getCurrentTimeStr(),
    text,
    type
  });
  if (gameState.logs.length > GAME_CONFIG.maxLogEntries) {
    gameState.logs.length = GAME_CONFIG.maxLogEntries;
  }
}

function createDefaultState() {
  const resources = {};
  for (const key in RESOURCES_META) {
    resources[key] = RESOURCES_META[key].initial;
  }

  const buildings = {};
  let maxPop = 0;

  BUILDINGS_DB.forEach(b => {
    buildings[b.id] = {
      level: b.initialLevel,
      workers: 0
    };
    if (b.popCapacityBonus) {
      maxPop += b.initialLevel * b.popCapacityBonus;
    }
  });

  return {
    resources,
    population: {
      total: 3,
      max: maxPop
    },
    buildings,
    researchedTechs: [],
    oxygenZeroSeconds: 0,
    activeEvent: null,
    nextEventCountdown: getRandomEventInterval(),
    logs: [
      {
        time: getCurrentTimeStr(),
        text: 'Системы станции «Орбита-9» запущены.',
        type: 'info'
      }
    ],
    lastSaveTime: Date.now()
  };
}

function hasTech(techId) {
  return Array.isArray(gameState.researchedTechs) && gameState.researchedTechs.includes(techId);
}

function getOxygenDeathDuration() {
  if (hasTech('cryo_capsules')) {
    return GAME_CONFIG.cryoOxygenDeathTime;
  }
  for (const tech of TECHS) {
    if (hasTech(tech.id) && tech.effects && tech.effects.oxygenDeathTimeOverride) {
      return tech.effects.oxygenDeathTimeOverride;
    }
  }
  return GAME_CONFIG.oxygenDeathTime;
}

function getAssignedWorkersCount() {
  let assigned = 0;
  for (const id in gameState.buildings) {
    assigned += gameState.buildings[id].workers || 0;
  }
  return assigned;
}

function getFreeWorkersCount() {
  return Math.max(0, gameState.population.total - getAssignedWorkersCount());
}

function getBuildingCost(buildingDef) {
  const level = gameState.buildings[buildingDef.id].level;
  const multiplier = Math.pow(GAME_CONFIG.priceMultiplier, level);
  const cost = {};

  for (const resKey in buildingDef.baseCost) {
    cost[resKey] = Math.floor(buildingDef.baseCost[resKey] * multiplier);
  }
  return cost;
}

function canAfford(cost) {
  for (const resKey in cost) {
    if ((gameState.resources[resKey] || 0) < cost[resKey]) {
      return false;
    }
  }
  return true;
}

function getActiveEventDef() {
  if (!gameState.activeEvent) return null;
  return EVENTS.find(e => e.id === gameState.activeEvent.id) || null;
}

function calculateRates() {
  const rates = {
    energy: 0,
    metal: 0,
    oxygen: 0,
    crystals: 0
  };

  const eventDef = getActiveEventDef();
  const evMods = eventDef ? eventDef.modifiers : {};

  const getProdMult = (buildingId, resKey) => {
    let mult = evMods.allProductionMult || 1.0;

    if (evMods.production && evMods.production[resKey] !== undefined) {
      mult *= evMods.production[resKey];
    }

    for (const tech of TECHS) {
      if (!hasTech(tech.id)) continue;
      const bProd = tech.effects && tech.effects.buildingProduction && tech.effects.buildingProduction[buildingId];
      if (bProd && bProd[resKey] !== undefined) {
        mult *= bProd[resKey];
      }
    }

    return mult;
  };

  const getConsMult = (buildingId, resKey) => {
    let mult = 1.0;
    if (
      evMods.buildingConsumption &&
      evMods.buildingConsumption[buildingId] &&
      evMods.buildingConsumption[buildingId][resKey] !== undefined
    ) {
      mult *= evMods.buildingConsumption[buildingId][resKey];
    }
    return mult;
  };

  let energyProduction = 0;
  let energyConsumption = 0;

  BUILDINGS_DB.forEach(b => {
    const bState = gameState.buildings[b.id];
    const activeUnits = b.requiresWorkers ? bState.workers : bState.level;

    if (activeUnits > 0) {
      if (b.production.energy) {
        energyProduction += b.production.energy * activeUnits * getProdMult(b.id, 'energy');
      }
      if (b.consumption.energy) {
        energyConsumption += b.consumption.energy * activeUnits * getConsMult(b.id, 'energy');
      }
    }
  });

  const netEnergy = energyProduction - energyConsumption;
  const isLowEnergy = (gameState.resources.energy + netEnergy) < 0 && netEnergy < 0;
  const efficiency = isLowEnergy ? GAME_CONFIG.lowEnergyPenalty : 1.0;

  rates.energy = netEnergy;

  BUILDINGS_DB.forEach(b => {
    const bState = gameState.buildings[b.id];
    const activeUnits = b.requiresWorkers ? bState.workers : bState.level;

    if (activeUnits <= 0) return;

    let inputFactor = efficiency;
    for (const consKey in b.consumption) {
      if (consKey === 'energy') continue;
      const needed = b.consumption[consKey] * activeUnits * efficiency * getConsMult(b.id, consKey);
      if ((gameState.resources[consKey] || 0) < needed) {
        inputFactor = 0;
      }
    }

    for (const prodKey in b.production) {
      if (prodKey === 'energy') continue;
      rates[prodKey] += b.production[prodKey] * activeUnits * inputFactor * getProdMult(b.id, prodKey);
    }

    for (const consKey in b.consumption) {
      if (consKey === 'energy') continue;
      rates[consKey] -= b.consumption[consKey] * activeUnits * inputFactor * getConsMult(b.id, consKey);
    }
  });

  let oxyMult = evMods.oxygenConsumptionMult || 1.0;
  for (const tech of TECHS) {
    if (hasTech(tech.id) && tech.effects && tech.effects.oxygenConsumptionMult !== undefined) {
      oxyMult *= tech.effects.oxygenConsumptionMult;
    }
  }
  rates.oxygen -= gameState.population.total * GAME_CONFIG.oxygenPerColonist * oxyMult;

  return {
    rates,
    isLowEnergy
  };
}

function updateEvents(deltaSeconds, logEvents = true) {
  if (gameState.activeEvent) {
    gameState.activeEvent.remaining -= deltaSeconds;
    if (gameState.activeEvent.remaining <= 0) {
      const finishedDef = getActiveEventDef();
      gameState.activeEvent = null;
      gameState.nextEventCountdown = getRandomEventInterval();
      if (logEvents && finishedDef) {
        addLog(`Событие «${finishedDef.name}» завершилось.`, 'info');
      }
    }
  } else {
    gameState.nextEventCountdown -= deltaSeconds;
    if (gameState.nextEventCountdown <= 0) {
      const randomEvent = EVENTS[Math.floor(Math.random() * EVENTS.length)];
      gameState.activeEvent = {
        id: randomEvent.id,
        remaining: randomEvent.duration
      };
      if (logEvents) {
        addLog(`Событие: «${randomEvent.name}» (${randomEvent.duration}с).`, randomEvent.type);
        if (randomEvent.type === 'good') {
          playGoodEventSound();
        } else {
          playBadAlertSound();
        }
      }
    }
  }
}

function processTick(deltaSeconds = 1, isOffline = false) {
  const hadOxygen = gameState.resources.oxygen > 0;
  updateEvents(deltaSeconds, !isOffline);

  const { rates, isLowEnergy } = calculateRates();

  for (const resKey in rates) {
    gameState.resources[resKey] = Math.max(
      0,
      (gameState.resources[resKey] || 0) + rates[resKey] * deltaSeconds
    );
  }

  const deathTimerLimit = getOxygenDeathDuration();
  if (gameState.oxygenZeroSeconds > deathTimerLimit) {
    gameState.oxygenZeroSeconds = deathTimerLimit;
  }

  const isOxygenZeroNow = gameState.resources.oxygen <= 0 && gameState.population.total > 0;
  if (isOxygenZeroNow) {
    gameState.oxygenZeroSeconds += deltaSeconds;
    const nowMs = Date.now();
    if (!isOffline && (hadOxygen || nowMs - lastOxygenAlarmPulse >= 6000)) {
      playBadAlertSound();
      lastOxygenAlarmPulse = nowMs;
    }
    if (gameState.oxygenZeroSeconds >= deathTimerLimit) {
      killOneColonist(!isOffline);
      gameState.oxygenZeroSeconds = 0;
    }
  } else {
    gameState.oxygenZeroSeconds = 0;
  }

  return { rates, isLowEnergy };
}

function killOneColonist(logDeath = true) {
  if (gameState.population.total <= 0) return;
  gameState.population.total -= 1;

  if (logDeath) {
    addLog('ЧП: Колонист погиб от нехватки кислорода!', 'bad');
  }

  if (getAssignedWorkersCount() > gameState.population.total) {
    for (const b of BUILDINGS_DB) {
      if (gameState.buildings[b.id].workers > 0) {
        gameState.buildings[b.id].workers -= 1;
        break;
      }
    }
  }
}

function switchTab(tabName) {
  activeTab = tabName;
  playClickSound();
  document.querySelectorAll('.tab-btn').forEach(btn => {
    const isSelected = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isSelected);
  });
  document.getElementById('tab-base').classList.toggle('hidden', tabName !== 'base');
  document.getElementById('tab-tech').classList.toggle('hidden', tabName !== 'tech');
  renderUI();
}

function manualMine() {
  gameState.resources.metal += GAME_CONFIG.manualMineAmount;
  playClickSound();
  renderUI();
  saveGame();
}

function buyBuilding(buildingId) {
  const bDef = BUILDINGS_DB.find(b => b.id === buildingId);
  if (!bDef) return;

  const cost = getBuildingCost(bDef);
  if (!canAfford(cost)) return;

  for (const resKey in cost) {
    gameState.resources[resKey] -= cost[resKey];
  }

  const bState = gameState.buildings[buildingId];
  bState.level += 1;

  if (bDef.popCapacityBonus) {
    gameState.population.max += bDef.popCapacityBonus;
  }
  if (bDef.popGainOnBuild) {
    gameState.population.total = Math.min(
      gameState.population.max,
      gameState.population.total + bDef.popGainOnBuild
    );
  }

  let logMsg = `Построено: ${bDef.name} (Ур. ${bState.level})`;

  if (bDef.requiresWorkers) {
    const maxWorkersForBuilding = bState.level * bDef.workersPerLevel;
    if (getFreeWorkersCount() > 0 && bState.workers < maxWorkersForBuilding) {
      bState.workers += 1;
      logMsg += ' +1 рабочий';
    }
  }

  addLog(logMsg, 'good');
  playNeonChordSound(false);
  renderUI();
  saveGame();
}

function buyTech(techId) {
  const techDef = TECHS.find(t => t.id === techId);
  if (!techDef || hasTech(techId)) return;
  if (!canAfford(techDef.cost)) return;

  for (const resKey in techDef.cost) {
    gameState.resources[resKey] -= techDef.cost[resKey];
  }

  gameState.researchedTechs.push(techId);
  addLog(`Открыта технология: «${techDef.name}»`, 'good');
  playNeonChordSound(true);
  renderUI();
  saveGame();
}

function adjustWorkers(buildingId, delta) {
  const bDef = BUILDINGS_DB.find(b => b.id === buildingId);
  const bState = gameState.buildings[buildingId];
  if (!bDef || !bDef.requiresWorkers) return;

  const maxWorkersForBuilding = bState.level * bDef.workersPerLevel;
  let changed = false;

  if (delta > 0) {
    if (getFreeWorkersCount() > 0 && bState.workers < maxWorkersForBuilding) {
      bState.workers += 1;
      addLog(`Назначен рабочий: ${bDef.name} (${bState.workers}/${maxWorkersForBuilding})`, 'info');
      changed = true;
    }
  } else if (delta < 0) {
    if (bState.workers > 0) {
      bState.workers -= 1;
      addLog(`Снят рабочий: ${bDef.name} (${bState.workers}/${maxWorkersForBuilding})`, 'info');
      changed = true;
    }
  }

  if (changed) {
    playClickSound();
    renderUI();
    saveGame();
  }
}

function saveGame() {
  gameState.lastSaveTime = Date.now();
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(gameState));
  } catch (e) {
    console.warn('Ошибка сохранения:', e);
  }
}

function loadGame() {
  const raw =
    localStorage.getItem(SAVE_KEY) ||
    localStorage.getItem('orbita9_save_v2') ||
    localStorage.getItem('orbita9_save_v1');

  if (!raw) {
    gameState = createDefaultState();
    return;
  }

  try {
    const parsed = JSON.parse(raw);
    const defaultState = createDefaultState();

    const mergedBuildings = {};
    BUILDINGS_DB.forEach(b => {
      const savedB = (parsed.buildings && parsed.buildings[b.id]) || {};
      mergedBuildings[b.id] = {
        level: typeof savedB.level === 'number' ? savedB.level : b.initialLevel,
        workers: typeof savedB.workers === 'number' ? savedB.workers : 0
      };
    });

    const mergedResources = {};
    for (const key in RESOURCES_META) {
      mergedResources[key] =
        parsed.resources && typeof parsed.resources[key] === 'number'
          ? parsed.resources[key]
          : RESOURCES_META[key].initial;
    }

    let calcMaxPop = 0;
    BUILDINGS_DB.forEach(b => {
      if (b.popCapacityBonus) {
        calcMaxPop += mergedBuildings[b.id].level * b.popCapacityBonus;
      }
    });

    gameState = {
      ...defaultState,
      ...parsed,
      resources: mergedResources,
      population: {
        total:
          parsed.population && typeof parsed.population.total === 'number'
            ? parsed.population.total
            : defaultState.population.total,
        max:
          parsed.population && typeof parsed.population.max === 'number'
            ? parsed.population.max
            : calcMaxPop
      },
      buildings: mergedBuildings,
      researchedTechs: Array.isArray(parsed.researchedTechs) ? parsed.researchedTechs : [],
      oxygenZeroSeconds: typeof parsed.oxygenZeroSeconds === 'number' ? parsed.oxygenZeroSeconds : 0,
      activeEvent: parsed.activeEvent || null,
      nextEventCountdown:
        typeof parsed.nextEventCountdown === 'number'
          ? parsed.nextEventCountdown
          : getRandomEventInterval(),
      logs: Array.isArray(parsed.logs)
        ? parsed.logs.slice(0, GAME_CONFIG.maxLogEntries)
        : defaultState.logs
    };

    while (getAssignedWorkersCount() > gameState.population.total) {
      for (const b of BUILDINGS_DB) {
        if (gameState.buildings[b.id].workers > 0) {
          gameState.buildings[b.id].workers -= 1;
          break;
        }
      }
    }

    handleOfflineProgress();
  } catch (e) {
    console.warn('Повреждённое сохранение, сброс:', e);
    gameState = createDefaultState();
  }
}

function handleOfflineProgress() {
  const now = Date.now();
  const elapsedSeconds = Math.floor((now - (gameState.lastSaveTime || now)) / 1000);

  if (elapsedSeconds < 10) return;

  const cappedSeconds = Math.min(elapsedSeconds, GAME_CONFIG.maxOfflineSeconds);
  const beforeResources = { ...gameState.resources };
  const beforePop = gameState.population.total;

  for (let i = 0; i < cappedSeconds; i++) {
    processTick(1, true);
  }

  addLog(`Автономный отчёт: прошло ${formatDuration(cappedSeconds)}.`, 'info');
  showOfflineModal(cappedSeconds, beforeResources, gameState.resources, beforePop - gameState.population.total);
}

function formatDuration(totalSec) {
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}ч ${mins}м`;
  if (mins > 0) return `${mins}м ${secs}с`;
  return `${secs}с`;
}

function showOfflineModal(seconds, beforeRes, afterRes, popLost) {
  const modal = document.getElementById('offline-modal');
  const timeBadge = document.getElementById('offline-time-badge');
  const listEl = document.getElementById('offline-gains-list');

  timeBadge.textContent = formatDuration(seconds);
  listEl.innerHTML = '';

  for (const key in RESOURCES_META) {
    const meta = RESOURCES_META[key];
    const diff = afterRes[key] - beforeRes[key];
    const sign = diff > 0 ? '+' : '';
    const colorClass = diff > 0.05 ? 'rate-pos' : (diff < -0.05 ? 'rate-neg' : 'rate-zero');

    const row = document.createElement('div');
    row.className = 'offline-row';
    row.innerHTML = `
      <span>${meta.icon} ${meta.name}</span>
      <span class="${colorClass}">${sign}${diff.toFixed(1)}</span>
    `;
    listEl.appendChild(row);
  }

  if (popLost > 0) {
    const lossRow = document.createElement('div');
    lossRow.className = 'offline-row';
    lossRow.innerHTML = `
      <span>💀 Потери колонистов (нехватка O₂)</span>
      <span class="rate-neg">-${popLost}</span>
    `;
    listEl.appendChild(lossRow);
  }

  modal.classList.remove('hidden');
}

function initUI() {
  const resGrid = document.getElementById('resources-grid');
  resGrid.innerHTML = '';

  for (const key in RESOURCES_META) {
    const meta = RESOURCES_META[key];
    const div = document.createElement('div');
    div.className = 'res-item';
    div.innerHTML = `
      <div class="res-left">
        <span class="res-icon">${meta.icon}</span>
        <div class="res-info">
          <span class="res-name">${meta.name}</span>
          <span class="res-val" id="res-val-${key}">0</span>
        </div>
      </div>
      <span class="res-rate rate-zero" id="res-rate-${key}">0/с</span>
    `;
    resGrid.appendChild(div);
  }

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
    });
  });

  const buildingsList = document.getElementById('buildings-list');
  buildingsList.innerHTML = '';

  BUILDINGS_DB.forEach(b => {
    const card = document.createElement('div');
    card.className = 'building-card';
    card.id = `card-${b.id}`;

    let statsHtml = '';
    for (const pKey in b.production) {
      const m = RESOURCES_META[pKey];
      statsHtml += `<span class="stat-prod">+${b.production[pKey]} ${m.icon}/с</span>`;
    }
    for (const cKey in b.consumption) {
      const m = RESOURCES_META[cKey];
      statsHtml += `<span class="stat-cons">-${b.consumption[cKey]} ${m.icon}/с</span>`;
    }
    if (b.popCapacityBonus) {
      statsHtml += `<span class="stat-prod">+${b.popCapacityBonus} мест 👥</span>`;
    }
    const perUnitLabel = b.requiresWorkers ? 'за 1 рабочего' : 'за 1 ур.';
    statsHtml += `<span style="color: var(--text-muted); margin-left: auto;">(${perUnitLabel})</span>`;

    const workerControlsHtml = b.requiresWorkers
      ? `
        <div class="worker-control">
          <button class="btn-worker" id="btn-w-sub-${b.id}" onclick="adjustWorkers('${b.id}', -1)">−</button>
          <span class="worker-count" id="w-count-${b.id}">0/0</span>
          <button class="btn-worker" id="btn-w-add-${b.id}" onclick="adjustWorkers('${b.id}', 1)">+</button>
        </div>
      `
      : `<div class="autonomous-badge">Автономно</div>`;

    card.innerHTML = `
      <div class="b-header">
        <div class="b-title-group">
          <div class="b-icon">${b.icon}</div>
          <div class="b-name">${b.name}</div>
        </div>
        <span class="b-level" id="b-lvl-${b.id}">Ур. 0</span>
      </div>
      <p class="b-desc">${b.description}</p>
      <div class="b-stats">${statsHtml}</div>
      <div class="b-controls">
        <button class="btn-build" id="btn-build-${b.id}" onclick="buyBuilding('${b.id}')">
          <span class="btn-build-label">Построить</span>
          <div class="btn-build-cost" id="b-cost-${b.id}"></div>
        </button>
        ${workerControlsHtml}
      </div>
    `;

    buildingsList.appendChild(card);
  });

  const techList = document.getElementById('tech-list');
  techList.innerHTML = '';

  TECHS.forEach(t => {
    const card = document.createElement('div');
    card.className = 'tech-card';
    card.id = `tech-card-${t.id}`;

    let costHtml = '';
    for (const cKey in t.cost) {
      const m = RESOURCES_META[cKey];
      costHtml += `<span class="tech-cost-item" id="tech-cost-${t.id}-${cKey}">${m.icon}${t.cost[cKey]}</span>`;
    }

    card.innerHTML = `
      <div class="tech-header">
        <div class="tech-title-group">
          <div class="tech-icon">${t.icon}</div>
          <div>
            <div class="tech-name">${t.name}</div>
            <div class="tech-effect">${t.effectText}</div>
          </div>
        </div>
        <span class="tech-status" id="tech-status-${t.id}">Доступно</span>
      </div>
      <p class="tech-desc">${t.description}</p>
      <button class="btn-tech" id="btn-tech-${t.id}" onclick="buyTech('${t.id}')">
        <span class="btn-tech-label">Изучить</span>
        <div class="btn-tech-cost">${costHtml}</div>
      </button>
    `;

    techList.appendChild(card);
  });

  document.getElementById('btn-sound-toggle').addEventListener('click', toggleSound);
  document.getElementById('btn-manual-mine').addEventListener('click', manualMine);
  document.getElementById('btn-close-modal').addEventListener('click', () => {
    playClickSound();
    document.getElementById('offline-modal').classList.add('hidden');
  });
  document.getElementById('btn-reset-save').addEventListener('click', () => {
    playClickSound();
    if (confirm('Вы уверены? Весь прогресс колонии «Орбита-9» будет удалён.')) {
      localStorage.removeItem(SAVE_KEY);
      gameState = createDefaultState();
      saveGame();
      renderUI();
    }
  });

  renderSoundButton();
}

function renderEventBanner() {
  const banner = document.getElementById('active-event-banner');
  const eventDef = getActiveEventDef();

  if (!eventDef || !gameState.activeEvent) {
    banner.classList.add('hidden');
    return;
  }

  banner.classList.remove('hidden', 'event-good', 'event-bad');
  banner.classList.add(eventDef.type === 'good' ? 'event-good' : 'event-bad');

  const icon = eventDef.type === 'good' ? '✨' : '⚠️';
  document.getElementById('event-title').textContent = `${icon} ${eventDef.name}`;
  document.getElementById('event-timer').textContent = `${Math.ceil(gameState.activeEvent.remaining)}с`;
  document.getElementById('event-desc').textContent = eventDef.description;
}

function renderTechTab() {
  let researchedCount = 0;

  TECHS.forEach(t => {
    const done = hasTech(t.id);
    if (done) researchedCount += 1;

    const card = document.getElementById(`tech-card-${t.id}`);
    const statusEl = document.getElementById(`tech-status-${t.id}`);
    const btnEl = document.getElementById(`btn-tech-${t.id}`);

    card.classList.toggle('researched', done);

    if (done) {
      statusEl.textContent = 'Изучено';
      statusEl.className = 'tech-status status-done';
      btnEl.disabled = true;
      btnEl.innerHTML = `<span class="btn-tech-label">✓ ИЗУЧЕНО</span>`;
    } else {
      statusEl.textContent = 'Не изучено';
      statusEl.className = 'tech-status status-avail';

      if (!btnEl.querySelector('.btn-tech-cost')) {
        let costHtml = '';
        for (const cKey in t.cost) {
          const m = RESOURCES_META[cKey];
          costHtml += `<span class="tech-cost-item" id="tech-cost-${t.id}-${cKey}">${m.icon}${t.cost[cKey]}</span>`;
        }
        btnEl.innerHTML = `<span class="btn-tech-label">Изучить</span><div class="btn-tech-cost">${costHtml}</div>`;
      }

      const affordable = canAfford(t.cost);
      btnEl.disabled = !affordable;

      for (const cKey in t.cost) {
        const itemEl = document.getElementById(`tech-cost-${t.id}-${cKey}`);
        if (itemEl) {
          const ok = (gameState.resources[cKey] || 0) >= t.cost[cKey];
          itemEl.classList.toggle('cost-missing', !ok);
        }
      }
    }
  });

  const counterEl = document.getElementById('tech-progress-badge');
  if (counterEl) {
    counterEl.textContent = `${researchedCount} / ${TECHS.length}`;
  }
}

function renderLogs() {
  const logList = document.getElementById('log-list');
  if (!logList) return;

  logList.innerHTML = '';
  gameState.logs.forEach(entry => {
    const li = document.createElement('li');
    li.className = `log-item log-${entry.type || 'info'}`;
    li.innerHTML = `<span class="log-time">[${entry.time}]</span> <span class="log-text">${entry.text}</span>`;
    logList.appendChild(li);
  });
}

function renderUI(tickInfo = null) {
  const { rates, isLowEnergy } = tickInfo || calculateRates();
  const freeWorkers = getFreeWorkersCount();

  document.getElementById('pop-free').textContent = freeWorkers;
  document.getElementById('pop-total').textContent = gameState.population.total;
  document.getElementById('pop-max').textContent = gameState.population.max;

  for (const key in RESOURCES_META) {
    const val = gameState.resources[key] || 0;
    const rate = rates[key] || 0;

    document.getElementById(`res-val-${key}`).textContent = Math.floor(val);

    const rateEl = document.getElementById(`res-rate-${key}`);
    const roundedRate = Math.round(rate * 10) / 10;

    if (roundedRate > 0) {
      rateEl.textContent = `+${roundedRate}/с`;
      rateEl.className = 'res-rate rate-pos';
    } else if (roundedRate < 0) {
      rateEl.textContent = `${roundedRate}/с`;
      rateEl.className = 'res-rate rate-neg';
    } else {
      rateEl.textContent = `0/с`;
      rateEl.className = 'res-rate rate-zero';
    }
  }

  const energyWarn = document.getElementById('energy-warning');
  energyWarn.classList.toggle('hidden', !isLowEnergy);

  const oxygenAlarm = document.getElementById('oxygen-alarm');
  const isOxygenCritical = gameState.resources.oxygen <= 0 && gameState.population.total > 0;
  oxygenAlarm.classList.toggle('hidden', !isOxygenCritical);

  if (isOxygenCritical) {
    const deathLimit = getOxygenDeathDuration();
    const remaining = Math.max(0, Math.ceil(deathLimit - gameState.oxygenZeroSeconds));
    document.getElementById('oxygen-timer').textContent = remaining;
  }

  renderEventBanner();

  BUILDINGS_DB.forEach(b => {
    const bState = gameState.buildings[b.id];
    document.getElementById(`b-lvl-${b.id}`).textContent = `Ур. ${bState.level}`;

    const cost = getBuildingCost(b);
    const affordable = canAfford(cost);
    const btnBuild = document.getElementById(`btn-build-${b.id}`);
    btnBuild.disabled = !affordable;

    const costContainer = document.getElementById(`b-cost-${b.id}`);
    costContainer.innerHTML = '';
    for (const cKey in cost) {
      const m = RESOURCES_META[cKey];
      const hasEnough = (gameState.resources[cKey] || 0) >= cost[cKey];
      const span = document.createElement('span');
      span.className = hasEnough ? '' : 'cost-missing';
      span.textContent = `${m.icon}${cost[cKey]}`;
      costContainer.appendChild(span);
    }

    if (b.requiresWorkers) {
      const maxW = bState.level * b.workersPerLevel;
      document.getElementById(`w-count-${b.id}`).textContent = `${bState.workers}/${maxW}`;
      document.getElementById(`btn-w-sub-${b.id}`).disabled = bState.workers <= 0;
      document.getElementById(`btn-w-add-${b.id}`).disabled = freeWorkers <= 0 || bState.workers >= maxW;
    }
  });

  renderTechTab();
  renderLogs();
}

window.addEventListener('DOMContentLoaded', () => {
  loadSoundPreference();
  initUI();
  loadGame();
  renderUI();

  // Разблокировка AudioContext при первом касании/клике на мобильном устройстве
  document.addEventListener('pointerdown', unlockAudioOnGesture, { once: true, passive: true });
  document.addEventListener('touchstart', unlockAudioOnGesture, { once: true, passive: true });

  setInterval(() => {
    const tickInfo = processTick(1, false);
    renderUI(tickInfo);
    saveGame();
  }, 1000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveGame();
    }
  });
});

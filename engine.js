const SAVE_KEY = 'orbita9_save_v2';

let gameState = {
  resources: {},
  population: {
    total: 3,
    max: 4
  },
  buildings: {},
  oxygenZeroSeconds: 0,
  activeEvent: null,        // { id, remaining }
  nextEventCountdown: 50,   // Таймер до следующего случайного события
  logs: [],                 // [{ time, text, type }]
  lastSaveTime: Date.now()
};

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

// Инициализация нового состояния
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

// Подсчёт занятых и свободных рабочих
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

// Расчёт стоимости следующего уровня здания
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

// Получение определения активного события
function getActiveEventDef() {
  if (!gameState.activeEvent) return null;
  return EVENTS.find(e => e.id === gameState.activeEvent.id) || null;
}

// Расчёт чистых скоростей в секунду с учётом энергобаланса и событий
function calculateRates() {
  const rates = {
    energy: 0,
    metal: 0,
    oxygen: 0,
    crystals: 0
  };

  const eventDef = getActiveEventDef();
  const mods = eventDef ? eventDef.modifiers : {};

  // Вспомогательные функции множителей события
  const getProdMult = (resKey) => {
    let mult = mods.allProductionMult || 1.0;
    if (mods.production && mods.production[resKey] !== undefined) {
      mult *= mods.production[resKey];
    }
    return mult;
  };

  const getConsMult = (buildingId, resKey) => {
    let mult = 1.0;
    if (
      mods.buildingConsumption &&
      mods.buildingConsumption[buildingId] &&
      mods.buildingConsumption[buildingId][resKey] !== undefined
    ) {
      mult *= mods.buildingConsumption[buildingId][resKey];
    }
    return mult;
  };

  let energyProduction = 0;
  let energyConsumption = 0;

  // 1. Сначала считаем базовую генерацию и потребление энергии
  BUILDINGS_DB.forEach(b => {
    const bState = gameState.buildings[b.id];
    const activeUnits = b.requiresWorkers ? bState.workers : bState.level;

    if (activeUnits > 0) {
      if (b.production.energy) {
        energyProduction += b.production.energy * activeUnits * getProdMult('energy');
      }
      if (b.consumption.energy) {
        energyConsumption += b.consumption.energy * activeUnits * getConsMult(b.id, 'energy');
      }
    }
  });

  // Проверяем, уходит ли энергия в дефицит (запас + приход < расхода)
  const netEnergy = energyProduction - energyConsumption;
  const isLowEnergy = (gameState.resources.energy + netEnergy) < 0 && netEnergy < 0;
  const efficiency = isLowEnergy ? GAME_CONFIG.lowEnergyPenalty : 1.0;

  rates.energy = netEnergy;

  // 2. Считаем производство и расход остальных ресурсов с учётом КПД энергосети и событий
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
      rates[prodKey] += b.production[prodKey] * activeUnits * inputFactor * getProdMult(prodKey);
    }

    for (const consKey in b.consumption) {
      if (consKey === 'energy') continue;
      rates[consKey] -= b.consumption[consKey] * activeUnits * inputFactor * getConsMult(b.id, consKey);
    }
  });

  // 3. Потребление кислорода колонистами (с учётом утечки при микрометеоритах)
  const oxyMult = mods.oxygenConsumptionMult || 1.0;
  rates.oxygen -= gameState.population.total * GAME_CONFIG.oxygenPerColonist * oxyMult;

  return {
    rates,
    isLowEnergy
  };
}

// Управление событиями в тике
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
      }
    }
  }
}

// Один игровой тик (1 секунда)
function processTick(deltaSeconds = 1, isOffline = false) {
  updateEvents(deltaSeconds, !isOffline);

  const { rates, isLowEnergy } = calculateRates();

  for (const resKey in rates) {
    gameState.resources[resKey] = Math.max(
      0,
      (gameState.resources[resKey] || 0) + rates[resKey] * deltaSeconds
    );
  }

  // Логика тревоги по кислороду
  if (gameState.resources.oxygen <= 0 && gameState.population.total > 0) {
    gameState.oxygenZeroSeconds += deltaSeconds;
    if (gameState.oxygenZeroSeconds >= GAME_CONFIG.oxygenDeathTime) {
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

// Действия игрока
function manualMine() {
  gameState.resources.metal += GAME_CONFIG.manualMineAmount;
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

  // Бонус жилого модуля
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

  // Автоназначение 1 рабочего, если зданию нужны рабочие и есть свободные люди
  if (bDef.requiresWorkers) {
    const maxWorkersForBuilding = bState.level * bDef.workersPerLevel;
    if (getFreeWorkersCount() > 0 && bState.workers < maxWorkersForBuilding) {
      bState.workers += 1;
      logMsg += ' +1 рабочий';
    }
  }

  addLog(logMsg, 'good');
  renderUI();
  saveGame();
}

function adjustWorkers(buildingId, delta) {
  const bDef = BUILDINGS_DB.find(b => b.id === buildingId);
  const bState = gameState.buildings[buildingId];
  if (!bDef || !bDef.requiresWorkers) return;

  const maxWorkersForBuilding = bState.level * bDef.workersPerLevel;

  if (delta > 0) {
    if (getFreeWorkersCount() > 0 && bState.workers < maxWorkersForBuilding) {
      bState.workers += 1;
      addLog(`Назначен рабочий: ${bDef.name} (${bState.workers}/${maxWorkersForBuilding})`, 'info');
    }
  } else if (delta < 0) {
    if (bState.workers > 0) {
      bState.workers -= 1;
      addLog(`Снят рабочий: ${bDef.name} (${bState.workers}/${maxWorkersForBuilding})`, 'info');
    }
  }

  renderUI();
  saveGame();
}

// Сохранение и загрузка (localStorage + офлайн-прогресс)
function saveGame() {
  gameState.lastSaveTime = Date.now();
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(gameState));
  } catch (e) {
    console.warn('Ошибка сохранения:', e);
  }
}

function loadGame() {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) {
    gameState = createDefaultState();
    return;
  }

  try {
    const parsed = JSON.parse(raw);
    const defaultState = createDefaultState();

    gameState = {
      ...defaultState,
      ...parsed,
      resources: { ...defaultState.resources, ...(parsed.resources || {}) },
      population: { ...defaultState.population, ...(parsed.population || {}) },
      buildings: { ...defaultState.buildings, ...(parsed.buildings || {}) },
      logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, GAME_CONFIG.maxLogEntries) : defaultState.logs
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

// Отрисовка интерфейса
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

  document.getElementById('btn-manual-mine').addEventListener('click', manualMine);
  document.getElementById('btn-close-modal').addEventListener('click', () => {
    document.getElementById('offline-modal').classList.add('hidden');
  });
  document.getElementById('btn-reset-save').addEventListener('click', () => {
    if (confirm('Вы уверены? Весь прогресс колонии «Орбита-9» будет удалён.')) {
      localStorage.removeItem(SAVE_KEY);
      gameState = createDefaultState();
      saveGame();
      renderUI();
    }
  });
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

  // Население
  document.getElementById('pop-free').textContent = freeWorkers;
  document.getElementById('pop-total').textContent = gameState.population.total;
  document.getElementById('pop-max').textContent = gameState.population.max;

  // Ресурсы и их скорость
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

  // Баннеры тревог
  const energyWarn = document.getElementById('energy-warning');
  energyWarn.classList.toggle('hidden', !isLowEnergy);

  const oxygenAlarm = document.getElementById('oxygen-alarm');
  const isOxygenCritical = gameState.resources.oxygen <= 0 && gameState.population.total > 0;
  oxygenAlarm.classList.toggle('hidden', !isOxygenCritical);

  if (isOxygenCritical) {
    const remaining = Math.max(0, GAME_CONFIG.oxygenDeathTime - gameState.oxygenZeroSeconds);
    document.getElementById('oxygen-timer').textContent = remaining;
  }

  // Активное космическое событие
  renderEventBanner();

  // Обновление карточек зданий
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

  // Бортовой журнал
  renderLogs();
}

// Запуск игры
window.addEventListener('DOMContentLoaded', () => {
  initUI();
  loadGame();
  renderUI();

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

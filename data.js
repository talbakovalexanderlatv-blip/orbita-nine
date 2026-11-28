const GAME_CONFIG = {
  priceMultiplier: 1.18,
  maxOfflineSeconds: 8 * 3600, // 8 часов максимум
  oxygenPerColonist: 0.4,      // Потребление кислорода 1 колонистом в секунду
  lowEnergyPenalty: 0.3,       // При нехватке энергии производство работает на 30% (-70%)
  oxygenDeathTime: 30,         // Секунд до гибели колониста при 0 кислорода
  manualMineAmount: 2          // Металла за клик ручной добычи
};

const RESOURCES_META = {
  energy: {
    id: 'energy',
    name: 'Энергия',
    icon: '⚡',
    initial: 25
  },
  metal: {
    id: 'metal',
    name: 'Металл',
    icon: '🔩',
    initial: 40
  },
  oxygen: {
    id: 'oxygen',
    name: 'Кислород',
    icon: '🫧',
    initial: 35
  },
  crystals: {
    id: 'crystals',
    name: 'Кристаллы',
    icon: '💎',
    initial: 0
  }
};

const BUILDINGS_DB = [
  {
    id: 'solar_panel',
    name: 'Солнечная батарея',
    icon: '☀️',
    description: 'Фотоэлементы орбитального класса. Автономно генерирует энергию без участия персонала.',
    requiresWorkers: false,
    workersPerLevel: 0,
    initialLevel: 1,
    baseCost: {
      metal: 15
    },
    // Производство и потребление за 1 уровень (для автономных) или за 1 рабочего
    production: {
      energy: 4
    },
    consumption: {}
  },
  {
    id: 'drill_rig',
    name: 'Буровая установка',
    icon: '🏗️',
    description: 'Глубинный бур для извлечения руды из астероидной породы. Требует операторов.',
    requiresWorkers: true,
    workersPerLevel: 2,
    initialLevel: 1,
    baseCost: {
      metal: 25,
      energy: 10
    },
    production: {
      metal: 2.5
    },
    consumption: {
      energy: 2
    }
  },
  {
    id: 'greenhouse',
    name: 'Оранжерея',
    icon: '🌿',
    description: 'Гидропонные купола с генно-модифицированными водорослями. Вырабатывают кислород.',
    requiresWorkers: true,
    workersPerLevel: 2,
    initialLevel: 1,
    baseCost: {
      metal: 30,
      energy: 15
    },
    production: {
      oxygen: 2.2
    },
    consumption: {
      energy: 2.5
    }
  },
  {
    id: 'habitat_module',
    name: 'Жилой модуль',
    icon: '🏠',
    description: 'Герметичный отсек жизнеобеспечения. Увеличивает лимит населения на +2 и привлекает 1 колониста при постройке.',
    requiresWorkers: false,
    workersPerLevel: 0,
    initialLevel: 2, // Старт: 2 модуля = лимит 4 (при 3 стартовых колонистах)
    popCapacityBonus: 2,
    popGainOnBuild: 1,
    baseCost: {
      metal: 45,
      oxygen: 20
    },
    production: {},
    consumption: {
      energy: 1.5
    }
  },
  {
    id: 'crystal_synth',
    name: 'Синтезатор кристаллов',
    icon: '🔮',
    description: 'Квантовый реактор высокого давления. Преобразует металл и мегаватты энергии в редкие кристаллы.',
    requiresWorkers: true,
    workersPerLevel: 2,
    initialLevel: 0,
    baseCost: {
      metal: 120,
      energy: 60,
      oxygen: 30
    },
    production: {
      crystals: 0.4
    },
    consumption: {
      energy: 8,
      metal: 3
    }
  }
];
    

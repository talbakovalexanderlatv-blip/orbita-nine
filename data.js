const GAME_CONFIG = {
  priceMultiplier: 1.18,
  maxOfflineSeconds: 8 * 3600, // 8 часов максимум
  oxygenPerColonist: 0.4,      // Потребление кислорода 1 колонистом в секунду
  lowEnergyPenalty: 0.3,       // При нехватке энергии производство работает на 30% (-70%)
  oxygenDeathTime: 30,         // Базовые секунд до гибели колониста при 0 кислорода
  cryoOxygenDeathTime: 60,     // Секунд до гибели при изученной «Крио-капсулы»
  manualMineAmount: 2,         // Металла за клик ручной добычи
  eventMinInterval: 45,        // Минимум секунд между событиями
  eventMaxInterval: 70,        // Максимум секунд между событиями
  maxLogEntries: 4             // Максимум записей в бортовом журнале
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
    initialLevel: 2,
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

const EVENTS = [
  {
    id: 'solar_flare',
    name: 'Солнечная вспышка',
    description: 'Выработка Энергии +100%, но помехи снижают добычу Металла на 25%.',
    type: 'good',
    duration: 20,
    modifiers: {
      production: {
        energy: 2.0,
        metal: 0.75
      }
    }
  },
  {
    id: 'micrometeorites',
    name: 'Микрометеориты',
    description: 'Микропробоины обшивки! Расход Кислорода увеличен на +50%.',
    type: 'bad',
    duration: 20,
    modifiers: {
      oxygenConsumptionMult: 1.5
    }
  },
  {
    id: 'rich_vein',
    name: 'Находка жилы',
    description: 'Буры наткнулись на богатый пласт руды: +60% к добыче Металла.',
    type: 'good',
    duration: 20,
    modifiers: {
      production: {
        metal: 1.6
      }
    }
  },
  {
    id: 'filter_malfunction',
    name: 'Сбой фильтров',
    description: 'Засор рециркуляторов: Оранжерея потребляет в 2 раза больше Энергии.',
    type: 'bad',
    duration: 15,
    modifiers: {
      buildingConsumption: {
        greenhouse: {
          energy: 2.0
        }
      }
    }
  },
  {
    id: 'enthusiasm_surge',
    name: 'Прилив энтузиазма',
    description: 'Высокий боевой дух экипажа: +25% к производству всех ресурсов!',
    type: 'good',
    duration: 20,
    modifiers: {
      allProductionMult: 1.25
    }
  }
];

const TECHS = [
  {
    id: 'reinforced_photocells',
    name: 'Усиленные фотоэлементы',
    icon: '🔋',
    description: 'Солнечные батареи вырабатывают на +50% больше Энергии навсегда.',
    effectText: '+50% к выработке ⚡ у Солнечных батарей',
    cost: {
      crystals: 15,
      metal: 50
    },
    effects: {
      buildingProduction: {
        solar_panel: {
          energy: 1.5
        }
      }
    }
  },
  {
    id: 'closed_air_loop',
    name: 'Замкнутый цикл воздуха',
    icon: '🌬️',
    description: 'Колонисты потребляют на 30% меньше Кислорода.',
    effectText: '-30% к потреблению 🫧 колонистами',
    cost: {
      crystals: 20,
      metal: 80
    },
    effects: {
      oxygenConsumptionMult: 0.7
    }
  },
  {
    id: 'plasma_drills',
    name: 'Плазменные буры',
    icon: '🔥',
    description: 'Буровые установки добывают на +50% больше Металла.',
    effectText: '+50% к добыче 🔩 у Буровых установок',
    cost: {
      crystals: 30,
      metal: 120
    },
    effects: {
      buildingProduction: {
        drill_rig: {
          metal: 1.5
        }
      }
    }
  },
  {
    id: 'cryo_capsules',
    name: 'Крио-капсулы',
    icon: '❄️',
    description: 'При нулевом Кислороде таймер до гибели колониста увеличивается с 30 до 60 секунд.',
    effectText: 'Таймер гибели при 0 🫧: 30с → 60с',
    cost: {
      crystals: 40,
      metal: 150
    },
    effects: {
      oxygenDeathTimeOverride: 60
    }
  },
  {
    id: 'quantum_synthesis',
    name: 'Квантовый синтез',
    icon: '⚛️',
    description: 'Синтезаторы кристаллов производят в 2 раза больше Кристаллов.',
    effectText: 'x2 к производству 💎 у Синтезаторов',
    cost: {
      crystals: 60,
      metal: 250
    },
    effects: {
      buildingProduction: {
        crystal_synth: {
          crystals: 2.0
        }
      }
    }
  }
];

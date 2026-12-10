# Монстры Lu4: Gamma

Статический справочник монстров для будущего раздела приложения. Источник —
`masterwork.wiki/lu4-gamma`, фильтр «Монстр» с дропом и точкой спавна
(`npc_type=0`, `has_drop=1`, `has_spawn=1`). В списке 998 записей.

## Скрипты

```bash
npm run monsters:scrape   # список + страницы NPC и спавна, с паузами и кэшем
npm run monsters:assets   # иконки и карта в public/
npm run monsters:build    # public/monsters/index.json + карточки
npm run monsters:check    # проверка полноты и локальности ресурсов
```

Пересобрать разобранные записи из уже скачанного HTML (без сети):

```bash
node scripts/reparse-monsters.mjs
```

Скрапер идёт по одной странице за раз, пауза по умолчанию 6–9 секунд.
Сырой HTML и отдельные `parsed/<id>.json` кэшируются, поэтому прерванный
запуск продолжается с того же места. Через страницу вики проходит реальный
Chrome с отдельным профилем: так проходят проверка браузера и запросы с
куками. Профиль лежит во временной папке, в репозиторий не попадает.

## Что лежит где

| Путь | Назначение | В git |
| --- | --- | --- |
| `data/masterwork/monsters/list.json` | список 998 монстров из поиска | да |
| `data/masterwork/monsters/raw/` | сырой HTML списка, NPC и спавна | нет |
| `data/masterwork/monsters/parsed/<id>.json` | разобранная запись | нет |
| `data/masterwork/monsters/parsed.json` | все записи одним файлом | да |
| `public/monsters/index.json` | компактный индекс для списка и фильтров | да |
| `public/monsters/<id>.json` | полная карточка, грузится по требованию | да |
| `public/monsters/map.jpg` | общая карта спавна | да |
| `public/icons-mw/` | иконки предметов, умений и монстров | да |

## Схема карточки

```jsonc
{
  "id": 5006,
  "kind": "monster",
  "name": "Bannerless Fletcher",
  "nameEn": "Bannerless Fletcher",
  "race": "Нежить",
  "level": 45,
  "location": null,
  "respawn": { "type": "interval", "text": "18 секунд ± 2 секунды", "seconds": 18, "varianceSeconds": 2 },
  "stats": { "hp": 1848, "mp": 1110, "pAtk": 715, "mAtk": 194, "pDef": 206, "mDef": 172, "accuracy": 75, "evasion": 78, "exp": 1941, "sp": 194 },
  "statsRaw": [{ "name": "HP / MP", "value": "1 848 / 1 110" }],
  "skills": [{ "name": "Undead", "level": "Ур. 1", "description": "…", "icon": "icons-mw/skill…png", "url": "…" }],
  "activeSkills": [{ "name": "Wind Strike", "level": "Ур. 2", "description": "…", "icon": "…", "url": "…" }],
  "drops": [{
    "id": 19308,
    "chance": 70,
    "items": [{
      "id": 57,
      "name": "Adena",
      "grade": "NG",
      "icon": "icons-mw/etc_adena_i00.png",
      "panelIcon": null,
      "url": "https://masterwork.wiki/lu4-gamma/item/57-adena",
      "count": { "text": "383 - 723", "from": 383, "to": 723 },
      "chance": 100,
      "effectiveChance": 70
    }]
  }],
  "spoil": [{ "id": null, "chance": null, "items": [{ "…": "то же самое" }] }],
  "spawn": {
    "image": "monsters/map.jpg",
    "width": 3004,
    "height": 3004,
    "points": [{ "top": 2298.31, "left": 1562.71, "x": 52.02, "y": 76.51 }]
  },
  "icon": "icons-mw/t_ic_undead_big.png",
  "url": "https://masterwork.wiki/lu4-gamma/npc/5006-bannerless-fletcher",
  "spawnUrl": "https://masterwork.wiki/lu4-gamma/npc/spawn/5006-bannerless-fletcher"
}
```

`chance` — шанс предмета внутри группы, `effectiveChance` — с учётом шанса
группы (`groupChance * chance / 100`). У спойла группы без общего шанса,
поэтому `effectiveChance` равен шансу предмета.

`spawn.points[].x/y` — проценты от ширины и высоты карты, `top/left` — исходные
пиксели. Карта одна на все локации, как на вики.

## Правила обновления

- Не менять `list.json` вручную: его собирает скрапер из поиска.
- После правок парсера запускать `reparse-monsters.mjs`, затем `monsters:build`.
- `monsters:build` падает, если какой-то иконки нет локально. Это защита от
  hotlink на вики; сначала запускается `monsters:assets`.
- `monsters:check` должен проходить на полном наборе: 998 карточек, у каждой
  дроп и хотя бы одна точка спавна.

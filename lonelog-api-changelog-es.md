# Changelog de la API de Lonelog

Este archivo registra la API pública de Lonelog de forma independiente al changelog general del plugin.

## v1.7.0

### Cambios
- Los helpers de escritura de progreso ahora emiten notación canónica de Lonelog 1.7.0:
  - `kind: "event"` sin contador escribe `[E:Name]`.
  - `kind: "event"` con `current` y `max` sigue aceptándose como entrada legacy de reloj de evento y escribe `[Clock:Name X/Y]`.
  - `progress.mutate.upsertInContent/File` reconoce etiquetas de reloj legacy `[E:Name X/Y]` y las reemplaza por `[Clock:Name X/Y]` canónicas.
  - `clock` y `track` requieren `current` y `max`; `timer` requiere `current`. Si faltan campos se lanza `LonelogApiError` con `INVALID_INPUT`.
- `partylog.mutate.upsertThreadInContent/File` ahora emite transiciones canónicas `[Thread:Name|Old>New]` al actualizar un Thread existente. Los Threads nuevos, los Threads sin estado anterior y los estados sin cambios emiten `[Thread:Name|State]`.
- Los resultados y eventos de mutación de Progress y Partylog exponen el tag canónico emitido.
- Las lecturas y escrituras de Resource Tracking siguen Lonelog 1.7.0 + Resource Tracking 1.2.0:
  - Los conteos de inventario usan `×N`, `×+N`, `×-N` y `×old>new`; los deltas se serializan como `[Inv:Name|×-1]`.
  - Las actualizaciones de propiedades usan `+valor`, `-valor` y `old>valor` (nunca `->` dentro de etiquetas).
  - `contains`, `owner` y `where` usan semántica canónica de categorías; mover contenedores emite `where:` en lugar de pares legacy de slots.
  - La riqueza se mantiene por dueño con `[Wealth:Owner|Currency N]`; `wealthTag` requiere dueño, mientras `upsertWealthInContent/File` puede inferir el dueño existente cuando no hay ambigüedad.
  - Las entradas de `listWealth` incluyen `owner` cuando existe; `listWealthByOwner` expone las carteras agrupadas.
  - `[Party:Name|Currency N]` de Partylog mantiene recursos con dueño, mientras `[Party:Currency N]` sigue siendo legible.
- Las lecturas y escrituras de Dungeon Crawling siguen Lonelog 1.7.0 + Dungeon Crawling 1.2.0:
  - Las escrituras de salas emiten etiquetas canónicas `[R:ID|status:…|level:…|description|exits:…]`; `status:` y `exits:` son categorías y `level:` es opcional.
  - `LonelogApiRoomTagInput` acepta `level`, y las salidas direccionales como `N:2` se normalizan a `N R2`.
  - Las etiquetas posicionales legacy v1.1.0 (`[R:ID|status|description|exits DIR:ID]`) siguen siendo legibles: los términos de estado se detectan desde el vocabulario del add-on, las salidas direccionales se normalizan y los valores restantes pasan a la descripción. Los helpers de escritura nunca emiten etiquetas posicionales.
  - Las etiquetas multilínea de sala se reconocen al hacer upsert o mutar salas.

### Compatibilidad
- La API pública sigue en v1. Las etiquetas legacy de inventario, riqueza y party siguen siendo legibles; los helpers de escritura solo emiten notación canónica.
- `resources.serialize.wealthTag` ahora requiere `owner` para no emitir una etiqueta legacy sin dueño.
- Las llamadas existentes a `kind: "event"` con `current`/`max` siguen siendo válidas y `current` es opcional para declaraciones de evento.

## v1.6.1

### Agregado
- API pública inicial v1 expuesta mediante `plugin.api`
- APIs base de parsing, tokenización, settings y apertura de vistas
- `capabilities.get()` para descubrimiento machine-readable de features
- `info.get()`, `info.getModules()` y `info.getStabilityPolicy()`
- Contrato público de errores con códigos estables
- Sistema público de eventos para hooks generales y de mutación de dominio
- Módulos de API para Dungeon, Resources, Combat, Progress y Partylog
- Salidas JSON-friendly para Lonelog, Partylog, Dungeon, Resources, Combat y Progress
- Capa unificada de adapters:
  - `adapters.content(...)`
  - `adapters.file(...)`
  - `adapters.activeFile()`
- Helpers finos de lectura:
  - `progress.getLatestTrack(...)`
  - `dungeon.getLatestRoom(...)`
  - `partylog.getOpenThreads(...)`
  - `partylog.getActiveGoals(...)`
  - `partylog.getPartyResource(...)`
- Write API para Progress
- Write API profunda para Resources
- Write API parcial para Dungeon
- Write API parcial expandida para Combat con targeting por encounter y update/remove de combatants
- Write API parcial expandida para Partylog con targeting por bloque y upserts estructurados

### Notas de estabilidad
- `progress` y `resources` se consideran **completos para el alcance v1**
- `dungeon`, `combat` y `partylog` siguen siendo **parciales** y se espera que crezcan en la próxima iteración de la API
- `parse`, `json`, `tokenize`, `info`, `capabilities`, `settings`, `views` y `adapters` son superficies públicas de lectura/soporte, no de escritura

### Dirección de migración recomendada
- Prioriza `json.*` para consumo externo serializado
- Prioriza `adapters.*` para integraciones centradas en nota
- Preferí capability checks antes que suposiciones basadas en strings de versión

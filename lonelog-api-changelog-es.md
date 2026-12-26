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

### Compatibilidad
- La API pública sigue en v1. No hay cambios rompedores en la entrada: las llamadas existentes a `kind: "event"` con `current`/`max` siguen siendo válidas y `current` es opcional para declaraciones de evento.
- Las etiquetas legacy siguen siendo legibles en las notas del usuario; los helpers de escritura solo emiten notación canónica.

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

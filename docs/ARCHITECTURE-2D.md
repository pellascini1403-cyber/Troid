# Arquitectura 2D — Troid

> **Estado:** implementada en el Prompt 4 (pasos S0–S11; [bitácora](PROMPT4-LOG.md)) y ampliada en el **Prompt 5** (pasos S12–S20; [bitácora](PROMPT5-LOG.md): entrada unificada, controles táctiles por gestos, HUD, magia, cartas, botellas, interacción, idioma y ajustes persistentes), el **Prompt 6** (S21–S32; [bitácora](PROMPT6-LOG.md): mundo, guardado, jefe) y el **Prompt 7** (S33–S44; [bitácora](PROMPT7-LOG.md): el *pipeline* de arte, [ART-PIPELINE-2D](ART-PIPELINE-2D.md)) · **Fecha:** 2026-10-07 · **Fase:** vertical slice jugable en 2D con PixiJS v8 por teclado, táctil y mando; Three.js retirado; *placeholders* abstractos —el arte final no está en el repositorio—.
> Este documento conserva el diseño; donde la implementación se apartó de él, la desviación está anotada en el apartado (*«Implementado: …»*) y en la bitácora.
> Qué se construye: [GAME-SPEC-2D](GAME-SPEC-2D.md) · En qué orden y qué se conserva: [MIGRATION-2D](MIGRATION-2D.md) · Registro de decisiones: [ADR-0003](adr/0003-arquitectura-2d-definitiva.md).
>
> **Relación con [ARCHITECTURE.md](ARCHITECTURE.md):** sus principios, el bucle de 60 Hz, el modelo de datos, el sistema de eventos y la regla de pruebas **siguen vigentes**.
> Este documento **sustituye** lo que ese describe sobre Three.js, glTF, la cámara 3D, el pipeline de modelos, los presupuestos de render y los puntos de reemplazo del lado de la vista.
>
> Leyenda: ✅ verificado en esta sesión (código, medición o *benchmark*) · 📐 valor de diseño que vive en datos · ⚠️ no verificado todavía (se comprueba en el *spike* del Prompt 4 o en dispositivo).

---

## 1. Principios

1. **La simulación no sabe que existe un renderizador.** Todo lo que decide el resultado del juego es TypeScript puro, determinista y ejecutable sin navegador. PixiJS y el DOM solo existen en la capa de vista. **Determinista quiere decir el mismo resultado en cualquier motor de JavaScript, no solo en el que lo grabó** (Prompt 22, [§18](#18-la-partida-completa-y-el-determinismo-entre-motores-prompt-22)): la simulación no pide al motor `Math.sin`, `Math.cos`, `Math.atan2`, `Math.hypot`, `Math.pow`, `Math.exp`… ni `**`, cuyo último bit cada motor decide por su cuenta; usa `core/dmath.ts`.
2. **PixiJS es la capa de presentación.** Dibuja lo que la simulación publica (`ActorViewState` + eventos); nunca decide gameplay ni escribe en la simulación.
3. **Los datos mandan.** Enemigos, habilidades, cartas, botellas, salas, VFX, sonidos y textos son `*Definition` (objetos tipados); añadir contenido es añadir datos.
4. **Todo asset es reemplazable sin tocar gameplay.** Sprites, animaciones, VFX, audio y UI se enlazan por **id lógico**; el gameplay habla en estados y anclas lógicos, nunca en archivos, fotogramas ni rutas.
5. **Mobile-first.** Cada decisión visual se valida a tamaño de teléfono; los presupuestos se **miden** (no se suponen).
6. **Nada se queda vivo sin dueño.** Listeners, timers y recursos GPU se registran en un `DisposableStore` / `Scheduler` con propietario; descargar una sala o cerrar el juego los libera. Hay tests que lo comprueban.
7. **Determinismo.** Simulación a 60 Hz fijos, azar solo por `Rng`, tiempo solo por `Scheduler`; la vista usa su propio tiempo real y su propio azar.
8. **El mundo va en el *canvas*; la interfaz va en el DOM.** HUD, controles táctiles, iconos de interacción y overlays son DOM (§8).
9. **Cero asignaciones por frame en régimen estable** en los caminos calientes (pooling, arrays preasignados).
10. **Orden de prioridad de diseño:** movimiento › combate › exploración › progresión › HUD › VFX › audio › contenido.

---

## 2. Capas y reglas de dependencia

```
┌──────────────────────────────── app/ (raíz de composición, navegador) ──────────────────────────────┐
│  VISTA / PLATAFORMA (pueden usar pixi.js, DOM, WebAudio, Capacitor)                                  │
│  render/  assets/  vfx/  audio/  ui/  debug/        input/sources/ (teclado, táctil, gamepad)        │
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│  PRESENTACIÓN PURA (datos y matemática de presentación, sin Pixi ni DOM)                            │
│  presentation/  (vocabulario lógico, SpriteSetDefinition, VfxDefinition, palette, viewport, animation)│
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│  SIMULACIÓN (TypeScript puro, sin pixi, sin DOM, determinista, headless)                            │
│  gameplay/ player/ combat/ abilities/ progression/ enemies/ bosses/ interaction/ world/ save/ i18n/ │
│  input/ (InputFrame, bindings, gestures/)   camera/ (CameraRig: matemática)                         │
├──────────────────────────────────────────────────────────────────────────────────────────────────────┤
│  core/  (math, EventBus, Scheduler, StateMachine, Pool, Rng, Observable, lifecycle, tiempo, log)    │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
        content/  (instancias de *Definition: datos del juego)        tools/  (E2E, atlas, validadores)
```

| Módulo | Responsabilidad | Capa | Estado |
|---|---|---|---|
| `core/` | utilidades base | base | ✅ A |
| `presentation/` | vocabulario lógico (`AnimState`, `AnchorId`, *fallbacks*), `SpriteSetDefinition`, `VfxDefinition`, `RoomArtDefinition`, `palette`, matemática de viewport y de selección de fotograma | pura | B (nace de `models/`) |
| `gameplay/` | `GameSession`, orden del tick, `Actor`, `SimEntity`, flujo de muerte, transiciones, eventos | sim | B |
| `player/` | `Player`, `PlayerController` (FSM), `PlayerCombat`, `PlayerBody` (agachado), tuning, definición | sim | B |
| `combat/` | `AttackDefinition`, `Combatant`, `CombatSystem`, `Health`, geometría de hitboxes, proyectiles | sim | D (rescata el WIP) |
| `abilities/` | `SkillDefinition/Runtime`, `CardDefinition/Loadout`, `Magic`, `BottleSet`, `ModifierStack` | sim | D |
| `progression/` | `AbilitySystem` (posesión de habilidades), `Requirement`, `WorldFlags` | sim | A + D |
| `enemies/` · `bosses/` | `EnemyDefinition`, `Enemy`, `EnemyBrain` (FSM); contratos de jefe | sim | D |
| `interaction/` | `Interactable`, `InteractionSystem` | sim | D |
| `world/` | colisión, `RoomDefinition`, `RegionDefinition`, `RoomRuntime`, constructores | sim | A + B + D |
| `input/` | `InputFrame`, `bindings`, `InputManager`, `gestures/` (reconocedor táctil **puro**); `sources/` (plataforma) | mixto | B |
| `camera/` | `CameraRig` (matemática pura, sin pose 3D) | sim | B |
| `i18n/` | traductor y catálogos | pura | D |
| `save/` | `SaveData`, `SettingsData`, migraciones, adaptadores de almacenamiento | pura | D |
| `content/` | instancias de definiciones | datos | B |
| `render/` | `Renderer2D`, capas, vistas de sala y de actores, adaptador de cámara, efectos de pantalla | vista | C → D |
| `assets/` | carga y caché de atlas, validador de *sprite sets*, texturas procedurales | vista | C → D |
| `vfx/` | `VfxSystem`, `VfxDirector`, emisores | vista | D |
| `audio/` | motor WebAudio, director de eventos, música | vista | D |
| `ui/` | HUD, controles táctiles, prompts, overlays, *skins* | vista | D |
| `debug/` | panel oculto, *tuning*, overlays de colliders/hitboxes | vista | A + B |
| `app/` | `Game2D` (composición), `GameLoop`, opciones, arranque | plataforma | B |

### 2.1 Reglas de dependencia (las comprueba `tests/unit/architecture.test.ts`)

Las **existentes** ✅ se mantienen: `core` no importa de nadie · la simulación no importa vistas ni globals del DOM · solo `app/` y `content/` importan `content/` · nada de `setTimeout`, `setInterval`, `requestAnimationFrame`, `Math.random`, `Date.now`, `performance.now`, `window`, `document`, `navigator`, `localStorage` ni `addEventListener` en la simulación · **(Prompt 22) ninguna función trascendente de `Math` ni el operador `**` en `gameplay`, `player`, `combat`, `abilities`, `enemies`, `interaction`, `world`, `progression` y `core`** (salvo las ayudas de la cámara de `core/math.ts`, que la simulación no lee): se usa `dsin`, `dcos`, `datan2` y `dhypot` de `core/dmath.ts`.

Se **añaden** (Prompt 4, paso S4; están en MIGRATION-2D §6):

| Regla | Motivo |
|---|---|
| `pixi.js` solo en `render/`, `assets/`, `vfx/`, `debug/` y `app/` | PixiJS es presentación |
| `three` prohibido en todo el repositorio | Three.js sale de la arquitectura |
| `ui/` no importa `pixi.js` ni `render/` | el HUD es DOM y no depende del renderer |
| `render/`, `vfx/`, `assets/` no importan `ui/` | la vista del mundo no conoce la interfaz |
| `presentation/` e `i18n/` solo importan `core/` | datos puros, testeables en Node |
| ningún literal de texto de interfaz asignado a `textContent`/`innerText`/`innerHTML` en `ui/` | localización desde el principio (§9) |

> **Implementado en el Prompt 5:** todas estas reglas se cumplen y las comprueba `tests/unit/architecture.test.ts`, que en el Prompt 5 ganó: `abilities/`, `interaction/`, `save/`, `i18n/` y `input/` (salvo `input/sources/`, plataforma) entre los módulos **puros** (sin Pixi, sin DOM, sin globales) · `ui/` no importa `pixi.js` ni `render/` (el HUD, el icono de interacción, los controles táctiles y el menú son DOM) · solo `app/` y `content/` importan `content/` · los catálogos `es.json`/`en.json` tienen las mismas claves y parámetros, **ningún texto idéntico** entre ambos y **ninguna clave huérfana** (cada clave aparece como literal en `src/`; las claves de datos se escriben `*Key:`).

---

## 3. Estructura de carpetas propuesta

`[A]` conservar · `[B]` adaptar · `[C]` reemplazar · `[D]` nuevo. Se detalla archivo a archivo en MIGRATION-2D §3.

```
src/
├─ core/                       [A]  EventBus · Scheduler · StateMachine · Pool · Rng · Observable · lifecycle · math · time · log · ids
├─ presentation/               [B]  (nace de models/) — PURO, sin Pixi ni DOM
│   ├─ vocabulary.ts                AnimState · AnchorId · fallbacks · one-shot
│   ├─ SpriteSetDefinition.ts  [D]  manifiesto de sprites (clips, fases, anclas, escala de arte)
│   ├─ animation.ts            [D]  selección de clip y fotograma (por tiempo y por fase)
│   ├─ viewport.ts             [D]  proporción, px por metro, barras, resolución
│   ├─ worldTransform.ts       [D]  cámara → pivote/escala del contenedor del mundo
│   ├─ VfxDefinition.ts        [D]
│   ├─ RoomArtDefinition.ts    [D]  capas de parallax, props, luz (separado de la colisión)
│   └─ palette.ts              [D]  tokens de color (GAME-SPEC-2D §3.2)
├─ gameplay/                   [B]  GameSession · SimServices · SimEntity · Actor · actorViewState · events
│   ├─ DeathFlow.ts            [D]
│   └─ RoomTransition.ts       [D]
├─ player/                     [B]  Player · PlayerController · MovementTuning · PlayerDefinition · playerAnimation
│   ├─ PlayerCombat.ts         [D←WIP]
│   └─ PlayerBody.ts           [D]  altura de pie/agachado, espacio para levantarse
├─ combat/                     [D←WIP]  AttackDefinition · Combatant · CombatSystem · Health · hitboxGeometry · Projectile
├─ abilities/                  [D]  SkillDefinition · SkillRuntime · CardDefinition · CardLoadout · Magic · BottleSet · BottleEffects · ModifierStack
├─ progression/                [A]  AbilitySystem   (+ [D] Requirement · WorldFlags)
├─ enemies/                    [D]  EnemyDefinition · Enemy · EnemyBrain · archetypes/inkSlime
├─ bosses/                     [D]  solo contratos hasta el Prompt 6
├─ interaction/                [D]  Interactable · InteractionSystem
├─ world/                      [B]  collision [A] · RoomDefinition [B] · builders [A] · RegionDefinition [D] · RoomRuntime [D]
├─ input/                      [B]  InputFrame · bindings · InputManager
│   ├─ gestures/               [D]  TouchGestureRecognizer (PURO) · TouchConfig
│   └─ sources/                     KeyboardMouseSource [A] · TouchSource [D] · GamepadSource [D]   (plataforma)
├─ camera/                     [B]  CameraRig (sin pose 3D)
├─ i18n/                       [D]  translator · locales/es.json · locales/en.json
├─ save/                       [D]  SaveData · SettingsData · migrations · StorageAdapter(s)
├─ content/                    [B]  player · abilities · skills · cards · bottles · enemies · rooms/ · sprites · vfx · audio
├─ render/                     [C→D]  Renderer2D · layers · RoomView2D · ParallaxLayer · ActorSprite · ProceduralActor · ActorViews · CameraAdapter2D
├─ assets/                     [C→D]  SpriteAssetManager · atlasLoader · validateSpriteSet · proceduralTextures
├─ vfx/                        [D]  VfxSystem · VfxDirector · emitters · LightField · ScreenFx (fase I)
├─ audio/                      [D]  AudioEngine · AudioDirector · MusicDirector · manifest
├─ ui/                         [D]  hud/{HudModel,HudView,layout,art,artGeometry,barLayout,png/} · touch/{TouchControls,PointerRouter,layout} · prompts/ · overlays/ · skins/
├─ debug/                      [A/B]  DebugPanel · DebugState · DebugActions · TuningInspector · FpsMeter · ColliderOverlay [B→Pixi]
└─ app/                        [B]  Game2D [D] · GameLoop [A] · dom [A] · options [B] · main [A] · labs/spriteLab [D]
tests/   unit/ integration/ e2e/ helpers/            tools/  e2e/ · atlas/ (validación)
```

Módulos que **no** existen en la carpeta hasta que se necesiten: `bosses/` (contratos en el Prompt 4, implementación en el 6), `save/` (contratos en el 5, implementación en el 6), `audio/` (arquitectura ahora, motor en el 5/7).

> **Estado real tras el Prompt 5.** `abilities/` = `Magic · BottleSet · CardLoadout (con `CardDefinition`) · SkillDefinition · SkillRuntime` (`ModifierStack` y `BottleEffects` **no existen**: no hay mejoras ni más efectos que `heal`; llegan cuando los necesite una mejora real). `interaction/` = `Interactable · InteractionSystem`. `input/` = `InputFrame · InputManager · bindings · glyphs · gestures/{TouchGestureRecognizer, TouchConfig} · sources/{KeyboardMouseSource, TouchSource, GamepadSource, VirtualPad}`. `ui/` = `hud/{HudModel, HudView, layout} · touch/{TouchControls, layout, art, TouchEditor, TouchPreview} · prompt/InteractionPrompt · settings/{PauseButton, SettingsMenu} · overlays/{DeathOverlay, deathOverlayModel} · icons · safeArea` (no hay `skins/` todavía). `save/` = `SettingsData · SettingsStore · StorageAdapter` (**solo ajustes**; el progreso es del Prompt 6). `app/` = `Game2D · GameLoop · devTools · storage · dom · options · main · labs/`. `gameplay/` ganó `PlayerStatus` y `Projectile`.

> **Estado real tras el Prompt 6.** `world/` = `RoomDefinition · WorldDefinition · worldGraph · validateRoom · builders · collision`. `gameplay/` ganó `RoomTransition · HazardSystem · Seal · progress` (captura y restauración del progreso) y `DeathFlow` pasó a volver al *checkpoint*. `enemies/` ganó `Guardian · GuardianDefinition`: **el jefe es una entidad propia; no existe `bosses/`**. `camera/` ganó `cameraZones`. `save/` = `ProgressData · ProgressStore · SafeStore · SettingsData · SettingsStore · StorageAdapter` (progreso **y** ajustes sobre un único almacén seguro). `input/` ganó `remap`; `audio/` = `volume` (**solo el volumen maestro preparado: no hay motor de audio**). `ui/` ganó `hud/{BossBarModel, BossBarView, bossBarLayout}` y `overlays/{TransitionOverlay, transitionOverlayModel}`. `render/` ganó `GuardianView · SealView · LateView`. `app/` ganó `progressRecorder · effects · bossViews · testHooks`. `content/` ganó `world` y `rooms/{r1Gate, r2Hall, r3Chamber, r4Sanctum}`. **No existen** `RegionDefinition`, `bosses/`, un motor de audio ni `CapacitorPreferencesAdapter` (Prompt 7).

> **Estado real tras el Prompt 7** (el *pipeline* de arte; el arte, no). `presentation/` (pura) ganó `artContract · artManifest · artAtlas` (el manifiesto de datos y su validación: escala, pivote, clips con alias, anclas, etiquetas), `visualSource` (qué se dibuja en cada estado: `chooseSource`, los sustitutos explícitos `STAND_INS`), `pictureBounds` (la caja **del dibujo**, separada de las del cuerpo), `labModel` (la línea de tiempo de un clip), `vfxContract` (21 disparadores y sus techos), `audioCues` (17 señales), `environment` (13 capas, 10 roles, el plan de teselas y las 26 ranuras que piden las salas) y `stressModel` (presupuestos y escenas de la prueba de estrés). `assets/` ganó `artLibrary` (índice → paquetes → páginas con la política `boot`/`zone`/`lazy` y la cuenta de bytes; genérica, probada sin Pixi) y `artIO` (el navegador y las texturas de Pixi). `render/` ganó `PlayerVisual` (el conmutador *placeholder* ↔ arte: el *placeholder* está siempre; el arte se pone **estado por estado**) y `ActorSprite.bounds`. `audio/` ganó `AudioDirector` (traduce 17 eventos del juego a señales; **no hay motor**). `content/` ganó `visuals` (dónde se declara el arte real del protagonista —paquete `player`, *sprite set* `hero`— y los 15 clips que debe traer). `app/` ganó `art` (el *chunk* de arte, que una página sin arte nunca descarga), `labs/{playerLab, artStressLab}` y, en `testHooks`, `boxes`, `cues` y `parallax`. Fuera de `src/`: `art/` (el arte **autoral**: índice y manifiestos, hoy solo el hueco `awaiting-art` del protagonista) → `npm run assets:pack` → `public/art/` (generado: atlas sin pérdida) y `tools/assets/` (`build · cli · inspect · maxrects · missing · pack · png · sheet · verify`); `npm run build` ejecuta `assets:check`, así que **el arte roto no compila**.
>
> **Reglas nuevas** (`tests/unit/architecture.test.ts`): la simulación solo importa de `presentation/` su **vocabulario** (estados, nombres de anclas, el `ActorViewState` que escribe) —**ni una línea de lo que dibuja**—, de modo que la imagen (más grande, más pequeña o ausente) **no puede** cambiar lo que el héroe pisa, recibe o hace; las cuatro cajas del héroe (qué se ve · qué choca · qué se hiere · qué golpea) se publican por separado (`state().boxes`). Los contratos de VFX, audio y entorno son **datos + una función pura que los comprueba**, no prosa. **No existen** todavía: el dibujo de las salas con imágenes, los *flipbooks* de VFX, el motor de audio ni, por supuesto, el arte del protagonista (0 de 15 clips).

> **Estado real tras el Prompt 8, fase B** (R1 vestida). Sin tocar las capas: `presentation/` ganó `roomScene` (el formato de la escena de una sala: siete capas, colocaciones en metros de la capa) y `roomPlan` (el planificador **puro**: reparte `RoomDefinition.solids` en teselas enteras y un resto recortado —nunca escalado—, remates solo en bordes expuestos, bordes en los lados abiertos, plataformas, columna de puerta, bandas de parallax con la altura que pide la cámara); `environment` entiende `role:decor`, las etiquetas `grid:CxR`, `rise:`, `reach:`, `blend:add`, `layer:` y la parte `glow` de las puertas. `assets/artLibrary` expone `scene(pack, room)`. `render/RoomArtView` (en el *chunk* de arte) dibuja la sala **encima del *blockout***, que cede por ranura. `app/Game2D` vigila que la sala siga siendo la misma al terminar de cargar y no hace nada si no hay arte. `tools/assets/build` empaqueta con `atlasMode: "shared"` (los fotogramas de todos los *sprite sets* comparten páginas) y copia las escenas; `tools/art/` (nuevo) es el **pintor** del escenario (`npm run art:build`): el arte de las ruinas se genera con código, píxel a píxel, con una luz y una paleta únicas, y se versiona ya pintado en `art/`. La simulación no importa nada de esto: **el arte sigue siendo una piel** (la colisión es `RoomDefinition.solids`).

> **Estado real tras el Prompt 8, fase C** (R2 vestida). `roomPlan` ganó `planHazards` (una fila de celdas del arte a lo largo de cada zona que hiere, desde su suelo) y `planInteractables` (dónde van el santuario, la palanca y el objeto, y de qué variante es el objeto: `interactiveVariant` lee **lo que da** de los datos de la sala); `environment` ganó `variant:`, `PICKUP_FLOAT` y 14 ranuras (eran 12). `RoomArtView` dibuja las espinas y, por cada interactuable, un `ArtInteractable` que **sigue lo que dice la simulación** (presente / ausente, encendido) a través de `InteractableViews.cover`; `RoomView2D.cover` cede también las zonas que hieren. `ArtLibrary.hold` devuelve **la carga en curso** a una segunda petición (la sala no se viste a medias) y `Game2D.dressRoom(serial)` ignora un recubrimiento que ya no es para el *blockout* que hay. Una guarda avisa si el borde superior de una pieza del primer plano puede verse. `tools/art` aprendió a pintar tubos (`SilhouetteLayer.tube`) y gana el paquete de R2 (`ruins-roots`). La simulación sigue sin importar nada de esto.

> **Estado real tras el Prompt 8, fase D** (R3 vestida). `roomPlan` ganó `planSeals` (dónde cuelga el sigilo de cada sello, a la altura de `sealSigilY`, y qué falta por ranura) y `environment` entiende `role:seal`. El sello es una **entidad** (la sala la hace nacer), así que su arte no cabe en una escena: `RoomArtView` crea un `ArtSeal` por sello y `SealView.dress(art)` lo cuelga de la vista del sello (`EntityViews.each(kind, fn)` encuentra las vistas de un tipo); el arte **lee los mismos tres números que leía el *blockout*** (`rejected`, `opacity`, `broken`) y no decide nada; las formas del *blockout* se ocultan —no se destruyen— y vuelven en el mismo fotograma si el arte se limpia. `Game2D.dressRoom` conoce un sello por el id de los **datos de la sala** (`def.id`), no por el de la entidad. La puerta del sello y la carta usan lo que ya existía (`material:seal`, `variant:card`). `tools/art` gana el paquete de R3 (`ruins-seal`, 96 px/m) y la composición `r3_chamber`. La simulación sigue sin importar nada de esto.

> **Estado real tras el Prompt 8, fase E** (R4 vestida). **Ningún cambio en `src/`**: R4 usa lo que las fases B–D ya enseñaron (puertas de `gate` que se cierran con la pelea, un `rest`, un `pickup` de `variant:rune`, dos salidas). `tools/art` gana el paquete de R4 (`ruins-sanctum`: todo lo monumental en la capa de detrás a 40 px/m, lo del plano del héroe a 96) y la composición `r4_sanctum`, hecha en metros de la capa de paralaje; con ella las 14 piezas obligatorias del entorno están entregadas y la lista de lo que sigue siendo *blockout* del entorno queda vacía. La simulación sigue sin importar nada de esto.

> **Estado real tras el Prompt 8, fase F** (el Custodio de Tinta). **La lógica del jefe no cambia** (36 de vida, FSM, ataques, avisos, daño, fase 2, puertas, *checkpoint*, persistencia): solo qué se ve. `presentation/bossArt` (puro) lee las etiquetas `boss:<lookId>` / `part:<nombre>` de un paquete de la categoría `enemies` y valida que estén todas las partes (`bossArtIssues`, que usa `assets:check`); `RoomArtView` entrega las partes completas por `lookId` en `RoomArtCoverage.guardians`; `GuardianView.dress(art | null)` cuelga los *sprites* donde estaban las formas (se ocultan, no se destruyen) y los alimenta con **los mismos números** que la pose (cuerpo, destello, ojo, fotograma de la cresta, esquirlas, charco). `Game2D` viste al jefe al vestir la sala y al nacer su vista (que puede ser una `LateView`). Y `roomScene` gana `Placement.whenSet` / `whenClear`: una pieza de la escena que sigue una bandera del mundo (aparece y se va con un fundido); `RoomArtView.update(dt, isSet)` recibe una función de **lectura** —el decorado nunca puede poner una bandera—. La simulación sigue sin importar nada de esto.

> **Estado real tras el Prompt 8, fase G** (el Ink Slime). **La lógica de los enemigos no cambia**: solo qué se ve. `presentation/enemyArt` (puro, gemelo de `bossArt`) lee las etiquetas `enemy:<lookId>` / `part:<nombre>` de un paquete `enemies` y valida las partes y las dos anclas del cuerpo (`enemyArtIssues`, que usa `assets:check`); `RoomArtView` entrega las criaturas completas por `lookId` en `RoomArtCoverage.creatures`; `ProceduralActor.dress(art | null)` cuelga los *sprites* donde estaban las formas (se ocultan, no se destruyen) y los alimenta con **los mismos números** de la pose (`evalPose`: cuerpo, ojos, sigilo, cerda, charco); `Game2D` viste a cada enemigo al vestir la sala y al nacer su vista. `ProceduralActor` sigue siendo **la** vista de las criaturas de tinta: el arte pone las imágenes y la pose procedural sigue deformándolas (la simulación no tiene un estado «agotado» en el vocabulario de clips, y la pose ya lo resuelve). La simulación sigue sin importar nada de esto.

> **Estado real tras el Prompt 8, fase H** (la luz). **La lógica del juego no cambia** (un solo evento nuevo de la simulación, `skill:castStarted`, que **solo avisa**: el *Spirit Bolt* empieza a prepararse; nada depende de él). Los efectos eran datos con formas dibujadas por código; ahora **el arte puede pintar las formas y las secuencias**: `presentation/vfxArt` (puro) lee las etiquetas `vfx:shape` / `vfx:seq` y valida los paquetes (`vfxArtIssues`, `vfxCoverageIssues`, que usa `assets:check`); `assets/vfxArtAtlas#createArtVfxAtlas` construye el `VfxAtlas` **encima del propio del juego** (las formas del arte solo si son las diez y están en una página; las secuencias, cada una con todos sus fotogramas) y `Game2D` lo adopta tras `art.start()` reconstruyendo los efectos (`?vfx=procedural` lo impide); `VfxSystem` juega los `FlipbookVfx` (`kind: 'flipbook'`: su vida es la del dato, cuentan como un *sprite*, se colocan por el pivote del arte; sin la secuencia **no se juegan** y no es el presupuesto) y tiene **tres sitios** donde dibujar *sprites* con un solo presupuesto: delante, la tinta y **`fxBack`**, la capa aditiva nueva **detrás de los actores** (en el contrato del entorno). El director gana cuatro disparadores (`boltCharge`, `checkpoint`, `abilityGained`, `sealBroken`) y **la luz que lleva el héroe** (`AMBIENT_CONTRACT`: una mota cada tanto mientras la magia está alta). `ProjectileView` y `GuardianMarks` (los avisos del jefe en el suelo) se dibujan con el arte; sin él, con las formas, como siempre. La simulación sigue sin importar nada de esto (lo vigila `architecture.test.ts`).

> **Estado real tras el Prompt 8, fase I** (la luz del mundo y la atmósfera). **La lógica del juego no cambia** (ni un evento nuevo: la luz y la atmósfera escuchan los que ya había) y **no se añade ninguna capa a la escena ni ningún filtro**: la luz va en `fxBack` (ya existía desde la fase H) y la atmósfera en `screen`, bajo las barras. `presentation/lighting` (puro, sin Pixi) dice **qué luces hay en cada fotograma** (`collectLights`: el héroe, el charco de su suelo, cada rayo en vuelo, el Custodio y los enemigos despiertos) a partir del estado **interpolado** que las vistas ya leen (`LightFrame`: el héroe, `session.entities` y la sonda del suelo que hace `Game2D` con `session.collision`; **solo leen**), con un **contrato** (`LIGHT_CONTRACT`: techo por clase, radio, luz apilada máxima, capacidad por perfil, la luz del héroe cede ante el aviso de un enemigo) y su gemelo para los **pulsos** (`LightPulse`, `PULSE_CONTRACT`). `vfx/LightField` dibuja con *sprites* pooled de la forma `glow` del atlas de efectos, aditivos, que se hacen una vez y se mueven y se tiñen (nada se asigna al jugar). `VfxDirector` gana un parámetro opcional, `onFire(trigger, spawn)`, por el que `app/effects.ts` pide el pulso de luz del disparador (que **no cuenta en el presupuesto de los efectos**). `presentation/atmosphere` (puro) es la función de la viñeta y su contrato (`ATMOSPHERE_CONTRACT`: esquinas ≤ 0.72, mitad de un borde ≤ 0.34); `vfx/ScreenFx` la dibuja con **seis *sprites* de una textura** procedural de 128² (`vignetteTexture`, alfa calculado píxel a píxel por la misma función) y escucha `player:hurt`, `ability:unlocked`, `checkpoint:set`, `boss:started|phase|defeated`, `room:loaded` y `death:respawned`. El **tiempo de los efectos** manda: con `dt = 0` (solo una herramienta lo para, el menú del jugador no) luces y atmósfera se **plantan** en su valor. Los datos (`content/lights`, `content/atmosphere`) son editables sin tocar código y `lightIssues` / `pulseIssues` / `atmosphereIssues` son pruebas. `?light=off` los deja sin crear (`effects.lighting` y `effects.screen` son `null`) y el juego es el de antes. Los *hooks* `state().lights | screen` y `advanceEffects(s)` los leen para los E2E. La simulación sigue sin importar nada de esto (lo vigila `architecture.test.ts`).

> **Estado real tras el Prompt 8, fase J** (el arranque y la regresión). **La lógica del juego no cambia.** El arte son imágenes que llegan después del primer fotograma, y hasta ahora un arranque en frío enseñaba el *blockout* (rectángulos y una cápsula) los 3–8 s que tardaran en llegar. Ahora **la página es el telón** (`#boot-curtain` en `index.html`: CSS puro, el negro del juego y una luz que respira, desde el primer pintado) y `app/curtain.ts` (solo DOM) lo levanta. `Game2D` decide al construirse si espera (`wantsCurtain`: una página de jugador, con telón y con arte que pueda llegar; **no** `?hooks=1`, ni `?paused=1`, ni un juego sin arte): mientras espera (`veiled`) **no corre ni un *tick*** y los efectos y el arte se piden **al instante** (no a los 2 s en reposo: detrás del telón no se ve nada); el telón se levanta cuando la primera sala está vestida (`art`; `no-art` si el arte no tenía nada para ella), si el arte falla (`art-failed`) o a los **10 s** (`timeout`), y deja la razón en `<html data-boot>`. Un seguro en la propia página (20 s) y `main.ts` (laboratorios, un juego que no se puede construir) lo quitan pase lo que pase. `bench:bundle` define ahora el **arranque en frío** por una marca (`performance.mark('troid:cosmetics')`, el instante en que el juego pide sus partes cosméticas) y no por una ventana de tiempo: 195.8 KB gz de código de primer fotograma, 41.1 KB de *chunks* cosméticos que se piden detrás del telón y 2746 KB de PNG que la primera imagen espera. Los escenarios `fallbacks` (la misma partida con todas las pieles, sin arte de archivos y sin nada: el resultado es idéntico) y `boot` (cuatro arranques en frío sin ganchos: rápido, lento, arte rechazado y arte colgado) son la regresión de todo esto.

---

## 4. Contrato simulación → vista

Es lo que hace posible reemplazar sprites, animaciones y renderer sin reescribir gameplay. **No cambia**: solo se **amplía** (campos y eventos nuevos, sin retirar ninguno salvo `z`).

### 4.1 `ActorViewState` ✅ (se amplía)

```ts
interface ActorViewState {
  prevX; prevY; x; y;            // centro de los pies, tick anterior y actual (interpolación)
  facing: 1 | -1;
  anim: AnimState;               // estado LÓGICO: 'idle' | 'run' | 'attack1' | 'crouch' | 'telegraph' …
  animSpeed; animSerial;         // velocidad de reproducción; se incrementa para reiniciar el clip
  animDuration;                  // > 0: ajusta el clip a esta duración (segundos)
  flash; opacity; blink; visible;
  // NUEVO — animación guiada por fases (el fotograma sale de la simulación, no del tiempo real):
  phase: 'none' | 'startup' | 'active' | 'recovery';
  phaseT: number;                // progreso 0..1 dentro de la fase
}
// z (carriles de profundidad 3D) se retira
```

La vista **lee** este objeto y **escucha** eventos; **no escribe** en la simulación.

### 4.2 Eventos ✅ + nuevos

Convención `<sujeto>:<verboPasado>`; cargas de **datos planos** (nunca un nodo de Pixi o del DOM). El `EventBus` es síncrono y aísla errores de los *handlers*; los *handlers* de la vista **no modifican** la simulación.

| Grupo | Eventos | Escuchan |
|---|---|---|
| Movimiento ✅ | `player:jumped` · `player:landed` · `player:dashed` · `player:dashEnded` | VFX · audio · cámara |
| Combate (WIP) | `player:attacked` · `combat:hit` · `health:changed` · `actor:died` · `player:hurt` · `player:died` | VFX · audio · cámara (shake) · HUD |
| Recursos | `magic:changed` · `skill:cast` · `skill:denied` · `bottle:changed` · `bottle:used` · `bottle:denied` · `card:equipped` | HUD · VFX · audio |
| Progresión ✅ | `ability:unlocked` · `ability:locked` · `flag:set` | HUD · mundo |
| Interacción | `interaction:available` · `interaction:lost` · `interaction:performed` | HUD (icono) · audio |
| Mundo | `room:exiting {ticks}` · `room:entered` · `exit:reached` · `entity:spawned` · `entity:despawned` | vista · cámara · audio |
| Muerte | `death:started` · `death:fadeOut` · `death:respawned` | overlays · audio · cámara |
| Enemigos | `enemy:alerted` · `enemy:telegraph {ticks}` | VFX · audio |

> **Implementado en el Prompt 5** (nombres reales, `gameplay/events.ts`): `magic:changed {current, max, delta, reason: spend | regen | restore | set}` · `skill:cast {skillId, x, y, facing, cost}` · `skill:denied {reason: noMagic}` · `projectile:ended {reason: hit | wall | range}` · `bottle:changed {type: used | recharging | recharged | added | refilled, slot, states}` · `bottle:drinkStarted` · `bottle:drunk {slot, healed}` · `bottle:interrupted {reason: hit | air | full}` · `bottle:denied {reason: none | full}` (no existe `bottle:used`) · `card:changed {type: acquired | equipped | unequipped, cardId}` (no `card:equipped`) · `interaction:available | lost | performed` · `flag:set | flag:cleared` · `gate:changed` · `exit:reached` · `room:loaded` · `death:started | fadeOut | respawned | fadeIn`. El cambio de idioma **no** es un evento del bus: es el *observable* `Translator.changed` (§9).

### 4.3 Modelos de vista (puros)

`HudModel` (vida, magia, carta, botellas, prompt de interacción, jefe) es un objeto **plano** que se actualiza por eventos y se **vuelca al DOM solo si cambió** (§8). Cambiar de interfaz = cambiar `HudView`/*skin*, no los sistemas.

---

## 5. Simulación

### 5.1 Orden del tick (actualiza ARCHITECTURE.md §3)

```
GameSession.tick(input):
   0  hit-stop: si quedan ticks de congelación → se restan, los pulsos de entrada se conservan y NO avanza nada más
   1  jugador            (FSM: temporizadores → estado → integra) · publica hitboxes activos
   2  entidades          (enemigos, jefes, proyectiles: IA → intención → movimiento)
   3  combate            (hitboxes activos vs hurtboxes → daño, knockback, eventos, petición de hit-stop)
   4  interacción        (elige candidato y emite available/lost)
   5  disparadores       (salidas, peligros, pickups, nodos de guardado, arenas)
   6  recursos           (regeneración de magia, recarga de botellas, enfriamientos)
   7  flujos             (muerte/respawn, transición de sala)
   8  vaciado de entidades (alta/baja diferidas: nada se elimina mientras otro itera)
   9  scheduler          (temporizadores de simulación)
```

El orden es **parte del contrato**: los tests de determinismo ✅ (mismo input ⇒ mismo estado, bit a bit) lo cubren y se amplían con combate, enemigos y recursos.

> **Implementado** (`GameSession.tick`): `0` hit-stop (resta, **conserva los pulsos** de entrada y no avanza nada más) → `muerte` (una pulsación tras 30 ticks de pantalla negra salta la espera y **esa pulsación se gasta**) → `1` jugador → `2` entidades (enemigos, **proyectiles**) → `3` combate → `4` **interacción** (`interaction.update`, con el jugador ya movido y el combate ya resuelto; `enabled = !muerto`) → `6` recursos (`magic.tick(lanzando)`, `bottles.tick()`, `skills.tick()`: **congelados por el hit-stop** como el resto del mundo) → `7` flujos (suelo seguro, rescate, salidas) → `8` vaciado de entidades → `9` *scheduler* (el flujo de derrota vive aquí). Un detalle que importa: lo que ocurre **después** del paso 4 (el rescate del paso 7 mueve al jugador) deja el icono de interacción un tick desfasado; el siguiente tick lo corrige y ningún sistema lo lee entre medias.

### 5.2 `GameSession` y servicios

`GameSession` posee el bus, el *scheduler*, el `Rng`, `abilities`, `collision`, `combat`, las entidades, el estado de muerte y los flags. Las entidades reciben **`SimServices`** (superficie mínima ✅, ampliada como en el WIP): `bus`, `scheduler`, `rng`, `abilities`, `collision`, `combat`, `player` (solo lectura, `PlayerTarget`), `now`, `godMode`, `spawn/despawn`, `requestHitStop`. Nunca el objeto sesión completo.

### 5.3 Jugador

`Player` (Actor) posee: `health`, `combat` (`PlayerCombat`), `body` (`PlayerBody`), `magic`, `bottles`, `loadout`. `PlayerController` orquesta la FSM (`free · crouch · dash · attack · cast · drink · hurt · dead · locked`) usando la `StateMachine` existente ✅ y **no cambia** el comportamiento de `free` y `dash` (los 40 tests lo garantizan).
`playerAnimation.deriveAnimation()` sigue siendo una **función pura** (estado de lógica → `AnimState` + velocidad) y se amplía con los estados nuevos.

`PlayerBody` resuelve la altura de pie/agachado y el espacio para levantarse con `CollisionWorld.overlapsSolid` ✅ (sin tocar la colisión).

> **Implementado:** estados `free · crouch · dash · attack · cast · drink · interact · hurt · dead` (no hay `locked`). Prioridad de entrada: muerto > herido > `dash` > ataque > **Habilidad** > **botella** > **interactuar** > agacharse > libre. `free`, `crouch` y `dash` **no cambiaron** (los tests de movimiento del Prompt 4 siguen pasando sin tocarlos). Habilidad, botella e interactuar comparten el mismo *buffer* de 0.12 s. Un reinicio (`controller.reset()`) devuelve a `free`: **por eso `rescuePlayer()` no se lo hace a un héroe muerto** (corregido en S20: un cadáver que caía por debajo del mundo recuperaba el control con 0 de vida).

### 5.4 Combate

Pipeline (del WIP, ver MIGRATION-2D §5): el atacante **envía** un `HitboxSubmission` en sus ticks activos → `CombatSystem.resolve()` prueba cada envío contra los `Combatant` (hurtboxes en orden de prioridad) → aplica `receiveHit`, emite `combat:hit` y `health:changed`, y pide **hit-stop** (gana la petición más larga). Reglas: **hit-once** por instancia de ataque · `canHit` por equipos (el jugador golpea también a neutrales; el enemigo no) · orden de iteración estable (determinismo) · el multiplicador de la hurtbox escala el daño.
Todo es dato: `AttackDefinition` en ticks, hitbox en metros relativos al cuerpo.

### 5.5 Recursos

```ts
class Health  { current; max; damage(n); heal(n); setMax(n); restore() }                      // WIP ✅
class Magic   { current; max; regenPerTick; regenDelayTicks; canSpend(n); spend(n); tick() }  // regeneración gradual
class BottleSet {                                                                              // 3–4 ranuras
  slots: { definitionId; state: 'ready' | 'empty' | 'recharging'; progressTicks }[]
  canUse(slot, ctx); use(slot, ctx); tick(ctx)             // recarga SECUENCIAL por reglas
}
interface BottleDefinition { id; nameKey; iconId; effect: { type: 'heal' | 'shield' | 'burst'; params }; recharge: RechargeRule[] }
type RechargeRule = { type: 'time'; seconds; sequential } | { type: 'checkpoint'; refill: 'all' | 'one' } | { type: 'hits'; count } | { type: 'kills'; count }
```

Los efectos de botella son un **registro** (`heal`, `shield`, …) con `isUseful(ctx)` y `apply(ctx)`; la magia y las botellas son independientes.

> **Implementado:** `Magic` (milésimas enteras + acarreo: determinista bit a bit; `spend · restore · set · tick(blocked)`), `BottleSet` (`ready · empty · recharging`; recarga secuencial; `resolve · consume · addSlot · refillAll`; el efecto `heal` es un dato `{type:'heal', amount}` y el canal `channelSeconds` también), `CardLoadout` (una equipada o ninguna). Los tres son **estado puro**: qué hace *beber* (canal, interrupción, curación) es del `PlayerController`, y la regla «¿se puede lanzar ahora?» (`ok · noSkill · cooldown · noMagic`) es de `SkillRuntime`, compartida por el jugador, la carta del HUD y el botón de Habilidad. `GameSession.status(out)` rellena un `PlayerStatus` reutilizable (**sin asignar por fotograma**): es la **única puerta** por la que la interfaz lee al jugador.

### 5.6 Habilidades y cartas

`AbilitySystem` (posesión) ✅ responde «¿puede el jugador hacer X?»; **no** se duplica. `SkillDefinition` describe una habilidad **activa**: coste, enfriamiento, temporización de lanzamiento, *handler* por id y parámetros (p. ej. un proyectil). `SkillRuntime` gestiona enfriamientos y `canCast/cast`. `CardDefinition` referencia una habilidad y modificadores; `CardLoadout` guarda las cartas poseídas y la **equipada**. El botón de Habilidad ejecuta `loadout.equipped.skillId`, nunca un id fijo.
`ModifierStack` aplica modificadores aditivos/multiplicativos **con origen**, que se retiran sin residuos (mejoras del dash, cartas).

Glosario para no confundir: **Ability** = posesión/progresión (`AbilitySystem`); **Skill** = habilidad activa con coste; **Card** = la forma de equipar una Skill; **Bottle** = carga de recarga lenta.

### 5.7 Interacción

`InteractionSystem` recibe la posición del jugador y la lista de `Interactable` (entidades), elige el **más cercano** válido con histéresis y emite `available/lost`; `interactPressed` (o el toque en el icono) ejecuta la acción registrada: `pickup` (escribe flags y concede carta/habilidad), `door` (`loadRoom`), `lever`/`switch` (activa/desactiva un `Collider`), `node` (punto de guardado).

> **Implementado:** `InteractionSystem` (puro) con acciones de un conjunto cerrado (`acquireCard · addBottleSlot · setFlag · clearFlag`: una recompensa escribe **flags**, que es lo que la hace sobrevivir a una muerte) y su anfitrión `InteractionHost` (la sesión). `door` como `loadRoom` y `node` (guardado) **no existen todavía** (Prompt 6): una puerta de sala es hoy un sólido que se apaga con una bandera (`gates`), y una palanca es una acción `setFlag`.

> **Ampliado en el Prompt 6** (S24, S29): dos acciones más en el conjunto cerrado —`checkpoint { entry }` (un **santuario**: fija el punto de reaparición, llena vida, magia y botellas y guarda) y `unlockAbility { abilityId }` (la recompensa del jefe)— y la visibilidad de un interactuable por banderas (`whenSet` / `whenClear`: la recompensa del jefe no existe hasta que cae, y desaparece al cogerla). Una puerta sigue siendo un sólido que se apaga **o se enciende** con una bandera (`GateDef.openWhen` / `closeWhen`); cambiar de sala es una **salida** (`exits`), no un interactuable.

### 5.8 Muerte y reinicio

`DeathFlow` es una máquina de fases en **ticks** con `Scheduler` y dueño: `dying (≈72) → fadeOut (30) → hold (60) → respawn → fadeIn (30)` (parámetros en datos). `RespawnPoint = { room, entry }` (la entrada de la sala hoy; el último nodo de guardado en el Prompt 6). El reinicio recarga la sala (`loadRoom`, ✅ reconstruye colisión sin fugas), restaura vida y magia y **no** rellena botellas.

> **Endurecido en S20:** una muerte **durante el `fadeIn`** (el héroe ya vive y puede volver a caer: un peligro, un golpe fuerte) **reinicia la derrota** (cancela el temporizador pendiente y vuelve a `dying`); antes `start()` la ignoraba y el héroe quedaba muerto sin flujo que lo devolviera. Hoy no hay contenido que lo provoque (el slime hace 1 de daño y el héroe vuelve con 5), pero sí lo harán los peligros y el jefe del Prompt 6.
>
> **Implementado: `DeathFlow`** (`gameplay/DeathFlow.ts`): `dying 72 → fadeOut 30 → hold 60 → reaparición → fadeIn 30` en **ticks de simulación**, `skipAfter 30` (cualquier botón tras 30 ticks de pantalla negra salta la espera y **esa pulsación se gasta**: no actúa en el jugador que vuelve). El tick de la muerte cuenta como el primero de `dying` y el hit-stop de la muerte (8) no cuenta: la reaparición llega 161 ticks después de `death:started`. El overlay es DOM (`ui/overlays`), sin texto literal (`t(clave)`), y se reconstruye con `room:loaded`.

> **Implementado en el Prompt 6** (S24): `RespawnPoint` es el *checkpoint* de la sesión (`GameSession.checkpoint`, un `{ room, entry }`): por defecto el inicio del mundo y cada descanso en un santuario lo cambia. La reaparición descarga la sala actual y construye **la del checkpoint** (cualquiera: se cayó en R3, se vuelve a R2); una derrota **cancela** una transición en curso; un *checkpoint* que ya no existe cae al lugar donde empezó la sesión (con un aviso). El `death:respawned` hace que el recorder guarde (la partida guardada apunta donde el héroe está).

### 5.9 Enemigos

`EnemyDefinition { id, nameKey, health, body, hurtboxes[], ai: { archetype, params }, attacks, telegraph: { ticks, vfx }, view: { spriteSetId | proceduralId } }`.
`Enemy` es `SimEntity` + `Combatant` + `Actor`. `EnemyBrain` es una FSM (`StateMachine` ✅): `idle/patrol → detect → approach → telegraph → attack → recover → hurt → dead`. Percibe al jugador solo por `PlayerTarget` (lectura) y decide con `Rng` determinista. Los arquetipos (volador, rápido, a distancia, blindado, minijefe) son nuevas definiciones + un `EnemyBrain` por arquetipo.

> **Implementado: `enemies/`** — `EnemyDefinition` (datos; `telegraph.ticks` es el `startup` del ataque, un solo número), `Enemy` (`SimEntity` + `Combatant` + `Actor`), `EnemyBrain` (interfaz) y `archetypes/inkSlime.ts` (FSM sobre `StateMachine`; `archetypes/index.ts` elige el cerebro por `ai.archetype`: un arquetipo nuevo es un `case` más). `senses.ts` (puro): suelo delante y línea de visión. La vista elige por `def.view`: `proceduralId` → `render/ProceduralActor` (hoy); `spriteSetId` → el contrato está en el tipo, la fábrica se completa con el arte (P7). Eventos: `enemy:alerted`, `enemy:telegraph`.

### 5.10 Jefes (contratos; implementación en el Prompt 6)

`BossDefinition { phases: [{ id, hpThreshold, patterns[] }], arena }` · `BossController` (FSM con fases y *telegraphs*) · `ArenaController` (límites de cámara, puertas, música) · barra de vida en `HudModel`. Comparte con `Enemy` los contratos `Combatant` (hurtboxes múltiples con `part` ✅ en el WIP) y `SimEntity`.

> **Implementado en el Prompt 6** (S29): el jefe es **una entidad propia**, `enemies/Guardian` (`SimEntity` + `Combatant` + `Actor`), con **una sola FSM** (`dormant → intro → choose → telegraph → attack → recover → choose…`, más `hurt` y `dead`) y sus datos en `content/enemies.ts` (`GuardianDefinition`: ataques con aviso, la fase por umbral de vida y todos los números). `choose` decide con **el `Rng` de la sesión**, nunca con `Math.random`: la misma semilla juega la misma pelea bit a bit. **No se construyeron `BossController` ni `ArenaController` como clases separadas**: lo que harían son piezas que ya existían y se reutilizan —`BossDef` en la sala (`bosses: [{ id, guardian, x, y, facing, arena, defeatFlag, fightFlag }]`), las puertas como `GateDef.closeWhen` con una **bandera volátil** (`~fight:r4_boss`, que jamás se guarda), la zona de cámara con `whenClear`, el santuario como *checkpoint*, y la barra como DOM (`ui/hud/BossBarModel` + `BossBarView`; no vive en `HudModel`: aparece con `boss:started` y se va con la sala)—. Eventos: `boss:started`, `boss:strike`, `boss:phase`, `boss:defeated`. La **vista** (`render/GuardianView`) y la **barra** viajan en un *chunk* aparte (`app/bossViews`) que la página pide con los efectos; un `LateView` monta la vista cuando llega el código y, si se destruye antes, nunca la construye: **la simulación del jefe no espera a su imagen**. *(Prompt 8, fase F: la vista se viste con el arte de la zona —`GuardianView.dress`, partes de `presentation/bossArt` entregadas por `RoomArtView`— y, sin partes completas, dibuja las formas de siempre.)*

### 5.11 Mundo

`RoomDefinition` se amplía con campos **opcionales** (`exits`, `spawns`, `interactables`, `hazards`, `cameraZones`, `art`, `music`, `ambient`, `palette`), por lo que una sala escrita hoy sigue funcionando. `RoomRuntime` instancia entidades leyendo **flags** (`WorldFlags`: `pickup:…`, `seal:…`, `boss:…`) para que *reset de sala*, reaparición y carga de partida sean deterministas. `RoomTransition` ejecuta el protocolo `locked → room:exiting → loadRoom → room:entered` en **ticks** (GAME-SPEC-2D §14.2). `validateContent()` comprueba la integridad referencial (salidas a salas inexistentes, spawns de definiciones desconocidas, ids de sprite/habilidad/sonido/clave de texto que no existen) al arrancar y en tests.

> **Implementado en el Prompt 4:** `RoomDefinition` gana `spawns` (`{enemy, x, y, facing, defeatFlag}`), `gates` (`{solid, openWhen}`: un sólido de la sala que se apaga con una bandera), `exits` (`{rect, to?}` → `exit:reached`), `nameKey` y `art` (fondo provisional). `progression/WorldFlags` (puro; `has/set/clear/list/restore`) es la **única memoria** que sobrevive a una muerte o a una recarga; `GameSession` construye la sala completa al cargarla (los enemigos ya están en el mundo), no vuelve a colocar a un guardián cuya `defeatFlag` esté puesta y emite `flag:set`, `gate:changed` y `exit:reached` (una vez por salida y construcción). `world/validateRoom` (puro) + `tests/unit/content/rooms.test.ts` cubren la integridad referencial y física de **todas** las salas (entradas y spawns no enterrados y con suelo, enemigos y claves de texto que existen, puertas que apuntan a un sólido real y a una bandera alcanzable). Lo que seguía pendiente se hizo en el Prompt 6 (abajo).

> **Implementado en el Prompt 6** (S22–S29): `WorldDefinition` (`{ id, start, rooms }`) y `world/worldGraph` (`validateWorld`, `analyzeProgression`: el final del mundo **se alcanza sobre el papel**, siguiendo solo lo que el héroe puede ganar); `RoomTransition` (en ticks, una sola a la vez, cancelada por la muerte, con `TransitionOverlay` DOM); `interactables` (pickups y santuarios), `hazards` (`HazardSystem`: la zona **envía su *hitbox* al sistema de combate** cada tick que el héroe está dentro —respeta *i-frames*, empuje y muerte sin un segundo sistema de daño—), `seals` (`gameplay/Seal`: un `Combatant` neutral que solo acepta el ataque que dice su dato y rebota los demás), `bosses`, `camera.zones` y el guardado (`save/` + `app/progressRecorder`). `GameSession` construye cada sala **leyendo banderas**, igual al llegar, al reaparecer y al cargar una partida.

---

## 6. Input

### 6.1 `InputFrame` (se amplía; compatible hacia atrás ✅)

Se conserva todo lo existente (`move`, `jump*`, `attack*`, `dash*`, `ability*`, `pausePressed`, `device`) y se **añaden**: `bottlePressed`, `bottleSlot` (−1 = siguiente lista, 0..3 = ranura), `interactPressed`, `dropPressed`. `createInputFrame()` los inicializa; los tests y el `Driver` existentes siguen funcionando sin cambios. Los pulsos siguen **latcheados** ✅: ningún toque corto se pierde entre ticks.

### 6.2 Fuentes y agregación

`InputManager` ✅ agrega cualquier número de fuentes: OR de los estados mantenidos, latch de bordes, eje más fuerte, último dispositivo (para glifos), liberación por fuente en `blur`/`pointercancel`/desconexión. Se amplía con `requestBottle(slot)`.

| Fuente | Estado | Notas |
|---|---|---|
| `KeyboardMouseSource` | ✅ A | libera todo al perder el foco |
| `TouchSource` | D (Prompt 5) | une `TouchGestureRecognizer` + `TouchControls` |
| `GamepadSource` | D (Prompt 5) | *polling* en `sample()`, mapeo estándar, deadzone radial 0.22, alta/baja en caliente |

> **Implementado en el Prompt 5** (S13): las tres fuentes existen ✅ y entran por el **mismo** `InputManager` (no hay un camino paralelo al juego). Fuente por dispositivo; `registerSource(id, device, modo de ejes)`. **Contrato de ejes** (`InputFrame`): digital independiente por eje (−1/0/1, dos teclas dan (±1, ±1)), el stick `radial` (disco unidad), el táctil `independent` (cada eje recortado por separado), y con varias fuentes cada eje toma el de mayor magnitud. `TouchSource` da **un dueño único por dedo** (`down/move/up/cancel/releaseAll`; devuelve si el dedo quedó con algo). `GamepadSource` (`attachGamepad`) lee un `PadProvider` (el navegador, o un `VirtualPad` abstracto: el mismo en pruebas unitarias, de integración y E2E), **zona muerta radial 0.22**, *polling* por `sample()`, el mando en uso es el primero conectado y se mantiene, y al desconectarse suelta todo. `KeyboardMouseSource` mantiene una acción **mientras cualquiera de sus teclas/botones siga abajo** (S20) y un `blur`/`visibilitychange` los olvida a todos; una tecla escrita en un elemento `data-ui-block` (el menú, el panel de depuración) **no es entrada de juego**, salvo la de pausa. `InputManager` hace *latch* de los bordes (un toque más corto que un tick no se pierde), `requestBottle(fuente, ranura)` (−1 = la siguiente lista) y `noteUse(fuente)` (el dispositivo en uso, para el glifo del icono de interacción: `input/glyphs.ts`, derivado de los *bindings*). Gestos, botones y disposición táctil con los números de GAME-SPEC-2D §4.3 sin cambios.

### 6.3 `TouchGestureRecognizer` (TypeScript **puro**)

Entrada: eventos de puntero sintéticos `{id, tipo, x, y, t}` en dp. Salida por tick: `{ ax, ay, jumpPressed, jumpHeld, jumpReleased, dropPressed }`. Estado: puntero de movimiento, origen flotante, armado del salto. Parámetros: `TouchConfig` (GAME-SPEC-2D §4.3.1). Algoritmo:

```
down(p):   si !zonaOcupada && p en zona → mov = p; O = p.pos; armado = true
move(p):   si p == mov →
             d = p.pos − O
             si |dx| > Rx → O.x += dx − sign(dx)·Rx          (origen flotante)
             si |dy| > Ry → O.y += dy − sign(dy)·Ry
             ax = clamp(dx/Rx), ay = clamp(−dy/Ry)
             si armado && ay ≥ jumpEnter && ayPrev < jumpEnter → jumpPressed (latch); armado = false; jumpHeld = true
             si !armado && ay ≤ jumpRearm → armado = true
             si jumpHeld && ay < jumpHold → jumpHeld = false; jumpReleased (latch)
             si flick hacia abajo (≥ dropFlickDistance en ≤ dropFlickWindow) → dropPressed (latch)
up/cancel(p): si p == mov → release(); jumpHeld → jumpReleased; zona libre
```

Se prueba con secuencias sintéticas: correr · saltar · *flick* · deriva · inversión de dirección · segundo dedo · cancelación · `blur` · cambio de orientación · agacharse y saltar sin soltar.

### 6.4 `TouchControls` (DOM, `ui/touch/`)

Capa `#touch` con `pointer-events: none` y **hijos interactivos** (`pointer-events: auto`): zona de movimiento (invisible), botones Ataque/Dash/Habilidad, chip de botella, y —por encima de la zona— iconos de interacción y botellas del HUD. Un `PointerRouter` asigna **un dueño por `pointerId`** en `pointerdown` (`setPointerCapture`) y lo conserva hasta soltar; `pointercancel`, `lostpointercapture`, `blur`, `visibilitychange`, `resize`/orientación y pausa liberan todo lo que ese puntero sostenía. Disposición (esquina segura, `uiScale`, `edgeMargin`) desde datos; todo se registra en un `DisposableStore`.

> **Ampliado en el Prompt 15** ([PROMPT15-LOG](PROMPT15-LOG.md)). **Los tres botones son los PNG del artista** (`ui/touch/buttons/*.png`, byte a byte; `ui/touch/art.ts` los muestra con un `<img>` escalado en proporción dentro de una caja que recorta a la placa: ningún filtro, ningún `canvas`) y **cada uno es otra fuente de la misma acción** del `InputManager` (`attack` · `dash` · `ability`): no tienen reglas propias; el snapshot `PlayerStatus.dash` (`unlocked`, `cooldown01`) solo les dice **cuándo existen** (el dash únicamente si el héroe lo tiene) y **cuándo están apagados** (recarga; sin magia). **Dónde está cada botón** lo decide una función pura (`ui/touch/layout.ts`: `touchFrame` + `resolveButtons` + `computeTouchLayout`): el lugar de cada uno es una fracción del área segura (o el del diseño de la referencia, `BUTTON_DESIGN`) y se resuelve al **lugar libre más cercano** con aritmética exacta (`nearestFree`) frente a lo que no puede ocupar (el HUD, el botón de pausa, la sala de la barra del jefe, los otros botones); el tamaño cede antes que nada. **El editor** (`ui/touch/TouchEditor`, en el *chunk* del menú) es una capa aparte que dibuja **sus propias copias** y llama a la misma función; mientras está abierto `TouchControls.setSuspended` aparta la capa real (no se ve, suelta todo y no responde), de modo que **nada de lo que se hace en él llega a `TouchSource`**. `TouchPreview` es la miniatura de la sección de Configuración. `app/press.ts` (`onPress`) da a los botones del editor y de pausa una pulsación que un dedo no puede perder (Chromium no hace `click` de un toque que sigue a un arrastre ni de uno que es de dos dedos).

### 6.5 Mapeo, remapeo y prompts

`bindings` es **dato** ✅ (teclado por `KeyboardEvent.code`, ratón, gamepad estándar). El remapeo es editar y guardar ese objeto (`SettingsData`). `InputFrame.device` decide el glifo del icono de interacción y de los avisos.

### 6.6 Pruebas

Unitarias: reconocedor, `InputManager` multi-fuente ✅ (13), teclado ✅ (12), gamepad, `TouchSource`, `TouchControls` en `happy-dom`. Integración: gestos → `InputFrame` → `GameSession` (`touchControls`, `gamepad`) y **dos sondeos aleatorios** (`inputSoak`: teclado + ratón + cinco dedos + mando a la vez contra un modelo ingenuo de «una acción está mantenida mientras CUALQUIER entrada física ligada a ella lo esté»; `touchDomSoak`: eventos de puntero contra los elementos reales con botones que aparecen y desaparecen bajo un dedo). **E2E táctil** con toques CDP (`Input.dispatchTouchEvent` ✅ dos punteros verificados) para las combinaciones de la matriz de GAME-SPEC-2D §4.3.7 (`touch`, y la mitad táctil de `vertical`, que juega R1 de un solo dedo). Dispositivo real: ⚠️ pendiente (**nada de lo táctil ni del mando se ha verificado en un iPhone, un Android ni un mando físico**).

---

## 7. Renderizado 2D con PixiJS v8

> PixiJS **no está instalado** en el Prompt 3. Todo lo marcado ✅ salió del *benchmark* y de la sonda de multitáctil realizados en la auditoría (proyecto temporal fuera del repositorio, `pixi.js 8.22.0`). Lo marcado ⚠️ es **intención de diseño**: se confirma en el *spike* del Prompt 4 (paso S1) y esta sección se corrige si difiere.

### 7.1 Por qué Pixi y qué evidencia hay ✅

800 sprites animados de un único atlas a 1280×720: **1 *draw call*** con Pixi frente a 800 con `THREE.Sprite`; bundle de Pixi 148.9 KB gz frente a 163.8 KB del *chunk* de Three actual (−15 KB). Alternativa de reversión (ADR-0002): Three ortográfico con *batcher* propio.
Este *benchmark* es una **referencia técnica**: el juego no pinta 800 sprites de forma permanente (presupuesto real: §7.10).

### 7.2 Estructura del renderer (`render/`, `assets/`, `vfx/`)

| Archivo | Responsabilidad | Pixi |
|---|---|:-:|
| `render/Renderer2D.ts` | posee la `Application`; inicializa (`await app.init({…})`), redimensiona, destruye; expone las capas; un único `render()` por frame | sí |
| `presentation/viewport.ts` | **puro**: proporción admitida, px por metro, barras, resolución efectiva | no |
| `presentation/worldTransform.ts` | **puro**: centro de cámara + `viewHeight` + *shake* → pivote/escala del mundo, con redondeo a píxel | no |
| `render/layers.ts` | crea los contenedores de capa y expone *handles* tipados | sí |
| `render/RoomView2D.ts` | dibuja la sala: el *blockout* de rectángulos, que **cede** a la vista de arte lo que esta cubre (`cover`/`uncover`: sólidos, puertas, salidas, fondos) y **sigue siendo el respaldo** de lo que el arte no tiene | sí |
| `render/RoomArtView.ts` · `presentation/roomPlan.ts` · `presentation/roomScene.ts` | **la sala vestida con arte** (Prompt 8, fase B): `roomPlan` (puro) reparte los sólidos de la sala en teselas, remates, bordes, plataformas y puertas con las piezas del paquete; `roomScene` (puro) lee/valida la **escena** de la sala (props, luces, fondos que *no* son datos de la sala); `RoomArtView` (perezosa, `app/art.ts#createRoomArt`) pone los sprites | sí (`roomPlan`, `roomScene`: puros) |
| `render/ParallaxLayer.ts` | capa con factor de parallax y *tiling* opcional | sí |
| `render/ActorSprite.ts` | actor por fotogramas: lee `ActorViewState`, aplica `SpriteAnimator`, anclas, giro, destello, parpadeo | sí |
| `render/ProceduralActor.ts` | actor por formas y deformación (enemigos de tinta, *proxy* del protagonista) | sí |
| `render/ActorViews.ts` | registro entidad → vista, con *pool*; escucha `entity:spawned/despawned` | sí |
| `render/CameraAdapter2D.ts` | aplica `CameraRig` al mundo con `worldTransform` | sí |
| `vfx/ScreenFx.ts` · `presentation/atmosphere.ts` · `content/atmosphere.ts` | **la atmósfera de la pantalla** (Prompt 8, fase I): una viñeta con el matiz de cada sala y cinco pulsos de borde (herida, poder, descanso, jefe, caída) en la capa `screen`, bajo las barras; escucha los eventos del juego y la simulación no sabe que existe; `presentation/atmosphere` (puro) es la función de la viñeta y el contrato que la acota | sí |
| `vfx/LightField.ts` · `presentation/lighting.ts` · `content/lights.ts` | **la luz del mundo** (fase I): charcos aditivos en `fxBack` (héroe, suelo, rayo, jefe, enemigos) y pulsos de luz por disparador; `presentation/lighting` (puro) decide qué luces hay, dónde y a cuánta fuerza a partir de lo que las vistas ya leen, y fija el contrato | sí |
| `assets/SpriteAssetManager.ts` | carga y caché de atlas, descarga única, **ref-count** | sí |
| `assets/validateSpriteSet.ts` | contrato de un *sprite set* (§7.5) | no* |
| `assets/artLibrary.ts` · `assets/artIO.ts` · `app/art.ts` | **arte de archivos** (S35): índice, manifiestos, páginas de atlas, política por zona; `artLibrary` no importa Pixi (se prueba en Node), `artIO` pone `fetch` + `createImageBitmap` + Pixi; `app/art.ts` es el *chunk* perezoso | sí (`artLibrary`: genérica) |
| `vfx/VfxSystem.ts` · `VfxDirector.ts` | efectos con *pooling* dirigidos por eventos (§7.7) | sí |
| `debug/ColliderOverlay.ts` | colliders, hitboxes, hurtboxes, límites de cámara (`Graphics`) | sí |

\* el validador opera sobre datos y metadatos del atlas; no necesita Pixi (se prueba en Node).

### 7.3 Ciclo de render

El bucle **es el nuestro** ✅ (`GameLoop`: paso fijo de 60 Hz + interpolación). Pixi se inicializa con `autoStart: false` ✅ y el renderer se invoca **a mano** una vez por frame (`app.render()` ✅): sin segundo bucle y sin el *ticker* de Pixi.

```
rAF(timeMs) → GameLoop.onFrame
   realDt = (timeMs − last)/1000
   n = stepper.advance(realDt·timeScale, tick)            // tick(): session.tick(input.sample())  — 60 Hz fijos
   frame(alpha, realDt):                                  // alpha ∈ [0,1): posición entre los dos últimos estados
      actorViews.sync(alpha)       x = prevX + (x − prevX)·alpha ; flip por facing ; anim ← ActorViewState
      camera.update(realDt)        CameraRig sobre la posición INTERPOLADA (cámara y personaje no vibran por separado ✅)
      cameraAdapter.apply()        worldTransform: pivote/escala del contenedor «world» (+ redondeo a píxel)
      parallax.update(cam)         pivote por capa = cámara × factor
      vfx.update(realDt)           tiempo real: inmune al hit-stop
      screenFx.update(realDt)
      hud.flush()                  DOM solo si cambió (§8)
      renderer.render()            ← UNA llamada a app.render()
```

- **Hit-stop y pausa:** la simulación se congela; el render sigue. La animación guiada por fases se congela sola (deriva de ticks); cámara, partículas y *shake* siguen en tiempo real.
- **Cambio de zona (la llegada, [PROMPT13-LOG](PROMPT13-LOG.md)):** la simulación hace el cambio de sala en **un solo paso** bajo el negro, pero el **arte** de la sala nueva puede no estar en memoria. `Game2D` **sostiene el mundo** —deja de pedirle `tick()` a la sesión— desde el cambio hasta que el arte de la sala está (o falló, o pasaron 10 s), construye su vista **entera, de una vez**, dibuja dos fotogramas sin que nadie mire y solo entonces suelta el mundo (el fundido de entrada sale de una imagen que ya está). Es el mismo mecanismo que el telón de arranque y la pausa; la sesión no sabe que existe, así que los *ticks* son los mismos **cuando vengan** (las repeticiones y el determinismo no cambian). `presentation/arrival.ts` es la máquina de estados pura (reloj inyectado); `ArtLibrary` trae el arte de la salida hacia la que el héroe camina **antes** de tocarla.
- **Segundo plano:** `visibilitychange` detiene el bucle y libera el input ✅ (hoy ya ocurre); al volver se reinicia el reloj (`resetClock`) ✅.
- **Pérdida de contexto WebGL:** escuchar `webglcontextlost`/`webglcontextrestored` en el *canvas*, pausar y reanudar; comprobar que Pixi vuelve a subir las texturas ⚠️ (R5).

### 7.4 Grafo de escena (orden de capas, de atrás hacia delante)

Todo el mundo vive en **metros**: el contenedor `world` tiene `scale = px por metro` y `pivot = centro de cámara` (con el eje Y de la vista invertido respecto a la simulación: `viewY = −y`, una sola vez en `presentation/worldTransform.ts`). Los sprites se escalan con `1/artPxPerMeter` para quedar en metros.

```
stage
├─ world                                   (transform = cámara; unidades = metros)
│   ├─ L0 backdropFar     parallax 0.15   fondo lejano (desenfoque horneado), 1–2 sprites grandes
│   ├─ L1 backdropMid     parallax 0.40   arquitectura / bosque medio
│   ├─ L2 backdropNear    parallax 0.75   «bruma luminosa» detrás del plano de juego (legibilidad del héroe)
│   ├─ L3 propsBack       1.00            decorado detrás de los actores
│   ├─ L4 terrain         1.00            suelo y plataformas (blockout hoy; arte después)
│   ├─ L4b fxBack         1.00   (add)    luz DETRÁS de los actores: la luz del mundo (fase I) y los pilares y runas de los efectos
│   ├─ L5 actors          1.00            jugador, enemigos, jefe, pickups, interactuables (orden por capa lógica y luego por y)
│   ├─ L6 fxWorld         1.00   (add)    proyectiles, arcos, estelas, chispas, charcos de luz
│   ├─ L7 foreground      1.15–1.40       siluetas oscuras de primer plano (vegetación, columnas)
│   └─ L8 lightOverlay    1.00   (add)    haces de luz, niebla, partículas ambientales
├─ screen                                  (sin cámara; píxeles de pantalla)
│   └─ viñeta de la sala · pulsos de borde · (fundido a negro) · barras laterales
└─ debug                                   (solo con ?debug=1) colliders / hitboxes / hurtboxes / límites de cámara
```

| Capa | Mezcla | Culling | Notas |
|---|---|---|---|
| L0–L2, L7 | normal | por capa (`cullable`) ⚠️ | contenedores estáticos: candidatos a *render group* ⚠️ para no recalcular transformaciones |
| L5 | normal | por actor | pocos objetos; `sortableChildren` por capa lógica |
| L6, L8 | **aditiva** | por emisor | un *pool* por tipo; límite de partículas por perfil |

El HUD **no** está en la escena: es DOM por encima del *canvas* (§8).

### 7.5 Sprites y animaciones

**Principio:** el gameplay habla en **estados lógicos** (`idle`, `run`, `attack1`, `crouch`, `telegraph`…), **eventos** y **anclas lógicas** (`hand_r`, `weapon_grip`, `weapon_tip`, `head`, `feet`, `vfx_origin`). Un **manifiesto de datos** los enlaza con los assets.

```ts
interface SpriteSetDefinition {                  // presentation/SpriteSetDefinition.ts (puro)
  id: string;                                    // 'player', 'ink_slime'…
  atlas: string;                                 // id del atlas: 'sprites/player'
  artPxPerMeter: number;                         // 160 (arte a 2×)
  facing: 'right';                               // el arte mira a la derecha; se refleja con facing = −1
  pivot: 'feet-center';
  clips: Record<AnimState, {
    frames: string;                              // prefijo: 'idle_', 'atk1_'…  → idle_00, idle_01…
    fps?: number; loop?: boolean; speedFromVelocity?: boolean;
    phases?: { startup: [number, number]; active: [number, number]; recovery: [number, number] };  // rangos de fotograma
  }>;
  anchors: Record<AnchorId, 'per-frame' | [number, number]>;   // por fotograma: pie de atlas 'anchors.json'
  placeholder?: boolean;                         // cada sprite sintético se declara provisional
}
```

- **Animación guiada por fases.** Para clips con `phases`, el fotograma sale de `phase`/`phaseT` de la **simulación** (`startup → active → recovery`), no del tiempo real: el golpe visible coincide siempre con el hitbox aunque cambie el equilibrio, sin reexportar sprites. Los clips de bucle (idle, correr) usan tiempo real con `animSpeed`. Es una **función pura** (`presentation/animation.ts: frameForPhase / frameForTime`), probada en Node.
- **Reinicio:** un clip se reinicia solo cuando cambia `animSerial` ✅ (misma semántica que hoy).
- **Cadena de *fallbacks*** ✅ (se conserva): un estado sin clip prueba el siguiente (`walk → run → move → idle`); la cadena termina siempre en `idle`, de modo que un *sprite set* de un solo clip anima sin errores.
- **Giro:** `scale.x = facing`; el pivote en los pies conserva el apoyo; las anclas se reflejan.
- **Destello y parpadeo (sin filtros por actor):** el destello se dibuja con un segundo sprite del mismo fotograma en mezcla **aditiva** y alfa = `flash`; el parpadeo modula el alfa. Un filtro por actor se reserva para casos puntuales y de corta duración.
- **Anclas:** `getAnchor(id)` devuelve el punto en metros del fotograma actual y del `facing`; los VFX se enganchan a `weapon_tip`, `hand_r`, `vfx_origin`. **La simulación no usa las anclas**: el origen de un proyectil o un hitbox es dato en `*Definition`.
- **Capas por actor:** ≤ 4 sprites (sombra/charco de luz aditivo, cuerpo, brillo de ojos aditivo, capa o accesorio si se separa).
- **Paleta:** el *palette-swap* (filtro de matriz de color) se reserva para **variantes de enemigos y de VFX**; **no se usa para recolorear al protagonista** (DC-12).

**Validador (`validateSpriteSet`, ✅ equivalente actual: `validateModel`):** falla con un mensaje legible si hay clips mapeados inexistentes, falta `idle`, anclas ausentes, pivotes o escalas incoherentes, atlas fuera de presupuesto, y —**contrato de la espada**— si algún fotograma con `weapon_grip` tiene `hand_r` a más de 6 px de arte o le falta `weapon_tip` (GAME-SPEC-2D §2.6). Lista además qué falta para el arte final cuando `placeholder: true`.

**Actores sin fotogramas:** `ProceduralActor` dibuja formas (`Graphics`) con deformación (aplastamiento/estiramiento, deslizamiento) y ojos; es la vía de los enemigos de tinta y de la piel provisional del protagonista (GAME-SPEC-2D §2.7). Detrás de la **misma** interfaz de vista que `ActorSprite`.

> **Implementado:** `presentation/proceduralPose.ts` (**puro**: el *look* es datos —pose por animación lógica `[desde, hasta]` sobre `phaseT`, con *easing*, oscilación y temblor, y la cadena de *fallbacks* del vocabulario— y `evalPose` lo convierte en deformación) + `render/ProceduralActor.ts` (formas dibujadas **una vez**, en centímetros para que las curvas salgan suaves; por fotograma solo cambian transformadas y alfas; 2 lotes por actor) + `content/proceduralActors.ts`. Lo usa el Ink Slime; **el protagonista sigue pasando por el *pipeline* real de sprites** (el *placeholder* abstracto es un atlas procedural), no por `ProceduralActor`: así la vía de sustitución de arte queda ejercitada desde ahora.

### 7.6 Atlas de texturas

| Aspecto | Decisión |
|---|---|
| Formato | JSON de *spritesheet* compatible con Pixi (TexturePacker «JSON hash/array», Aseprite, Free-Tex-Packer) + PNG o WebP. Fotogramas con nombre `<clip>_<NN>` y *trim* con desplazamientos |
| Tamaño | ≤ **2048×2048** por página en móvil (4096 solo escritorio); relleno de 2 px + extrusión de 1 px (sin sangrado entre fotogramas); alfa **premultiplicado** |
| Resolución | **Maestro a 2×** (héroe ≈ 270 px de alto) y variante **1×** derivada en la construcción; el perfil de calidad elige. Pixi admite nombres con sufijo de resolución ⚠️ |
| Mipmaps | desactivados en sprites a ≈ 1:1; activados en fondos grandes que se reducen |
| Compresión | WebP en iOS ≥ 14 y Android modernos; texturas comprimidas por GPU (KTX2/Basis) como optimización posterior |
| Memoria | 2048² RGBA = **16 MiB**; con ~150 MB ⇒ ≤ ~8 páginas residentes: héroe 1–2, enemigos 1, VFX 1, región activa 3–4. Se **descarga** el arte de la región anterior al cambiar |
| Carga | *bundles*: `boot` (héroe, VFX, UI, texturas procedurales) y `region:<id>`; la sala siguiente se precarga durante el fundido; pantalla de carga mínima |
| Desarrollo | texturas **procedurales** (canvas) para pruebas: ✅ el *benchmark* ya genera su atlas así; ningún test depende de arte real |
| Caché | `SpriteAssetManager`: **una sola descarga** por atlas aunque se pida varias veces a la vez, **ref-count** de instancias, liberación al llegar a cero, una carga fallida no envenena la caché (mismas garantías que el `AssetManager` actual ✅, que se portan con sus tests) |

> **Implementado (Prompt 7, S35):** el camino de **archivos** existe y está probado — [ART-PIPELINE-2D.md](ART-PIPELINE-2D.md) partes B y C: contrato declarativo (`presentation/artManifest.ts`, `presentation/artAtlas.ts`: puros), empaquetador sin pérdida (`tools/assets/`: `npm run assets:pack` / `assets:check`), y la **biblioteca de arte** (`assets/artLibrary.ts` + `assets/artIO.ts` + `app/art.ts`) con política `boot` / `zone` / `lazy`, páginas cacheadas por URL con cuenta de referencias, y *chunk* aparte que **una página sin arte no descarga**. Dos matices respecto a la tabla de arriba: (1) **la variante 1× ya no se «deriva en la construcción»**: el empaquetador **no remuestrea** (tocaría los píxeles del arte del usuario); las variantes de resolución las exporta el artista y el motor **elige** entre ellas; (2) **no se usa `Assets` de Pixi** (§7.12): la carga de PNG es `fetch` + `createImageBitmap` + `ImageSource` (bajó el arranque en frío de 198.4 a 188.2 KB gzip).

### 7.7 VFX

`VfxDirector` escucha el bus y consulta una tabla **de datos** `VFX_BINDINGS: evento → [VfxDefinition id]`; `VfxSystem` crea, actualiza y recicla instancias. Tiempo real (inmune al hit-stop). El azar de la vista usa su propio generador, **no** el `Rng` de la simulación.

```ts
type VfxKind = 'spriteAnim' | 'particles' | 'trail' | 'arc' | 'flash' | 'shake' | 'lightPool';
interface VfxDefinition {
  id: string; kind: VfxKind; priority: number; maxLive: number;
  palette: PaletteSlot;                 // 'energy' | 'enemy' | 'accent' | 'neutral' → resuelto a tokens (GAME-SPEC-2D §3.2)
  anchor?: AnchorId;                    // se engancha a un ancla lógica del actor
  blend: 'normal' | 'add';
  params: …                             // por tipo: vida, tamaño, curvas de alfa/escala, velocidad, gravedad…
}
```

- **Arco de ataque** (`arc`): media luna procedural parametrizada (radio, ángulo, grosor, vida), sin arte externo. **Estela de dash** (`trail`): cadena de imágenes residuales con alfa decreciente. **Chispas de impacto** (`particles`): ráfaga radial con esquirlas. **Aura de *telegraph*** (`particles` + `lightPool`): violeta, con los ojos incandescentes del enemigo. **Charco de luz** (`lightPool`): sprite aditivo suave bajo el actor.
- **Texturas procedurales** (brillo suave, chispa, trazo) generadas al arrancar con un *canvas*: «VFX potentes» sin depender de arte externo.
- **Partículas pequeñas y numerosas** en un contenedor especializado de Pixi v8 (`ParticleContainer` con `Particle`) ⚠️: una sola llamada de dibujo.
- **Presupuesto y gobernador:** máximo de partículas vivas por perfil (150/300/400); al superarse se descartan los efectos de menor `priority`. **Ranuras de paleta**: la misma definición sirve para el héroe (cian) y los enemigos (violeta) y admite el acento cálido desactivado por defecto (GAME-SPEC-2D §3.5).
- **Pruebas:** la matemática de emisores (crear/actualizar una partícula) es pura y determinista con un generador inyectado; los *pools* se prueban por contadores (sin crecimiento tras calentar).

### 7.8 *Pooling*

`Pool<T>` ✅ existente se usa para: vistas de actores (enemigos), instancias de VFX, partículas, proyectiles visuales y objetos `Graphics` del *overlay*. Reglas: sin `new` ni *closures* en bucles por frame; arrays preasignados; `for` clásicos; los *handlers* de eventos de alta frecuencia no asignan objetos. **Verificación:** (1) contadores de *miss* del *pool* en tests; (2) en E2E, comparar la memoria JS usada tras forzar GC antes y después de 60 s de juego con CDP (`Performance.getMetrics`/`HeapProfiler`) ⚠️.

### 7.9 Resolución, escalado y viewport

- **Altura visible fija** (`viewHeight`, 13.5 m ✅ por defecto) y **ancho variable** entre **4:3 y 21:9**: más ancho → barras laterales de `world.void`; más estrecho que 4:3 o en vertical → aviso «gira el dispositivo». Esto evita revelar de más en pantallas ultraanchas y protege el diseño de salas.
- **Px por metro** `ppm = altoDelCanvasEnPxCSS / viewHeight`. El contenedor `world` usa `scale = ppm` en las unidades lógicas del renderer: con `autoDensity` Pixi aplica `resolution` por su cuenta (si no, habría que multiplicar por `resolution`); se confirma en el *spike* ⚠️.
- **Resolución de render** `resolution = min(devicePixelRatio, tope del perfil)` con **resolución dinámica**: bajar 0.1 si el p95 del tiempo de frame supera 20 ms durante 3 s; subir si queda < 12 ms durante 10 s. `autoDensity` para mantener el tamaño CSS ⚠️.
- **Escala del arte:** maestro a 2× (`artPxPerMeter = 160`); cada sprite se escala a `1/artPxPerMeter` para quedar en metros.
- **Nitidez:** el pivote de cámara se redondea a un píxel de pantalla (no a un metro) para evitar parpadeos de fondos con parallax; cada capa redondea el suyo.
- **Márgenes seguros:** `env(safe-area-inset-*)` solo afecta al DOM (HUD y controles); el *canvas* ocupa toda la pantalla.

Ejemplos calculados ✅ (`viewHeight` 13.5 m, héroe de 1.7 m, topes de resolución 1.5/1.75/2):

| Dispositivo | Proporción | Ancho visible | px CSS / m | Héroe (px CSS) | Resolución | Almacén de píxeles | Héroe (px de render) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Móvil 19.5:9 (844×390, DPR 3) | 2.16:1 | 29.2 m | 28.9 | 49 | ×1.75 | 1477×682 | 86 |
| Móvil Android (915×412, DPR 2.6) | 2.22:1 | 30.0 m | 30.5 | 52 | ×1.75 | 1601×721 | 91 |
| Móvil compacto (667×375, DPR 2) | 1.78:1 | 24.0 m | 27.8 | 47 | ×1.5 | 1000×562 | 71 |
| iPad Pro 11" (1194×834, DPR 2) | 1.43:1 | 19.3 m | 61.8 | 105 | ×2 | 2388×1668 | 210 |
| PC 16:9 (1920×1080) | 1.78:1 | 24.0 m | 80.0 | 136 | ×1 | 1920×1080 | 136 |
| PC ultraancho (3440×1440) | 2.39:1 | 31.5 m | 106.7 | 181 | ×1 | 3360×1440 (barras de 40 px) | 181 |

⚠️ En teléfono el héroe mide ≈ 49 px CSS (≈ 12.6 % de la altura): hay que **validarlo en un dispositivo real**. `viewHeight` por plataforma es un dato (p. ej. 12 m en móvil daría ≈ 14 %); es una decisión de calibración, no de arquitectura (R4/R29).

### 7.10 Adaptación a móviles y presupuesto

| Perfil | Resolución máx. | Partículas | Parallax | Filtros | Charcos de luz | Variante de atlas | Tope de fps |
|---|---:|---:|---:|---|---|---|---:|
| `low` | ×1.25 | 150 | 2 capas | ninguno | no | 1× | 60 |
| `medium` | ×1.75 | 300 | 3 capas | ninguno | sí | 2× solo héroe | 60 |
| `high` | ×2.0 | 400 | 4–5 capas | ≤ 2 pasadas a pantalla completa | sí | 2× | 60 |

- **Autodetección** por `hardwareConcurrency`, `deviceMemory`, cadena del renderer WebGL y **gobernador en vivo**; el jugador puede forzar el perfil en Ajustes.
- **Presupuesto de partida** ⚠️ (a validar en dispositivo): ≤ 60 *draw calls* por frame · ≤ ~150 MB de texturas · ≤ 400 partículas · simulación ≤ 2 ms/tick · CPU de render ≤ 6 ms en gama media · **0 asignaciones por frame** estable.
- **Sin filtros costosos en móvil:** el desenfoque de fondos va **horneado** en el arte; el *palette-swap* en `low` usa variantes pre-horneadas.
- **Batería y calor:** tope de 60 fps, pausa en segundo plano ✅, modo opcional de 30 fps.
- **Memoria:** *bundles* por región, descarga al cambiar de región, atlas ≤ 2048.
- **Interfaz DOM:** solo `transform`/`opacity` en animaciones, sin *layout* por frame, escrituras agrupadas en el *hook* de frame (§8).
- **Pantalla:** apaisado fijo (Capacitor); *safe areas*; `touch-action: none` ✅.

**Medido en el Prompt 4 ✅** (Chromium con GL por software: sirve para **comparar**, no como cifra absoluta; contador de llamadas GL envuelto, mediana y peor caso de 120 fotogramas):

| Escena | *Draw calls* (peor) | Contenido |
|---|---:|---|
| Escena de estrés `?lab=stress` (el *benchmark* de S1) | 5 (5) | 800 sprites animados de **un** atlas, 4 capas de *parallax*, 1 filtro, 240 partículas |
| Laboratorio de VFX con el momento más cargado (muerte + impacto + daño + remate a la vez) | 5 (6) | héroe, dummy y 4 efectos a la vez |
| **R1 entera**, de la entrada a la salida (héroe, slime, aviso, VFX, fondo de 4 capas, puerta, columna de salida) | 12 (**14**) | la escena real del juego |
| Presupuesto | **≤ 60** | |

**Por qué la escena real cuesta ≈ 3× más que el *benchmark* con muchísimos menos objetos:** una *draw call* no es un sprite, es un **lote** (*batch*) y un lote se rompe cada vez que cambia la textura o el modo de mezcla. El *benchmark* tiene una textura y una mezcla: 800 sprites caben en un lote. La sala real alterna: terreno (`Graphics`, normal) → héroe (atlas) → cada baba (aura *aditiva* · tinta *normal* · luz de ojos y destello *aditivos*, **2 lotes por baba**) → VFX normal → VFX aditivo → cada una de las 4 capas de fondo (cada una es su `Graphics`) → columna de luz. Consecuencias que se mantienen: el coste crece con el **número de cambios de textura/mezcla**, no con el de sprites (diez slimes son ≈ +20 lotes, no +10 000 píxeles de trabajo); añadir una pieza aditiva en medio de las normales es lo caro; y el margen (≈ 46 de 60) se gasta en enemigos, HUD (DOM: 0) y capas de arte, no en los 800 sprites del *benchmark*. Si algún día falta, la palanca es agrupar lo aditivo de todos los actores en **una** capa (auras detrás, luces delante) en vez de intercalarlo con cada cuerpo.

> **Implementado en el Prompt 6** (S30): la calidad es un ajuste guardado (`auto` · `low` · `high`; `QUALITY_SETTINGS` en `presentation/viewport.ts`) que fija el tope de resolución (×1.25 / ×1.75 / ×2) y los presupuestos de partículas (150 / 300 / 400) y de efectos de *sprite* (24 / 40 / 64), **en vivo** (`Renderer2D.setQuality` y los efectos se reconstruyen) y desde el primer fotograma al recargar. ⚠ **La autodetección de hardware de arriba NO existe** (no se mira la GPU ni el modelo del dispositivo). **Desde el Prompt 20 `auto` sí mide una cosa, la que cualquier dispositivo puede decir: cuánto tarda cada fotograma** (`presentation/qualityGovernor.ts`, puro; `Game2D.judgeQuality`): empieza en el perfil equilibrado (`medium`) y, si durante varios segundos seguidos la mayoría de los fotogramas pasan de 24 ms (por debajo de ~41 por segundo) —sin contar los del menú abierto, la página oculta ni el mundo retenido en negro—, **baja a `low` una vez**, reconstruye los efectos con ese perfil y lo deja dicho en el registro. Nunca vuelve a subir solo, **no se guarda** (el ajuste sigue siendo «Automática» y la siguiente visita empieza equilibrada) y no actúa sobre `low` ni `high`, que son del jugador. Está desactivado bajo `?hooks=1` (el dibujo por software de las pruebas es lento por naturaleza) salvo `?adaptive=1`. El resto de la columna (parallax, filtros, atlas, 30 fps) sigue sin hacer. Ver [PROMPT20-LOG §7](PROMPT20-LOG.md#7--pilar-5--estabilidad-errores-y-sesión-larga).

**Medido en el Prompt 6 ✅** (Chromium con GL por software): peor momento de cada escenario E2E ≤ **22** *draw calls* de 60 (R1 12 · sala completa 14 · la pelea con el jefe, avisos, héroe y efectos 15 · una partida aleatoria de 1600 rondas 22, con 300 partículas).

**Bundle JS ✅** (`npm run bench:bundle`, arranque en frío de R1 en el *build* de producción): **195.6 KB gz** (624 KB sin comprimir, 27 *scripts*) frente al presupuesto de ≤ 200 KB gz; `dist/` contiene 237 KB gz porque incluye los laboratorios (herramientas de desarrollo, partidas en *chunks* aparte) y los *renderers* WebGPU/Canvas que Pixi solo pide si la plataforma los necesita. **El margen es de ≈ 4 KB**: el HUD, las cartas y el audio de los Prompts 5–7 obligarán a recortar Pixi (importar solo lo usado) o a revisar el presupuesto.

> **Estado tras el Prompt 6:** arranque en frío de R1 **198.4 KB gz** (31 *scripts*; margen **1.6 KB**) y **212.9 KB gz** toda la primera sesión (35 *scripts*; lo diferido, 14.4 KB: efectos, partículas y vistas del jefe). Cómo se mantiene bajo el techo: los **efectos** (`app/effects`) y las **vistas del jefe** (`app/bossViews`) se descargan **después del primer fotograma**; el **menú de ajustes** y sus palabras (`i18n/menuCatalogs`) y las **herramientas de desarrollo** (`app/devTools`) son *chunks* bajo demanda; los **ganchos de pruebas** (`app/testHooks`) viven en un *chunk* diferido que **no importa ningún módulo que el juego ya use** (un módulo compartido entre dos *chunks* se parte en un trozo propio que viajaría con el arranque). Palancas que quedan sin tocar: `InteractableViews` / `SealView` al *chunk* diferido (≈ 1.5 KB gz) y paquetes por sala (≈ 3 KB gz, Prompt 7). Cifras y diagnóstico de cada paso: [PROMPT6-LOG](PROMPT6-LOG.md).

### 7.11 Depuración visual

Modo de depuración **oculto** ✅ (`?debug=1` o tecla `` ` ``): *overlay* de colliders, **hitboxes y hurtboxes**, límites de cámara, *draw calls* (contador de llamadas GL como en el *benchmark* ✅), FPS ✅, pausa/paso/escala de tiempo ✅, inspector de *tuning* ✅ (se reutiliza para combate, magia, botellas y gestos). `window.__troid` ✅ conserva su forma (el E2E depende de ella) y añade `view: { drawCalls, sprites, textures }`.

### 7.12 Verificado frente a pendiente (API de Pixi v8)

Actualizado al terminar el Prompt 4: lo que era intención de diseño ahora está **verificado con el código que corre** (`pixi.js@8.22.0`, Chromium con GL por software) salvo lo marcado ⚠️.

| Aspecto | Estado |
|---|---|
| `Application` + `await app.init({ preference: 'webgl', antialias: false, autoStart: false, background, resolution, autoDensity: true, powerPreference: 'high-performance' })`, `app.canvas`, `app.render()` a mano (sin *ticker* de Pixi), `app.renderer.resize(w, h, resolution)` | ✅ `render/Renderer2D.ts` |
| `Sprite`, `Texture`, `Rectangle`, `Texture.from(canvas)`, `new Texture({ source, frame })`, `sprite.anchor`, `position.set`, cambiar `sprite.texture` | ✅ atlas procedurales (`assets/`), `ActorSprite`, VFX |
| `Container` (`pivot`, `scale`, `skew`, `position`, `blendMode`, `label`, `sortableChildren`) | ✅ grafo de escena de `render/layers.ts` y `ProceduralActor`. *Render groups* y `cullable`: **no usados** (R1 son ≈ 12 *draw calls*; no hacen falta) |
| `Graphics` (API encadenada de v8: `rect`, `roundRect`, `ellipse`, `moveTo/bezierCurveTo/closePath`, `.fill()`, `.stroke()`) | ✅ **con una trampa**: las curvas se subdividen con una tolerancia en las unidades *propias* de la forma; dibujadas en **metros** (un ojo de 0.15 m) salían como polígonos. Las formas curvas se dibujan en **centímetros** y se reducen con `scale` (`ProceduralActor`) |
| `ParticleContainer` (`new ParticleContainer({ texture, dynamicProperties })`) + `Particle` (`addParticle`/`removeParticle`, `tint`, `alpha`, `scaleX/Y`, `rotation`) | ✅ `vfx/VfxSystem` (un contenedor aditivo y otro normal) y escena de estrés; el modo de mezcla **no se hereda** de forma fiable: se pone explícito (`blendMode = 'add'`) en cada pieza aditiva |
| `ColorMatrixFilter` sobre una capa | ✅ escena de estrés (`filter=true`): sigue en ≈ 5 *draw calls* |
| `resolution`, `autoDensity` | ✅ (`min(dpr, 1.75)`; E2E con DPR 1 y 3). `powerPreference` ✅ pasado a `init`. `roundPixels`: se redondea la **posición de cámara a píxel de dispositivo** (`worldTransform`), no `roundPixels` |
| 1 *draw call* para 800 sprites de un atlas | ✅ 5 con 4 capas, 1 filtro y 240 partículas (ver §7.10) |
| `Assets` / `Spritesheet` | **No usados (decisión)**: `SpriteAssetManager` propio (carga por definición, cuenta de referencias, validación del contrato) sobre atlas generados o PNG; encaja con `SpriteSetDefinition` |
| Multitáctil (`pointerId` independientes) en Chromium con toques CDP | ✅ (auditoría); el reconocedor de gestos es del Prompt 5 |
| Reconstrucción de texturas tras pérdida de contexto | ⚠️ por verificar (Prompt 7) |
| Rendimiento en WebView de iOS y de Android reales | ⚠️ no verificable aquí |

---

## 8. HUD y UI (DOM)

**Decisión (DC-05):** el HUD, los controles táctiles, los iconos de interacción y los overlays son **DOM**, no Pixi. Motivos: texto localizable (incluidos CJK posteriores) sin atlas de glifos; zonas seguras con `env()`; *hit-testing* nativo y multitáctil por `pointerId`; accesibilidad; y que el HUD **no dependa del renderer** (regla `ui/` ↛ `render/`). Coste: composición DOM sobre el *canvas*; se mitiga con `transform`/`opacity`, escrituras agrupadas y actualización solo ante cambios ⚠️ (medir en Android de gama baja, R19).

- **Patrón:** `HudModel` (plano, puro) ← eventos; `HudView` lo vuelca al DOM **solo si cambió** en el *hook* de frame. Barras con `transform: scaleX()`; segmentos y viales con clases de estado.
- **Pila de capas:** `canvas` → `#ui` → HUD (`pointer-events: none`, salvo los viales) → `#touch` (zonas y botones) → prompts de interacción y chip → overlays (derrota, fundidos, aviso de giro, pausa).
- **Tema:** variables CSS generadas desde `presentation/palette.ts`; *skins* reemplazables por PNG con un manifiesto, sin tocar `HudModel`.
- **i18n:** `HudView` solo llama a `t(clave)` (§9). Sin números ni texto permanentes.
- **Accesibilidad:** opción de reducir destellos y sacudidas; contraste ≥ 4.5 : 1 en textos.
- **Pruebas:** DOM con `happy-dom` ✅ (ya es *devDependency*): el modelo y la vista se prueban sin navegador.

> **Implementado en el Prompt 5** (S14, S17, S18): el patrón es **simulación → `GameSession.status()` → `HudModel` → `HudView`**; la vista escribe **solo lo que cambió** (probado con `MutationObserver`: 20 fotogramas idénticos = 0 mutaciones) y los transitorios de interfaz (fantasma de vida, sacudidas, *pop* del vial) corren en **tiempo real**, así que se ven durante un *hit-stop*. Pila de capas real (`z-index`): `canvas` → controles táctiles **20** → botón de pausa **24** → HUD **25** (`pointer-events:none`, salvo los viales) → icono de interacción **26** → título de derrota **40** → menú de ajustes **45**; `#ui` es transparente al puntero **salvo lo que lo pide** (`pointer-events:auto`). El **menú de ajustes** (`ui/settings/SettingsMenu`) y las **herramientas de desarrollo** (`app/devTools`, panel `?debug=1`) son *chunks* **bajo demanda**: una carga normal no los pide (lo comprueban los E2E `language` y `devtools`). Capa extra: `ui/safeArea` lee `env(safe-area-inset-*)`; todo se coloca dentro de la zona segura a la `uiScale` de la ventana.

> **Ampliado en el Prompt 6** (S29–S31): la **barra del jefe** es DOM (`ui/hud/BossBarModel` puro + `BossBarView`, `z-index` 24, `pointer-events: none`) y se coloca con una función pura (`bossBarLayout`: abajo al centro del área segura y **fuera del camino de los botones táctiles**). La **geometría** de toda la interfaz son funciones puras de la ventana y sus márgenes (`ui/touch/layout`, `ui/hud/layout`, `ui/hud/bossBarLayout`, `PauseButton.pauseBox`): `tests/unit/ui/mobileGeometry.test.ts` las comprueba en 10 clases de ventana × 4 márgenes × tamaños × lados × posiciones, y el E2E `mobile` lee **los rectángulos del DOM** en Chromium con `isMobile` + `hasTouch` y toques CDP de varios dedos (⚠ ver [MOBILE-CALIBRATION](MOBILE-CALIBRATION.md): **nada se ha calibrado en un dispositivo real**). El menú gana volumen, calidad, teclas y disposición táctil, en su *chunk* con su propio catálogo de palabras.

> **Ampliado en el Prompt 14** ([PROMPT14-LOG](PROMPT14-LOG.md)): el HUD se rehízo sobre el mismo patrón (`status()` → `HudModel` → `HudView`) con **otros tres campos del *snapshot*** (`life.guard01`, `card.cost`, `bottle.secondsLeft`: lo que ya sabía la simulación) y dibuja **cifras, no palabras**. **El HUD, los negros de derrota y de cambio de zona, el icono de interacción, el botón de pausa y los avisos de guardado viajan en un *chunk* diferido** (`app/overlays.ts`, 11.0 KB gz): el primer fotograma no los necesita (el telón de arranque sigue levantado) y **el arranque en frío vuelve a 197.7 KB gz** (presupuesto 200). **El menú de pausa es otro *chunk* aparte** (`app/menu.ts` + `ui/settings/*`, 17.4 KB gz, con su propio catálogo de 143 claves): una lista (`PauseMenu`) que construye **al abrirlas** sus pantallas (`SettingsMenu` en dos, `SavesScreen`, `ProfileScreen`); el anfitrión de cada pantalla es una interfaz pequeña (lo que lee y lo que pide), y `app/menu.ts` es el único sitio que conoce `Game2D`. **La pausa detiene el mundo**: `render()` calcula `worldDt = 0` con el menú abierto y se lo da a todo lo que pertenece al mundo (animaciones, VFX, luces, escenario, cámara, transitorios del HUD); el HUD detiene sus animaciones CSS con `data-paused`. Capas (`z-index`): controles táctiles 20 · botón de pausa 24 · HUD 25 · icono de interacción y avisos 26 · derrota 40 · **menú de pausa 44 (sus pantallas dentro, a 45)**. Los ajustes **nunca llegan a la simulación** (`tests/unit/architecture.test.ts` lo impone: solo `app/`, `ui/` y `save/` los nombran) y la geometría (`computeTouchLayout`, `pauseBox`) conoce el tamaño de la interfaz que el jugador eligió.

> **Reemplazado en el Prompt 17** ([PROMPT17-LOG](PROMPT17-LOG.md)): la **vista** y el **modelo** del HUD se rehicieron otra vez, sobre el mismo patrón y **la misma puerta** (`status()` → `HudModel` → `HudView`; `PlayerStatus` no cambió) pero con **los PNG del artista** en lugar de formas dibujadas con código: `ui/hud/png/original/` guarda los dos PNG entregados **byte a byte** y `ui/hud/png/*.png` las diez piezas que salen de ellos (`tools/hud/pieces.ts`; `npm run hud:cut` las escribe y `hud:check`, parte del *build*, las comprueba). `HudView` es un `<img>` por pieza en **el lienzo del artista a 1:1**, con **una sola escala** para todo el bloque (`artGeometry.ts` dice dónde está cada pieza; `layout.ts`, cuánto mide y dónde va), y **lo único que escribe es el número** de cada barra. `HudModel` (puro) da, por barra, **el valor real** (`current`, `max`, `percent`: nunca animados) y **dónde está la imagen** (`edge`) y hasta dónde llegó lo perdido (`wear`), que avanzan con el `dt` del fotograma —**0 con el menú abierto** (las imágenes esperan con el mundo) y, como mucho, `MAX_STEP_SECONDS` (0.1 s) por fotograma—; `barLayout.ts` (`placeBar`, puro) convierte eso en dónde van la imagen clara, la oscura y el rectángulo blanco. Ya no hay tarjeta del poder en el HUD, ni glifos de teclas, ni segundos de recarga; el HUD **sigue sin conocer** al jugador, los recursos ni ninguna entidad.

> **Ampliado en el Prompt 19** ([PROMPT19-LOG](PROMPT19-LOG.md)): **la pausa se abre sobre el mapa del mundo.** El modelo del mapa es **puro y vive en `world/`** (`world/worldMap.ts`: `buildMapLayout(WORLD, ROOMS)` coloca las salas por sus puertas; `mapScene(layout, entrada)` dice qué ha ganado el jugador); **no hay un registro propio de lo descubierto**: lo que recibe es la lista de salas visitadas que el juego ya cuenta y guarda (`PlayStats.rooms` → `ProgressData.stats.rooms`, la que lee también el perfil), las banderas del mundo, la sala y la posición del héroe y el punto de control (`app/menu.ts` los reúne y los vuelve a pedir **cada vez que se abre el menú**). La vista (`ui/map/`: `viewport.ts` —la aritmética de ver un mapa, pura—, `MapView` —SVG con una capa del mundo, escalada, y otra de marcas de tamaño fijo—, `mapIcons`, `mapStyle`) solo conoce ese modelo y viaja con el menú en su *chunk* diferido: **nada del mapa entra en el arranque en frío**. `PauseMenu` es ahora un marco de dos columnas —el panel principal (el mapa, o la pantalla de la opción elegida en su lugar) y la columna de opciones— con **Reanudar, Mapa, Controles, Sonido, Ajustes, Partidas y Perfil** (`SettingsMenu` ganó la pantalla `sound`; la prueba de arquitectura sigue vigilando que `world/` no importe `content/` ni la interfaz). El botón de pausa está en la esquina superior derecha (`ui/touch/layout.pauseOrigin`, pura). Y una regla de las pantallas táctiles: **Chromium no hace `click` de un toque que sigue a un arrastre o a un pellizco sobre una superficie `touch-action: none`** (Prompt 15 §6.4), y el mapa lo es: las entradas de la columna y los botones del mapa actúan, por eso, al **levantar el dedo** (`app/press.onPress`).

---

## 9. Localización

- **Módulo `i18n/` (puro):** `createTranslator(locale, fallback = 'en')` → `t(clave, params?)`. Interpolación `{nombre}` y plurales con `Intl.PluralRules`. Catálogos `locales/es.json`, `locales/en.json` (más idiomas = más archivos, **sin tocar código**).
- **Claves** `área.entidad.campo` (`hud.life`, `card.magicBolt.name`, `interact.open`, `death.title`, `settings.language`). Las definiciones guardan `nameKey`/`descKey`; **nunca** texto.
- **Selección:** idioma del dispositivo si es `es*`/`en*`, si no inglés; se guarda en `SettingsData.language`; cambio en caliente con el evento `i18n:changed`.
- **Fuentes:** pila del sistema con respaldo; sin texto horneado en texturas; maquetación elástica (+40 % de longitud).
- **Pruebas:** paridad de claves y de parámetros entre idiomas · toda clave referenciada por el contenido existe · ningún literal en `ui/` (comprobación estática en el test de arquitectura) · el texto de debug queda fuera del catálogo.

> **Implementado en el Prompt 5** (S18): el cambio en caliente es `Translator.changed` (un `Observable<string>` al que se suscribe la interfaz; no hay evento `i18n:changed` en el bus de juego), la selección es `chooseLocale` (pura: `?lang=` › guardado › dispositivo › inglés; un idioma sin catálogo se salta) y el idioma elegido **se guarda** en los ajustes (`save/`, §11) y se aplica a `<html lang>`. Los nombres de idioma se muestran en su propio nombre (`Intl.DisplayNames`).

---

## 10. Audio (arquitectura)

**Construido en el Prompt 18** ([bitácora](PROMPT18-LOG.md): qué hay, cómo se mide, qué falta). El sonido es **vista**: la simulación no sabe que existe; solo levanta sus eventos de siempre y un director los traduce a *señales*. Nada del motor entra en el arranque en frío: viaja en un *chunk* (`app/audio.ts`) que `Game2D` pide cuando la página está ociosa.

| Pieza | Papel |
|---|---|
| `presentation/audioCues.ts` (puro) + `audio/AudioDirector.ts` | las **36 señales** del juego (`attack`, `step`, `hurt`, `bossWake`…), cada una atada al evento de la simulación que la levanta, con lugar, intensidad y variante. Deterministas |
| `audio/soundMap.ts` (puro) | señal + variante + intensidad → sonidos del manifiesto (golpe ligero o pesado, paso según el suelo, un aterrizaje de menos de 0.1 no suena) |
| `audio/zoneAudio.ts` (datos) | sala → pieza de música, cama de ambiente, suelo, eco, sonidos sueltos y grupos de archivos que necesita |
| `audio/conductor.ts` | **el director de orquesta**: sigue al héroe y a lo que le pasa; decide música (estado, no evento: pedir la que ya suena no cambia nada), cama, eco, latido, capa de peligro (`drive`, en tiempo de **juego**), *stingers* (solo el mayor de un mismo momento) y la pausa |
| `audio/engine.ts` | **el** `AudioContext` (uno, a 48 kHz, creado en el primer gesto); buses efectos · ambiente · música · interfaz · *stingers*, puerta del mundo (la pausa la cierra), atenuación y color de la música, eco por sala (respuesta al impulso fabricada en el navegador), limitador; voces con enfriamiento, tope por sonido y tope global (24 + 12 que se apagan), variación controlada, panorama y distancia. Los niveles se mueven con **rampas** (`glide`) |
| `audio/loader.ts` | carga por **grupos** (`core`, `boss`, `amb`, `amb.<cama>`, `music.<pieza>`, `music.<pieza>.drive`), decodificados con un contexto sin conexión (no necesitan gesto), retenidos mientras el héroe los usa y soltados con gracia; **nunca falla el juego**: formato alternativo, reintento diferido, tiempo máximo |
| `audio/loops.ts` | lo que suena sin parar: una pieza a la vez, fundido cruzado, capas que giran juntas (`drive` perezosa), jamás dos copias |
| `audio/seam.ts` (puro) | vuelve a cerrar la costura de un bucle ya decodificado (un códec con pérdida la reabre) |
| `audio/levels.ts` + `presentation/audioMix.ts` | los cuatro volúmenes (general, música, efectos, ambiente), su curva (cuadrado) y qué es «silencio» (un nivel 0: no se arranca, no se carga, no se mantiene) |
| `app/audio.ts` | el *chunk* diferido: manifiesto, formatos, cargador, motor, canales, director de orquesta, desbloqueo por gesto, congelación con la página en segundo plano |
| `public/audio/index.json` (datos) + `tools/audio/` | el manifiesto (id → archivos Opus y MP3, bus, grupo, recorte, enfriamiento, voces, prioridad, eco, variación) y **la herramienta que produce los archivos** desde código (`audio:build`, `:balance`, `:check`, `:verify`) |

**Reglas de dependencia**: `audio/` no importa de `save/` (ni de `Settings*`): los niveles llegan como números desde `app/`. Cada sonido se reemplaza cambiando el manifiesto, sin tocar quien lo dispara.

> **Historia.** Tras el Prompt 14 solo había la costura (17 señales, sin motor: el volumen general estaba «preparado»). La tabla de planificación de los Prompts 3 y 4 (`AudioEngine`, `AudioDirector`, `AudioManifest`, `MusicDirector`) se cumplió con otros nombres: el `MusicDirector` es el `Conductor` con los `LoopChannel`; el formato final es Ogg Opus + MP3 (no AAC); y la música no se emite en *streaming* sino que se decodifica entera **por pieza y con liberación** (una pieza de 43 s son ~16 MiB decodificados; ver el [§3.3 de la bitácora](PROMPT18-LOG.md#33-los-bucles-y-la-memoria)). Las 17 señales del Prompt 7 (S41) son las primeras 17 de las 36.

---

## 11. Persistencia (arquitectura)

Módulo `save/` (puro; el almacenamiento se inyecta). Se separan **progreso** y **ajustes**:

```ts
interface SaveData {                    // versión 1
  version: number;
  progress: {
    abilities: string[]; cards: string[]; equippedCard: string | null;
    maxLife: number; bottleSlots: number;
    flags: string[]; visitedRooms: string[];
    checkpoint: { room: string; entry: string } | null;
  };
}
interface SettingsData {                // versión 1
  language: 'es' | 'en' | string;
  volume: { master: number; music: number; sfx: number; ambient: number; ui: number };
  bindings: Partial<Bindings>;          // remapeo
  touch: { scale: number; opacity: number; layout?: Record<string, { dx: number; dy: number }> };
  quality: 'auto' | 'low' | 'medium' | 'high';
  accessibility: { reduceFlashes: boolean; shake: number };
}
```

- **Adaptadores** (`StorageAdapter`: `get/set/remove`, asíncronos): `LocalStorageAdapter` (web), `CapacitorPreferencesAdapter` (nativo; el almacenamiento del WebView puede purgarse, R7), `MemoryAdapter` (tests).
- **Escritura segura:** `clave.bak` ← anterior · `clave` ← nueva · se valida y se borra el `.bak`. **Carga:** `clave` → si falla, `clave.bak` → si falla, partida nueva **conservando** la copia corrupta (`clave.corrupt`).
- **Migraciones:** funciones puras `v→v+1`, con **archivos dorados** de cada versión en las pruebas. El sello de tiempo lo añade la plataforma (la simulación no usa `Date.now`).
- **Cuándo:** en cambios de sala y en puntos de guardado (progreso) · al cambiar un ajuste (ajustes). Reglas de muerte en datos (`DeathFlow`).
- **Fases:** contratos en el Prompt 4/5, ajustes en el 5, progreso en el 6.

> **Implementado en el Prompt 6** (S24, S30) — lo construido difiere del esbozo en esto: **`ProgressData` v1** (`troid.progress`, `saveVersion`) = `{ at, checkpoint, flags, abilities, cards: { owned, equipped }, bottleSlots }` (sin `maxLife` ni `visitedRooms`: no hacen falta; las banderas son el progreso); **`SettingsData` v2** (`troid.settings`, `version`) = `{ language | null, volume: { master }, quality: 'auto' | 'low' | 'high', keys: { acción: tecla }, touch: { scale, opacity, side, offsetX, offsetY } }` (un solo volumen, una tecla por acción, sin accesibilidad). Los dos viven sobre **`SafeStore<T>`** (escritura segura con `.bak`, lectura de vuelta, `.corrupt`, cola serie, nunca lanza) y se **reparan al leer y al escribir**; cada versión tiene su archivo dorado y la cadena de migraciones (`SETTINGS_MIGRATIONS[1]`: 1 → 2). El progreso se guarda con `app/progressRecorder` (una vez por ráfaga, tras el tick). **No existen** el sello de tiempo ni `CapacitorPreferencesAdapter` (Prompt 7).

> **Implementado en el Prompt 5** (S18, endurecido en S20): `save/` es **puro** y el almacenamiento se inyecta (`StorageAdapter` asíncrono; `MemoryStorage` en pruebas; `app/storage.ts` aporta `LocalStorageAdapter`, con cada acceso protegido: una lectura imposible es «nada guardado» y una escritura imposible lanza para que el *store* lo cuente **una vez** y el juego siga con lo que tiene en memoria; sin almacenamiento alguno cae en memoria). **Solo `SettingsData` v1** = `{ version, language: string | null, touch: { scale, opacity } }` (⚠ **desviación menor**: sin volumen, *bindings*, calidad ni accesibilidad, que no existen; cada uno llegará **por migración**, con su archivo dorado). `SettingsStore` **nunca lanza**: carga `clave` → si no se puede leer la **conserva** como `clave.corrupt` y prueba `clave.bak` → defaults (un valor de una **versión posterior** se aparta, no se pisa); escribe `clave.bak` ← anterior **buena** · comprueba el respaldo · `clave` ← nuevo · lo lee de vuelta · borra el `.bak`; las escrituras van **en cola** y un valor idéntico no se reescribe. **Probado con un sondeo de fallos aleatorios** (`storageSoak`: escrituras que lanzan, que guardan la mitad, que se pierden en silencio, borrados que fallan y el proceso muerto a mitad de un guardado): una carga limpia **jamás da algo inválido ni más viejo que el último cambio que se guardó bien**. El sello de tiempo, el progreso (`SaveData`), los puntos de guardado y `CapacitorPreferencesAdapter` **no existen todavía** (Prompt 6/7).

> **Ampliado en el Prompt 14** ([PROMPT14-LOG §6](PROMPT14-LOG.md#6--el-guardado-etapa-d)): **`ProgressData` v2** (`+ stats {ticks, deaths, kills, rooms}`, `+ savedAt`; migración 1 → 2 con archivo dorado) y **`SettingsData` v3** (`+ accessibility {reduceFlashes, reduceShake, hudScale}`, `+ slot`). **Tres ranuras** (`save/SaveSlots`): cada una es **su propio `ProgressStore`** sobre su clave (`troid.progress`, `.2`, `.3`; la 1 es la clave de siempre) con sus propios `.bak`/`.corrupt`; mirarlas es de **solo lectura** (`SafeStore.inspect`); empezar de nuevo conserva lo ilegible aparte (`SafeStore.restart`). `app/gameSaves` (frío) decide **cuándo**: al ganar algo (el grabador), cada 20 s si hay ≥ 30 s jugados, al ocultarse la página y a mano; `app/saveActions` (diferido) hace lo que solo hace el menú: cambiar de partida (guarda la actual primero y **recarga**), empezar de nuevo, borrar, exportar (`troid-partida-N-AAAA-MM-DD.json`) e importar (≤ 64 KiB, por la misma lectura que cualquier guardado). **Protección contra otra pestaña**: `SafeStore.writeGuarded` pregunta **dentro de la cola de escritura** qué hay guardado y el grabador rehúsa escribir encima de algo posterior a lo que esta página conoce (`ProgressStore.saveGuarded`). **`localStorage` y no IndexedDB** (una partida de ≈ 0.5 KB y una escritura síncrona que acaba antes de que la página se vaya), con `navigator.storage.persist()` **solo si el jugador lo pide**; el almacenamiento sigue **inyectado**, así que el adaptador nativo no cambia nada. **El reloj lo pone la plataforma** (`SavePlatform`: `now`, `reload`, `onLeave`, `every`): la simulación sigue sin tener ninguno. Límites: local, sin nube, sin protección contra trampas.

> **Ampliado en el Prompt 15** ([PROMPT15-LOG §5](PROMPT15-LOG.md#5--ajustes-versión-4-y-su-migración)): **`SettingsData` v4** — `touch: { scale, opacity, buttons: { attack?, dash?, ability?: { x, y, scale } } }` sustituye a `side`/`offsetX`/`offsetY` (el bloque entero) por **un lugar y un tamaño por botón** (`x`, `y`: fracción del área segura; `scale`: 70 – 150 %). Se repara al leer y al escribir (solo los tres botones conocidos, posiciones finitas en 0 – 1, tamaños en sus límites, cuatro decimales, orden fijo) y la migración 3 → 4 conserva lo que el jugador tenía (el lado y los desplazamientos pasan a ser el lugar de cada botón, calculados sobre la pantalla de referencia; archivo dorado `settings.v4.json`). `SettingsStore.update` mezcla `touch` superficialmente: `buttons` se reemplaza entero y «restablecer» es `buttons: {}`.

---

## 12. Datos y contenido

`PlayerDefinition · EnemyDefinition · BossDefinition · AbilityDefinition (posesión) · SkillDefinition · CardDefinition · BottleDefinition · AttackDefinition · InteractableDefinition · RoomDefinition · RegionDefinition · SpriteSetDefinition · VfxDefinition · AudioDefinition · RoomArtDefinition` — tipos en su módulo, **instancias** en `content/`. `ContentRegistry` indexa por id y `validateContent()` comprueba la integridad referencial al arrancar y en tests (✅ el mecanismo está previsto desde la fase 1; se implementa con el primer contenido real del Prompt 4).
Los textos viven en `i18n/locales/` y el contenido solo guarda claves.

## 13. Cámara

`CameraRig` ✅ se conserva como matemática pura (centro, `viewHeight`, zonas muertas, *look-ahead*, política vertical, límites, zoom, foco, *shake*). `CameraAdapter2D` (en `render/`) convierte el resultado en transformaciones del contenedor `world` con `worldTransform`. Los campos 3D (`projection`, `fovDeg`, `pitchDeg`, `swayDeg`, `near`, `far`, `distance`, `position`, `lookAt`) se retiran en el paso S4 junto con los 4 tests de pose 3D (MIGRATION-2D §4). Transición entre salas: **corte** tras el fundido; arenas: límites con *easing* (ya soportado ✅).

> **Implementado en el Prompt 6** (S26, S29): `camera/cameraZones` (puro): `roomLimits(room)` y `resolveCameraView(room, flags, x, y, out)` eligen **la primera zona cuyo rectángulo contiene los pies del héroe** y cuyas banderas lo permiten; `CameraAdapter2D.setView` actúa solo cuando **cambia la zona** y funde los límites y la altura en el `smoothTime` de la zona. Escribe en un objeto reutilizado (cero asignaciones por fotograma). Ver GAME-SPEC-2D §16.

## 14. Pruebas

| Nivel | Herramienta | Qué cubre |
|---|---|---|
| Unitario | Vitest (Node) | core ✅, movimiento ✅, combate, FSM de jugador y enemigo, magia, botellas, cartas, interacción, agacharse, muerte, **reconocedor de gestos**, animación por fases, viewport, validadores, i18n, migraciones |
| Integración | Vitest (Node) | `GameSession` headless con entradas guiadas (`Driver` ✅): salto/dash/ataque/daño/muerte/respawn, transición de sala, hit-stop con buffer, determinismo bit a bit |
| Fugas | Vitest | listeners, timers y entidades tras N ciclos de carga/descarga/respawn ✅ (patrón existente) y *pools* sin crecimiento |
| Arquitectura | Vitest | capas y reglas de §2.1 ✅ (se amplía) |
| DOM | Vitest + `happy-dom` ✅ | `HudView`, `TouchControls` (sin navegador) |
| E2E / visual | Playwright (Chromium) ✅ | arranque sin errores de consola, lienzo no vacío, capturas 844×390 y 1920×1080, *draw calls*, **toques CDP** multitáctiles, escenarios de juego |
| Dispositivo real | manual | ergonomía táctil, rendimiento, audio, ciclo de vida, almacenamiento (⚠️ no se puede automatizar aquí) |

Los tests de gameplay **no importan Pixi** (lo impide la regla de capas). Los **192 tests** actuales se conservan (MIGRATION-2D §4).

> **Estado tras el Prompt 5:** **1180 tests en 82 archivos** (617 al empezar el Prompt 5) y **23 escenarios E2E** (12 al empezar), en desarrollo y en producción. Además de los casos dirigidos, hay **sondeos aleatorios con semilla** (`tests/helpers/soak.ts` y `tests/integration/{soak,hudSoak,inputSoak,touchDomSoak,storageSoak}.test.ts`, y el escenario E2E `soak`): miles de *ticks* o eventos de juego, hits, muertes, recargas de sala, dedos, teclas y fallos de almacenamiento al azar contra invariantes que **nunca** pueden romperse (magia y vida dentro de sus barras y solo cambian por una causa, una botella recargando a la vez, el icono solo sobre algo disponible y al alcance, `PlayerStatus` de acuerdo con la simulación, el DOM del HUD de acuerdo con el estado, ninguna entrada atascada, ningún ajuste más viejo que el último guardado). Una semilla dos veces da la misma simulación bit a bit. Se pueden profundizar con `SOAK_SEEDS=300 SOAK_TICKS=20000 npx vitest run tests/integration/soak.test.ts`. El E2E `vertical` graba en Node una partida completa de R1 y la **reproduce con el teclado real** del navegador comparando un resumen de **toda** la simulación (magia, botellas, carta, objeto con icono, proyectiles incluidos) cada 50 ticks.

> **Estado tras el Prompt 6:** **1833 tests en 116 archivos** y **35 escenarios E2E**, en desarrollo y en producción, con la consola limpia. Dos piezas de infraestructura sostienen la integración: (1) **grabar en Node, repetir en el navegador** —una partida se graba en la simulación pura con un jugador *scripted* (`tests/helpers/{bot,hops,fighter,journey}.ts`) y se repite con el teclado real (o el mando abstracto) comparando cada 50 ticks un resumen de **toda** la simulación: posición, vida, banderas, salidas, `Rng`, sala y fase de transición, magia, botellas, carta, enemigos, proyectiles **y el jefe** (`tools/e2e/replay.ts`)—; el navegador no puede discrepar de la simulación en un solo bit sin que el escenario diga en qué tick; (2) `tests/integration/slice.test.ts`: el mundo entero jugado **con el recorder real** y reanudado **desde cada guardado**. Los E2E esperan **estado de la página**, no tiempos fijos (un escenario que dependía del reloj fue el que falló, y se arregló esperando fotogramas o el estado). Un escenario por cosa del Prompt 6 (`world · transition · save · checkpoint · hazard · bottle4 · progression · boss · boss-death · settings · mobile · finale`).

## 15. Depuración

Se conserva el modo oculto ✅ y se amplían: visor de gestos táctiles (origen, ejes, umbrales), panel de recursos (magia, botellas, cartas), *teleport* a salas, forzar eventos de muerte/respawn y selector de perfil de calidad.

> **Implementado:** el panel, la rejilla de colisiones y las acciones de depuración viven en `app/devTools.ts`, un módulo que **solo se descarga con `?debug=1`** (o la tecla `` ` `` en desarrollo): un jugador no descarga herramientas de desarrollo (≈ 3.6 KB gz que no entran en el arranque en frío). No importa los enemigos (los pide al juego por *callbacks*) para no crear *chunks* compartidos. Los ganchos de prueba `window.__troid` (`?hooks=1`) permiten a los E2E avanzar la simulación tick a tick, teletransportar, soltar slimes, golpear al héroe, leer el estado y manejar un mando abstracto (desde el Prompt 6 viven en `app/testHooks.ts`, un *chunk* **diferido** que recibe del juego un `HookHost`: un jugador no los descarga). El visor de gestos y el selector de calidad **no se han hecho** (no hacían falta para el Prompt 5).

## 16. Estabilidad y empaquetado (Prompt 20)

> **Implementado en el Prompt 20** ([PROMPT20-LOG §6, §7 y §9](PROMPT20-LOG.md)). Lo que cambia en la estructura, y no en las reglas del juego:

| Qué | Cómo está hecho |
|---|---|
| **Un fotograma que falla no mata el bucle** | `app/GameLoop.ts` captura la excepción de un *tick* o de un fotograma, suelta el tiempo que debía (el `FixedStepper` se reinicia: sin ráfaga), **pide el siguiente fotograma** y avisa por `LoopHooks.failed(error, racha)`. `Game2D.frameFailed` lo escribe en el registro (el primero de cada racha y uno de cada 60) y, a los **120 fallos seguidos**, detiene el bucle y carga `app/crash.ts` (un *chunk* propio: DOM puro, sin traductor ni menú) con la página «Algo ha fallado · Recargar». Sin nadie a quien avisar, el error llega al navegador tras pedir el siguiente fotograma. |
| **Un arranque que falla lo dice** | la cortina de `index.html` lleva el mensaje (ES/EN, HTML y CSS puros, `role="alert"`) y `<html data-boot>` decide si se ve: `failed` (`main.ts` captura la creación del juego; un *listener* de errores en el propio HTML marca un *script* que no llega) y `stalled` (el temporizador de 20 s, si no ha empezado nada). `app/curtain.ts`: `liftCurtain('failed')` no la levanta. Sin coste en el JS de la primera pantalla. |
| **Un solo fichero para la primera pantalla** | `vite.config.ts` → `build.rolldownOptions.output.codeSplitting.groups`: los módulos de `src/` que la página importa **estáticamente** (`tags: ['$initial']`; `main.ts` importa `Game2D` estáticamente) forman **un** *chunk* (`app-*.js`). Sin la regla, el empaquetador corta un fichero por cada módulo que usa también algún *chunk* diferido: **42 ficheros / 204 942 B** frente a **14 / 195 975 B** con el mismo código (**12 / 196 569 B** al cerrar el encargo, con todo lo demás dentro). Los *chunks* diferidos (menú, capas, arte, audio, efectos, jefe, herramientas, ganchos de prueba, `crash`, `nativeStorage`, `nativeApp`) siguen siendo diferidos y importan del `app`. `npm run bench:bundle` **falla** por encima de 204 800 B y lo corre la CI. **Consecuencia que hay que respetar: ningún módulo de `src/` espera (`await`) en su nivel superior.** Un módulo parado en un `await` de nivel superior no ha terminado de evaluarse, y un *chunk* diferido que importa de él no puede ejecutarse hasta que lo haga: con el `app` en un solo fichero, el `await import('./labs/…')` que tenía `main.ts` dejaba los laboratorios colgados para siempre en producción, sin un solo error (el servidor de desarrollo, un fichero por módulo, no lo muestra). `main.ts` arranca desde una función; la prueba `noTopLevelAwait.test.ts` lo vigila en todo `src/` y la CI juega el laboratorio `sprites` contra el *build*. |
| **Cáscara nativa (Capacitor)** | `app/nativeStorage.ts` (`@capacitor/preferences`: el guardado en `UserDefaults` / `SharedPreferences`, **probado antes de fiarse**) y `app/nativeApp.ts` (`@capacitor/app`: el botón Atrás de Android es la tecla de pausa; pasar a segundo plano abre la pausa). Ambos se piden al *shell* **por nombre** (`window.Capacitor`), sin paquete en la compilación web, cada uno en su *chunk*; sin el *plugin*, el juego sigue con `localStorage` y la pausa por visibilidad. Probados contra dobles del contrato del *plugin*; **ningún dispositivo**. |
| **Foco y mando** | `blur` de la ventana → pausa; `gamepaddisconnected` del mando en uso → pausa (`Game2D`). El mando en los menús es `ui/settings/padNav.ts` (puro: `PadStepper`, `neighbour`, `sliderStep`) + `PauseMenu.pad(frame, ahora)`; el *render* lo llama con el mismo `InputFrame` mientras el menú está abierto y solo si `device === 'gamepad'`. `KeyboardMouseSource` ignora un `mousedown` en los 700 ms siguientes a que un dedo o un lápiz se levanta (el eco de un toque que cerró un menú no es un ataque). |
| **Aviso de orientación** | `ui/overlays/RotateNotice.ts` (en el *chunk* de las capas, con su catálogo `overlay.*.json`): bajo el HUD (`hudBottom`), solo con controles táctiles y ventana más alta que ancha. |
| **Calidad «Automática» que mide** | `presentation/qualityGovernor.ts` (puro: la duración de cada fotograma entra, una decisión sale) y `Game2D.judgeQuality`: si durante varios segundos seguidos la mayoría de los fotogramas pasan de 24 ms, baja **una vez** al perfil Bajo (`Renderer2D.setTier('low')`, `rebuildEffects`, `layoutUi`) y lo deja en el registro. No sube, no se guarda, no toca Baja ni Alta, no cuenta el menú, la página oculta ni el mundo retenido en negro; apagado bajo `?hooks=1` salvo `?adaptive=1`. Cuesta 489 B del arranque en frío. |
| **Un renderer sin WebGL dibuja, y sus efectos con él** | `Renderer2D` pide a Pixi `['webgl', 'canvas']` (no deja que caiga a WebGPU, donde el juego no ha corrido nunca) y `Renderer2D.kind` dice cuál le tocó. El *pipe* de partículas llega con el *chunk* de los efectos, después de crear el renderer: `app/effects.ts` → `particlePipeFor(tipo)` instala el de **WebGL** o el de **canvas** según el tipo (antes siempre el de WebGL, que en un renderer de canvas lanzaba en cada fotograma tras el primer golpe: lo halló Firefox en la CI; en desarrollo no se ve porque Pixi trae allí todos los *pipes*). |
| **Los efectos son lo primero que se apaga** | `Game2D.frameFailed`: a los 20 fotogramas seguidos que fallan (un tercio de segundo) `giveUpEffects` los deshace y no los vuelve a hacer en la sesión (`rebuildEffects` queda en `null`: ni un cambio de calidad los recrea); el juego sigue sin ellos, como hasta que llegan. A los 120 se detiene todo y sale la página de fallo. |
| **Un error se registra con su porqué** | `core/log.ts` → `describeError`: el `stack` de Firefox y de Safari no lleva el mensaje; `Game2D.frameFailed` escribe nombre, mensaje y lugares. |
| **Ajustes que dependen del sistema** | `SettingsStore({ defaults })`: sin ajustes guardados, `defaultsFor({ reducedMotion })` (`prefers-reduced-motion`) da el juego sin temblor y con menos destellos; lo guardado no se toca. |

Pruebas de esta parte: `tests/unit/gameLoop.test.ts`, `crash.test.ts`, `curtain.test.ts`, `nativeApp.test.ts`, `nativeStorage.test.ts`, `padNav.test.ts`, `padMenu.test.ts`, `rotateNotice.test.ts`, `webMetadata.test.ts`, `qualityGovernor.test.ts`, `core/log.test.ts`, `tools/licenses.test.ts`, `particlePipe.test.ts` (el *pipe* de cada renderer), `noTopLevelAwait.test.ts` (ningún módulo de `src/` espera en su nivel superior); E2E `focus`, `resilience` (también sin WebGL **con un golpe** y con un *pipe* de partículas que falla), `privacy`, `readable`, `accessibility`, `adaptive` (calidad Automática con un dispositivo lento hecho con el gancho `slowFrames`) y `cost` (coste de JavaScript por fotograma con la CPU limitada: un indicador, no una medida de ningún teléfono); y `tools/e2e/engines.ts` (`npm run test:engines -- --browser=firefox|webkit|chromium`: el *build* de producción arranca, dibuja, mueve, ataca, pausa, guarda y recarga en cada motor; en la CI).

## 17. El mundo de siete zonas (Prompt 21)

> **Implementado en el Prompt 21** ([PROMPT21-LOG §4, §6, §7, §8 y §9](PROMPT21-LOG.md)). Lo que cambia en la estructura para que **64 salas, 14 arquetipos y 7 jefes** quepan en la misma arquitectura —datos en `content/`, reglas en la simulación pura— sin tocar las reglas de la sección 4:

| Qué | Cómo está hecho |
|---|---|
| **Una sala se dibuja** | `world/roomMap.ts`: `RoomCanvas` pinta por metros (`rock`, `earth`, `ground`, `pit`, `plat`, `spikes`, `region`, `mark`; *x* desde la izquierda, *y* **desde abajo**, con los números del juego) y `RoomMap` lee el dibujo y las marcas (`entry`, `spawn`, `exitSide`, `exitShaft`, `boss`, `shrine`, `pickup`, `seal`, `gate`) y devuelve una `RoomDefinition` de siempre: el resto del juego no sabe que la sala se dibujó. Un trazo fuera del lienzo, un pincho que no pisa nada o una marca que no existe es un **error con el nombre de la sala**. Las salas de cada zona viven en `content/rooms/<zona>.ts`; `content/rooms/kit.ts` guarda las piezas que las zonas comparten (`vessel`: una vasija; `teach`: la runa que da una habilidad; `lever`: una palanca que pone una bandera; `ANY_BLOW`: los golpes que rompen un muro). |
| **Los datos se validan antes de jugarse** | `world/validateRoom.ts` (referencias a enemigos, jefes, cartas, botellas y habilidades que existen; entradas que no meten al héroe en una pared; criaturas que no nacen dentro de la piedra; murciélagos con techo; banderas que algo pone) y `world/worldGraph.ts`: `buildWorldGraph`, `validateWorld` (referencias, entradas que no caen dentro de una salida, salas inalcanzables, banderas que nada pone, salas sin camino de vuelta y —con `requireEnd`— un final alcanzable) y **`analyzeProgression`**, que juega el mundo **sobre el papel** (qué banderas y habilidades da cada sala, qué pide cada puerta) y devuelve, por cada sala, **`via`: la puerta por la que se abre la primera vez** —el «camino»—. |
| **Un solucionador dice qué se alcanza** | `tests/helpers/reach.ts` (alcanzabilidad con un conjunto de habilidades, con los alcances medidos del controlador: esquiva 10 m, esquiva aérea 13, salto doble 16, los dos 19), `audit.ts` (por cada sala y cada entrada: qué suelos y qué puertas se alcanzan, que una puerta de habilidad pida **exactamente** lo que dice, y `unsafeArrivals`: que ninguna criatura note al héroe en una entrada) y `chain.ts` (**vuelve a jugar la cadena de saltos del solucionador en una `GameSession` real**: lo que el solucionador afirma es un camino del juego). Son ayudantes de pruebas, no código del juego. |
| **Tres habilidades de movimiento** | `player/PlayerController.ts` + `MovementTuning.ts`: **salto doble** (`airJumpsUsed`, una vez por salida del suelo), **salto de pared** (con el stick hacia una pared en el aire la caída se frena a un deslizamiento, `wall.slideSpeed`; una pulsación dentro de `wall.coyoteTime` patea hacia arriba y lejos de ella, y `wallLock` ignora un instante el stick que sigue hacia la pared para que no deshaga la patada) y **golpe al suelo** (estado `slam`: abajo + ataque en el aire, suspensión `windup`, picado a `speed`, onda `waveTicks` y retraso `landLag`; `Player.publishAnimation` lo viste con el golpe aéreo y sus fases). Cada una es una `AbilityDefinition` que **se posee** (`abilities.has('double_jump')`…): sin ella el controlador no hace nada. `grapple` y `swim` siguen declaradas con `implemented: false`. |
| **Rompibles y mejoras sin esquema nuevo** | `gameplay/Seal.ts` (sellos de energía y suelos y muros **partidos**, `style: 'crack'`: `accepts` dice qué golpes los rompen —el Rayo, `ANY_BLOW`, `slam` y `slam_dive`—, `needs` los ata a una habilidad y `flag` (`broken:*`) es lo que el mundo recuerda; una compuerta con esa bandera es el suelo o el muro que se abre) y `content/upgrades.ts` + `progression/upgrades.ts`: las vasijas de vida y de magia **no son un contador**: el máximo se **deriva** de las banderas `taken:life_N` / `taken:mana_N`, y las reliquias son habilidades pasivas (`relic_*`) que el controlador y el combate consultan donde importan (`PlayerDefinition.relics`). Guardar y cargar lo conserva sin cambiar `saveVersion`. |
| **Un registro de cerebros** | `enemies/archetypes/index.ts`: `registerBrain` / `hasBrain` / `createBrain`. El del slime viene incluido; **cada arquetipo se registra** en `enemies/archetypes/all.ts` (`bat`, `crawler`, `leech`, `piston`, `roller`, `shade`, `spitter`, `spore`, `stoneback`, `toad`, `toller`, `weaver`, `wisp`), todos sobre `BaseBrain`: un cerebro lee los números de su `EnemyDefinition` (`content/creatures.ts`) y decide el estado, y **el aviso de cada golpe es el `startup` de su ataque**. `enemies/senses.ts` son consultas puras sobre la geometría (¿hay suelo delante?, ¿ve al héroe?). `tests/unit/enemies/brains.test.ts` exige un cerebro por cada arquetipo que los datos nombran. |
| **Un motor de jefes dirigido por datos** | `enemies/boss/Boss.ts` ejecuta una `BossDefinition` (`content/bosses.ts`): patrones, fases, **y bajo qué condición se puede herir al jefe** (corona, núcleo que se abre tras una ráfaga, vientre tras un salto, caída sobre el héroe, rejilla tras chocar con una pared, corazón tras desaparecer…); `handlers.ts` (`BOSS_HANDLERS`) es el **qué ocurre** dentro del aviso y del ataque de cada patrón, y `Boss` es la máquina de estados (`dormant → intro → choose → telegraph → attack → recover → hurt → shift → dead`). El Custodio de Tinta sigue siendo la clase `Guardian`. `enemies/boss/registry.ts` (`registerBossEngine` / `createEngineBoss`) deja que `GameSession` **construya un jefe de datos sin importar el motor** y `isGuardian` decide «quién es un guardián» **por su `kind`**, no por su clase. |
| **El mundo viaja en dos piezas** | `content/core.ts` (las cuatro primeras salas, tres patios de pruebas, el Ink Slime, el Custodio, `START`, `WORLD` —la lista de las 64 salas— e `inCore`) y **`content/beyond.ts`** (las otras 60 salas, las 13 criaturas, los 6 jefes y —por efecto lateral— los cerebros y el motor). `ROOMS`, `ENEMIES` y `BOSSES` son **los mismos objetos para todos**: `beyond.ts` los completa al cargarse, y `content/index.ts` y `content/enemies.ts` lo importan, así que **quien importe el contenido en una prueba o una herramienta tiene el mundo entero**. En el navegador, `app/beyond.ts` (`loadBeyond()`, importación dinámica) lo pide en cuanto el primer fotograma está en pantalla (después de `performance.mark('troid:cosmetics')`) o **antes de construir la sesión** si `?room=`, la partida guardada o su punto de control están en una sala de `beyond`; `GameSession.rearmExit` vuelve a armar una salida tocada antes de que la sala exista y la página reintenta la carga (8 × 2 s). `tests/unit/app/coldStart.test.ts` fija la estructura: **el cierre de importaciones estáticas desde `main.ts` no llega a ninguna sala, criatura, cerebro ni motor del mundo nuevo**. |
| **El mapa sigue el camino** | `world/worldMap.ts` → `buildMapLayout` coloca las salas **a lo largo de `analyzeProgression().via`** (`grow(true)`), luego por cualquier puerta (`grow(false)`); un atajo de palanca es **una línea entre dos salas que ya están donde el camino las puso** (antes arrastraba a una sala hasta ocho salas de distancia). El resto del mapa es el del Prompt 19, sin cambios. |
| **El sonido y el arte, sala por sala, con lo que existe** | `audio/zoneAudio.ts` arma una zona sonora por sala (`ZONES`: lecho de ambiente, suelo y cadencia de los sonidos dispersos por zona; `BOSS_MUSIC`: los siete jefes con una pieza). `tools/art/scenes/world.ts` **compone** la escena de cada sala con los paquetes pintados de siempre (`ruins-ground/back/light` para las 64; `ruins-roots`, `ruins-seal`, `ruins-sanctum` solo donde los datos de la sala piden esa pieza), con una mano distinta por zona y sembrada por el id de la sala; `art:build -- --only none` reescribe solo manifiestos, escenas e índice: **ningún PNG cambia**. `content/atmosphere.ts` da a cada sala su tono. |

**Reglas que se mantienen** (y que las pruebas fijan): ninguna sala, enemigo o jefe está duplicado y cada sala tiene un dibujo y una combinación de contenido propios (`adventure.test.ts`); el contenido no lo importa la simulación (la prueba de capas); ningún `await` de nivel superior; el primer fotograma no importa nada de `beyond` y el arranque en frío cabe en 204 800 B gz (`npm run bench:bundle`: **203 236 B** al cerrar el Prompt 21; **204 640 B** al cerrar el 22: quedan 160 B); y **cada puerta de habilidad se cruza con la habilidad y no sin ella**.

Pruebas de esta parte: `tests/unit/content/adventure.test.ts`, `rooms.test.ts`, `world.test.ts`, `tests/unit/world/roomMap.test.ts`, `worldMap.test.ts`, `tests/unit/enemies/brains.test.ts`, `tests/unit/app/coldStart.test.ts`, `tests/integration/world/{ruins,roots,mire,mines,spire,foundry,heart}.test.ts`, `transitions.test.ts`, `creatures.test.ts`, `bosses.test.ts`, `movementAbilities.test.ts`, `upgrades.test.ts`, `breakables.test.ts`; E2E `rooms` (las 64 salas en una página, vestidas con el arte), `world`, `finale`, `ending`, `boss`, `camera`.

## 18. La partida completa y el determinismo entre motores (Prompt 22)

> **Implementado en el Prompt 22** ([PROMPT22-LOG §3 a §13](PROMPT22-LOG.md)). Lo que cambia en la estructura para que una **partida entera** —de la partida nueva a la salida del mundo, con un héroe que puede morir— se pueda jugar sola, medir y repetir en otro motor, sin tocar las reglas de la sección 4:

| Qué | Cómo está hecho |
|---|---|
| **El mismo juego en cualquier motor** | `core/dmath.ts`: `dsin`, `dcos`, `datan2` y `dhypot`, hechas solo de suma, resta, producto, cociente y raíz cuadrada (las operaciones cuyo resultado fija el lenguaje), con los núcleos de fdlibm; precisas a ~1e-16 y **iguales en todos los motores**. La simulación las usa en lugar de `Math.sin/cos/atan2/hypot` (vuelo del murciélago, deriva de las linternas, proyectiles de los jefes, distancias de la IA y de la interacción). La regla de `tests/unit/architecture.test.ts` (§2.1) impide volver atrás. **Por qué:** `Math.sin` de Node y de Chromium difieren en el último bit en 1 de cada 30 entradas, y un bit de diferencia en un rumbo hizo que la CI, que repite en su Chromium una partida grabada en Node, divergiera en el tick 14 400 ([PROMPT22-LOG §5.1](PROMPT22-LOG.md)). |
| **Un jugador de guion con las entradas de una persona** (código de pruebas, no se envía) | `tests/helpers/pilot.ts` (camina, salta según el solucionador leyendo el cuerpo real, se agacha y repta, cruza salidas) sobre `ScriptRunner` (`reach.ts`: las entradas por tick de un guion); `brawler.ts`, `tactics.ts` y `bossFight.ts` (**una táctica por criatura y un luchador por guardián**, que leen el estado que la criatura dibuja como aviso); `runner.ts` (`Runner`: los 56 salones del camino, las palancas, los sellos, los santuarios con el mismo registrador que usa la página, `attachProgressRecorder` + `ProgressStore` + `PlayStats`). Todo pasa por un `InputFrame`: ningún atajo de la simulación. |
| **Esa partida, repetida en el navegador** | `tools/e2e/replay.ts` (`digestOf`: un resumen de toda la simulación) y `tools/e2e/scenarios/fullrun.ts`: la partida grabada en Node se repite en Chromium por `__troid.script` (`app/testHooks.ts`, **una fuente más del `InputManager`**, con el stick tal como se grabó) y los 2 038 resúmenes tienen que ser iguales; al final la página está en la pantalla de cierre con la partida guardada como completada. |
| **El tiempo jugado, por zona** | `gameplay/PlayStats.ts` cuenta, de los eventos que la simulación ya emite, los *ticks* vividos en cada zona, las derrotas en cada zona y el tiempo en que cayó cada guardián; son campos **opcionales** del progreso v2 (una partida de antes se lee igual; archivo dorado `progress.v2.zones.json`). El Perfil los enseña y `npm run session:report -- <partida exportada…>` los resume (con varias partidas, el más corto, la mediana y el más largo). **Ninguna regla los lee.** |
| **Saber una habilidad nueva** | `ui/overlays/AbilityNotice.ts` + `abilityNoticeModel.ts` (en el *chunk* de las capas): al ganar una habilidad, el nombre y **una línea de cómo se hace con el dispositivo en uso**, construida con los atajos vigentes. Las filas de Controles (salto doble, salto de pared, esquiva aérea, golpe al suelo, y sus líneas táctiles) salen del mismo catálogo. |
| **El arte de criaturas y guardianes** | `render/BossView.dress` ya no es una función vacía: los seis guardianes del motor toman las seis partes de una criatura (`enemy:<look>`), igual que las criaturas, y sin arte siguen con sus formas. `tools/assets/missing.ts` lee de los datos del juego las 22 apariencias (tamaño, colocaciones, salas) y dice cuáles tienen arte; `npm run assets:missing` lo imprime y `--strict` falla mientras falte algo. `presentation/roomPlan.ts` (`planSeals`) ya no cuelga el sigilo de un sello de la piedra partida. |
| **El audio del mundo, probado entero** | `tests/helpers/audioGame.ts` + `tests/unit/audio/worldAudio.test.ts`: las 64 salas, los 7 combates y los movimientos del héroe **tal como los hace la simulación**, con el manifiesto, la tabla de lugares y el conductor reales sobre un Web Audio de mentira. `LIMITER` (`audio/engine.ts`) se exporta y su comentario dice lo que es: un compresor de razón 20, no un muro. |

**Reglas que se mantienen** (y que las pruebas fijan): la simulación no llama a funciones trascendentes de `Math` ni a `**`; un resumen de la simulación (`digestOf`) es igual en Node y en el Chromium de la CI para la partida completa; el tiempo se cuenta con eventos y no se lee; el arranque en frío cabe en 204 800 B gz (**204 640 B**: el margen es de 160 B, y lo siguiente que crezca en el código de la primera pantalla tiene que ir a un *chunk* diferido).

Pruebas de esta parte: `tests/unit/core/dmath.test.ts`, `tests/unit/architecture.test.ts`, `tests/integration/{engineIndependence,pilotRoad,encounters,fullRun,deadEnds,progressionOrder,abilityDevices,heroContinuity,resetMidDash}.test.ts`, `tests/unit/{gameplay/playStats,render/bossView,tools/missing,presentation/roomPlan,audio/worldAudio}.test.ts`; E2E `fullrun` (también en la CI), `room-art` (escena K: el arte de un guardián del motor), `world`, `audio`.

## 19. Las dos mitades: la estética nueva, la lava y la segunda mitad (Prompt 23)

> **Implementado en el Prompt 23** ([PROMPT23-LOG §5 a §8](PROMPT23-LOG.md)). Lo que cambia en la estructura para que el mundo tenga **dos estéticas** —la actual, consolidada, y una nueva sacada de una imagen de referencia— y **lava como peligro jugable**, sin tocar las reglas de la sección 4 y sin que el código de la segunda mitad entre en el primer fotograma:

| Qué | Cómo está hecho |
|---|---|
| **La estética es un dato de la sala** | `RoomDefinition.art.backdrop` elige el conjunto de fondo (tres tiras: lejos, medio, cerca) y `materials` (de `mapRoom`: 13 materiales de suelo en la primera mitad y 6 más en la segunda) dice de qué está hecho lo que se pisa; el motor no tiene un `if` por zona. El pintor (`tools/art/painter/`: `zones.ts`, `motifs.ts`, `zoneProps.ts` para la primera mitad; `ember.ts` y `orbs.ts` para la segunda; `themeKit.ts`, lo que comparten) escribe los paquetes en `art/zone-*/` y `npm run assets:pack` los copia a `public/art/`; `artFresh` fija que lo pintado es lo que el repositorio guarda. **Los PNG que ya existían no se tocaron**: los del propietario (la hoja del protagonista y el HUD) están fijados por hash en las pruebas, y los pintados por código de la primera mitad salieron idénticos al reconstruir (el control de versiones no muestra ningún PNG modificado; lo pintado es **nuevo**). |
| **La lava es un tipo de peligro, no un sistema nuevo** | `HazardKind = 'spikes' \| 'lava'` (`world/RoomDefinition.ts`) y `gameplay/HazardSystem.ts`: hiere **por el sistema de combate** —el golpe de cualquier peligro: un punto de vida, aturdimiento, parada de impacto, empuje, los *i-frames* de siempre y los mismos eventos— y **quema una vez y suelta**: pasados `LAVA_LET_GO = 9` ticks de la quemadura el héroe es devuelto al último suelo **sólido** seguro (`rescuePlayer`, la regla que ya rescata al que cae fuera del mundo); el que muere de la quemadura no es trasladado (es la derrota, `DeathFlow`) y el modo dios ni quema ni traslada. Coste en el arranque en frío: **54 B**. |
| **Las salas de lava se dibujan** | `RoomCanvas.pool(x0, x1, top)` (una poza de un metro en una cubeta), `.lava(x0, x1, y, depth)` (una columna que cae sobre una poza), `.islet(x0, x1, top)` (una piedra de paso) y `.rock`/`.plat` para lo demás; cada poza es **un** rectángulo de peligro, y una caída que no se apoya en nada sólido es un error que nombra la sala. **Un tablón de una sola dirección no es suelo al que volver**: las salas de lava se dibujan con piedras donde un fallo no debe costar el camino entero. |
| **La lava se ve y se oye** | Una tira periódica de 4 m (superficie, remolino y placas de corteza se encuentran consigo mismas en los extremos: una poza de cualquier ancho no tiene costura) más un brillo que pulsa y brasas que suben; la paleta `ember`, el disparador `lavaBurn` (dentro del contrato de efectos: techo de 40 partículas por disparo) y el sonido `hazard.lava`. |
| **La segunda mitad viaja aparte** | `content/beyond.ts` (las 41 salas de `rooms/{dusk,grove,crater,throne}.ts`, las diez criaturas de `creaturesEmber.ts`, los cuatro guardianes de `bossesEmber.ts` y las miradas de `proceduralEmber.ts`) e `i18n/beyondCatalogs.ts` (los nombres de las salas y de lo que vive en ellas) son el *chunk* que el juego pide cuando el primer fotograma está dibujado; `app/beyond.ts` guarda las palabras y `Game2D.speakBeyond` las añade al traductor al llegar y al arrancar una partida que ya empieza más allá del Santuario. **El primer fotograma no importa nada de la segunda mitad.** |
| **Criaturas y guardianes de brasa: datos, no cerebros** | Las diez criaturas son los **mismos arquetipos** de la primera mitad con los números movidos (más alcance, menos preparación, algo más de vida: lo aprendido sigue siendo cierto); el pistón gana un parámetro opcional, `leash` (hasta dónde de su puesto sigue al héroe), que el Pistón de magma fija en 13 m. Los cuatro guardianes usan el motor de jefes de siempre (`exposes`, `when: ['exposed']`, fases con `summon`) con **una condición de herida distinta cada uno**. |
| **El jugador de guion sabe de lava** | `tests/helpers/`: `Brawler.lavaAhead` (no sigue a una criatura al fondo de una poza ni se despeña de un tablón), `RoomPhysics.pastTheEnd` (un despegue no es «estable» si el cuerpo pasa del extremo de la superficie), `Runner` (`KIN`: la táctica del arquetipo para cada criatura de brasa; los santuarios se cuentan por evento), `bossArena.ts` (la arena de laboratorio de un guardián, compartida) y `bossFight.ts` (cebo contra el muro solo cuando el combate se estanca). Es código de pruebas: no se envía. |
| **El final se muda** | `ih_end` ya no termina la aventura: su puerta este (que exige `defeated:ih_boss`) lleva a `dv_gate`, y la única salida del mundo (`end`, que exige `defeated:ct_boss`) está en la pared este de `ct_end`. `worldEnds(WORLD, ROOMS)` la encuentra; el cierre y los créditos no cambian. |

**Reglas que se mantienen** (y que las pruebas fijan): **ningún PNG aprobado cambia**; el arranque en frío cabe en 204 800 B gz (`npm run bench:bundle`: **204 723 B** al cerrar el Prompt 23, **quedan 77 B**: lo siguiente que crezca en el código de la primera pantalla tiene que ir a un *chunk* diferido); una sala de lava guarda **un solo golpe por contacto** (`tests/integration/lava.test.ts`); cada sala nueva pasa la misma auditoría que las 67 primeras (alcanzable con lo que declara y con nada más, ninguna entrada a la vista de una criatura, sin lugares de los que no se salga); y **la partida completa de guion** —de la partida nueva a `ct_end`, con un héroe mortal— se juega en las pruebas y se repite bit a bit en el navegador (`fullrun`).

Pruebas de esta parte: `tests/integration/{lava,fullRun,encountersEmber,bossesEmber,brawlerLava,pilotRoad,creatures}.test.ts` y `tests/integration/world/{dusk,grove,crater,throne}.test.ts`; unitarias de `roomMap`, `adventure`, `rooms`, `world`, `zoneMemory`, `artRepo`, `coldStart`, `worldAudio`; E2E `lava`, `rooms` (las 108 salas en una página), `ending` (la salida en `ct_end`), `fullrun`, `world`, `pauseMap`.


## 20. Criaturas con anatomía propia: los rigs (Prompt 24)

> **Implementado en el Prompt 24** ([PROMPT24-LOG](PROMPT24-LOG.md)). Lo que cambia para que cada criatura y cada guardián tenga **su propio cuerpo** —no una cúpula con otro color— sin tocar la simulación (IA, ataques, combate y colisiones son los de siempre) y sin que nada de ello entre en el primer fotograma:

| Qué | Cómo está hecho |
|---|---|
| **Un rig es una criatura dibujada como partes articuladas** | `src/rigs/`: el *kit* (`kit/geometry.ts` contornos suaves y luz de borde calculada del contorno; `kit/paint.ts` el pincel; `kit/materials.ts` de qué está hecho cada cuerpo; `kit/kit.ts` `Part`, `Ribbon` (tira sobre una espina), `Patch` (membrana) y `Cloth` (velo); `kit/motion.ts` muelles, IK de dos huesos, ciclos de paso, cadenas y tentáculos; `kit/features.ts` `Leg`, `Motes`; `kit/boss.ts` `Opening`, `Waking`, `surge` y `Beacon`) y **un archivo por especie** (`species/*.ts`: 24 criaturas y 10 guardianes, la tabla `RIGS`). Ninguna especie está obligada a compartir partes con otra. |
| **La vista lee, nunca decide** | `RigActor` es una `EntityView`: convierte el `ActorViewState` (`anim`, `phase`, `phaseT`, velocidad) en un `RigFrame` (`heat`, `strike`, `hurt`, `dying`, `open` y, para un jefe, `exposed`, `attackKey`, `hpFrac`, `enraged`) y cada especie anima sus partes desde él. `Boss.publish()` / `Guardian` ponen en la vista, **solo para pintar**, `exposed` (el punto débil está abierto *de verdad*), `attackId`, `hpFrac` y `phaseNo`; los resúmenes de determinismo de `fullrun` comparan el estado de la simulación y siguen siendo iguales. |
| **Viaja en un *chunk* propio** | `app/rigs.ts` es un trozo diferido que `Game2D.requestRigViews` pide con los efectos; la llegada a una sala posterior a las cuatro primeras lo espera junto con el arte de su zona. Hasta que llega (o si no llega), una criatura se dibuja con sus formas procedurales, como antes: la tabla `RIGS` crece de a una especie y el juego nunca tiene un hueco. |
| **Un *build* de producción no tiene tubería para una malla** | El renderizador se crea con `skipExtensionImports` y el arranque en frío no lleva lo que el primer fotograma no dibuja, así que `MeshPipe` no existe hasta que alguien la pone; un servidor de desarrollo carga todas las extensiones de Pixi y por eso el laboratorio no lo vio. `ensureMeshPipe` (`rigs/kit/assets.ts`) la añade a mano cuando llega el *chunk* y **dice si el renderizador puede dibujar mallas**; si no (el respaldo de canvas, que es lo que usa Firefox sin WebGL), el módulo llega **sin rigs** (`RIGS: {}`) y toda criatura conserva sus formas. |
| **Presupuesto de dibujo: 60 llamadas por fotograma** | La geometría de cada forma se construye **una vez por partida** y la comparten las criaturas de la especie (`RigAssets.shape`, `GraphicsContext` compartido); todas las superficies sombreadas usan **cinco rampas grises de 64×64 compartidas** (`sphere`, `vert`, `tube`, `cap`, `fade`) teñidas por forma, así que cualquier número de criaturas de cualquier color cae en las mismas tandas; **las mallas son todas `batchMode: 'batch'`** (Pixi agrupa una malla solo si tiene 100 vértices o menos, y una cinta, una membrana o un velo tienen más); y **lo que está fuera de la cámara ni se dibuja ni se anima** (`RigAssets.onScreen`, que pone `Game2D` desde la cámara del último fotograma; el laboratorio lo deja en `null` y todo se ve). |
| **El héroe: seis estados derivados de los dibujos de la dueña** | `tools/assets/heroDerive.ts` (deformación de títere rígida de `warp.ts` más movimientos rígidos de la figura entera), `heroDerivedClips.ts` (las recetas) y `npm run assets:derive` producen 26 fotogramas (`attack2`, `crouch`, `crouchWalk`, `aerialAttack`, `crouchAttack`, `drink`) con la etiqueta `derived` en el manifiesto; las anclas de la espada viajan con los píxeles; un dibujo que la dueña entregue con `assets:intake` sustituye al derivado. Los doce clips de la dueña no cambian. |
| **Las arenas** | `RoomCanvas.plat` a 3 m en cinco arenas (Corral del Pastor, Jardín de Esferas, Horno del Behemot, Trono de Ceniza, Cámara del Coloso), pensadas contra los números de cada guardián; la lava no está en el suelo de las peleas (decisión razonada en [PROMPT24-LOG §7](PROMPT24-LOG.md)). |

**Reglas que se mantienen** (y que las pruebas fijan): el arranque en frío cabe en 204 800 B gz (`npm run bench:bundle`: **203 993 B** al cerrar el Prompt 24, **quedan 807 B**; todo el código de los rigs está en el *chunk* diferido); **ningún rig asigna objetos por fotograma** y cada uno respeta su presupuesto de objetos y de mallas; **ningún número de un rig es inválido en ningún estado** (`tests/unit/rigs/rigActor.test.ts` recorre todos los rigs en todos los estados del vocabulario, con la fase al principio, en medio y al final); el punto débil que se muestra es el que dice la simulación (`exposed`) y no lo que la animación parece; ningún dibujo de la dueña ni PNG aprobado cambia (en `art/` solo se **añaden** los 26 fotogramas derivados; el atlas empaquetado del héroe se regenera con ellos, de 837 KB a 1 294 KB).

Pruebas de esta parte: unitarias `tests/unit/rigs/{geometry,motion,meshPipe,rigActor}.test.ts` (las 24 criaturas y los 10 guardianes en todos los estados, el *culling* fuera de cámara, las mallas agrupadas, los tres casos de `ensureMeshPipe`), `tests/unit/tools/{characterArt,artRepo,intake}.test.ts`, `tests/unit/presentation/heroPlayback.test.ts` y `tests/integration/heroContinuity.test.ts` (los seis clips derivados: receta, cabeza, suelo, margen, anclas y duración contra la simulación) e integración `bossesEmber`; E2E contra producción: `room-art` (un guardián del motor se dibuja con su rig), `lava`, `rooms` (las 108 salas, peor caso 24 llamadas de dibujo), `resilience` (una página sin WebGL arranca y juega con las formas de siempre), `player-art`, `player-anim` y `fullrun`.

## 21. Auditoría y camino a producción (Prompt 25)

> **Implementado en el Prompt 25** ([PROMPT25-LOG](PROMPT25-LOG.md): el diagnóstico con su evidencia, el plan P0–P3 y lo que se hizo). Lo que cambia en la estructura y en el proceso, no en las reglas del juego (la simulación, la IA y el combate son los de siempre y `fullrun` se sigue repitiendo bit a bit):

| Qué | Cómo está hecho |
|---|---|
| **El arranque en frío se recorta en la compilación, no en el código del juego** | `tools/build/pixiDiet.ts`: un *plugin* de Vite (`apply: 'build'`, `enforce: 'pre'`) que responde exactamente dos importaciones de efecto lateral de la entrada de Pixi —`./spritesheet/init.mjs` y `./rendering/init.mjs`, desde esa entrada y no desde otra— con módulos más pequeños: sin el cargador de *spritesheets* (que arrastra `Assets`, el resolvedor, la caché y las rutas) y sin `VideoSource`. El juego no usa ni `Assets`, ni `Spritesheet`, ni vídeo. `tests/unit/app/pixiDiet.test.ts` falla si una versión de Pixi cambia lo que registran esos dos módulos. **−7 035 B gz.** |
| **El presupuesto tiene una reserva** | `tools/bench/bundle.ts`: techo de 204 800 B (`docs/MIGRATION-2D.md` §9) y una **reserva de 4 KiB** por debajo de él: el banco falla si el arranque entra en la reserva, no solo si pasa del techo, y dice cuánto queda antes de ella. El techo no se sube. La CI lo corre en un trabajo propio (`budget`): un presupuesto gastado falla **un** trabajo que lo dice, en lugar de detener antes de sus escenas a los ocho de E2E. |
| **La CI corre las 69 escenas** | `tools/e2e/registry.ts` (la lista única), `tools/e2e/groups.ts` (ocho grupos en paralelo, repartidos por el tiempo que cada escena tardó en el corredor: `play`, `pause`, `stability`, `journey`, `controls`, `saves`, `art`, `fights`), `run.ts --group=<nombre>` y el *workflow*, que pide cada grupo por su nombre y no guarda una lista propia. `tests/unit/tools/e2eGroups.test.ts` falla si una escena no pertenece a exactamente un grupo o si el *workflow* no corre un grupo. |
| **Cada trabajo está acotado y deja evidencia** | `.github/workflows/ci.yml`: `timeout-minutes` en todos los trabajos, `permissions: contents: read`, los artefactos de captura al fallar un grupo E2E. `tools/e2e/run.ts`: plazo por escena (`tools/e2e/deadline.ts`, 1 500 s por defecto: una escena colgada **falla con su nombre** y las demás siguen), y, al fallar, la pila, los errores de consola y `.shots/e2e/<escena>-FAILED.png`. `tests/unit/tools/{ciWorkflow,deadline}.test.ts` lo fijan. |
| **Las pruebas no dependen de que la máquina esté libre** | `vitest.config.ts`: `testTimeout` de 15 s (era 5 s: tres pruebas gastaban más de la mitad con la máquina libre, y `worldAudio` falló en 3 de las 7 CI rojas); las lentas llevan su límite explícito y dimensionado. |
| **Los textos caben** | `tools/e2e/fit.ts` (`fitAudit`: desbordes ocultos y texto fuera de su contenedor o de la ventana, DOM real) y la escena `textFit` (HUD, once barras de guardián y once avisos de habilidad, es/en × tres ventanas), además de `readable`. |
| **El segundo golpe tiene su cuerpo** | `presentation/swingAccent.ts` (pura: desplazamiento, inclinación y estiramiento del cuadro según `anim`/`phase`/`phaseT`; identidad exacta fuera de `attack2`; topes bajo prueba) y la opción `accent` de `render/ActorSprite.ts`, solo para el héroe. Presentación, no simulación: las cajas, las anclas y `bounds()` no se mueven. |

Pruebas de esta parte: `tests/unit/app/pixiDiet.test.ts`, `tests/unit/tools/{e2eGroups,ciWorkflow,deadline}.test.ts`, `tests/unit/sprites/swingAccent.test.ts`; E2E: `textFit`, `readable`, y las del héroe contra el *build* con la variación (`combat`, `crouch`, `death`, `player-art`, `player-anim`, `player-r1`, `player-lab`, `sprites`, `render`, `world-art`, `r1`).

## 22. Cierre de pendientes, calidad de juego y preparación comercial (Prompt 26)

> **Implementado en el Prompt 26** ([PROMPT26-LOG](PROMPT26-LOG.md): cada tarea con su medición y lo que no se pudo comprobar; [PRODUCTION-PLAN](PRODUCTION-PLAN.md): lo que falta, clasificado; [MOBILE-READINESS](MOBILE-READINESS.md): iOS y Android). La simulación sigue siendo determinista a 60 Hz y `fullrun` se repite bit a bit; lo que cambia en la estructura:

| Qué | Cómo está hecho |
|---|---|
| **Las criaturas no se tiran solas al vacío** | `enemies/senses.ts` (`groundAt`, `floorAhead`) y las IA del sapo y del fragmento preguntan por el suelo antes de saltar o rodar; `GameSession.rescueFallenGuardians` se queda como red de seguridad y ahora distingue un empujón (depuración) de una caída sola (`warn`). Barrido de las 108 salas: 3 pares criatura–sala antes, 0 después (`tests/integration/enemyLedges.test.ts`). |
| **El guardado conserva tres copias dañadas** | `save/SafeStore.ts`: `.corrupt`, `.corrupt.1`, `.corrupt.2` (`CORRUPT_COPIES`) con un presupuesto de 256 KiB (`CORRUPT_BUDGET`) que no puede llenar el almacenamiento; la más reciente se conserva sea cual sea su tamaño. |
| **El mordisco de la sanguijuela se puede responder** | `LEECH_BITE.startup` 12 → 18 ticks y una señal de aproximación en tres tramos (`enemies/archetypes/leech.ts`, `rigs/species/floorLeech.ts`); solo datos y presentación. |
| **Modo de 30 fotogramas: dibujar no es simular** | `app/frameCap.ts` (pura: lleva un calendario, no «la hora del último fotograma», y no se deriva en pantallas de 120/144 Hz), `Game2D.shouldDraw`: el tope salta solo `renderer.render()`; la simulación, las vistas, la cámara, los efectos y el sonido corren con cada fotograma de la página. Ajustes v6 (`frameRate`). |
| **El sonido y el mando** | `presentation/soundHint.ts` (pura) y `ui/overlays/SoundNotice.ts`: mientras el motor de audio no pueda despertar por sí solo (un botón del mando no es un gesto de activación) un aviso dice por qué y qué pulsar, en los dos idiomas. |
| **Accesibilidad** | `ui/typeScale.ts` (una variable, `--tz`, escala todo el texto de la interfaz), `InputManager.setToggleCrouch` (en la capa de entradas: la simulación recibe el mismo `move.y` de siempre), `AudioEngine.setMono`. Ajustes v7. |
| **Piezas de arena que el jefe desgasta** | `world/RoomDefinition.pieces` (datos) y `gameplay/ArenaPieces.ts` (`ArenaPiece` es una **entidad** de tipo `piece`; `shelter` parte una columna que cae en lo que sigue siendo peligroso; `crush` cuenta la roca); el motor de jefes gana dos ganchos (`BossCtx.submitFalling`, `crush`) y un parámetro (`falls`) que cada ataque se apunta o no; `render/PieceView.ts` va en el *chunk* diferido de los jefes. Primera arena: los toldos de cristal del Coloso (`content/rooms/mines.ts`). |
| **Dos modos de compilación** | `vite.config.ts`: `store` (`npm run build:store` → `dist-store/`): sin mapas y con **`__TROID_DEV_TOOLS__` falsa**, constante que cuelga los laboratorios (`app/main.ts: startLab`), el panel y los ganchos de prueba (`Game2D`) y las direcciones de desarrollo (`app/options.ts: storeOptions`) detrás de un bloque que el empaquetador elimina, con los *chunks* que solo ellos alcanzaban. El resto de compilaciones deja los mapas sin enlazar (`hidden`). |
| **El paquete de tienda se comprueba** | `tools/build/checkPackage.ts` (archivo a archivo), `storeSmoke.ts` (arrancado con una dirección hecha de todas las herramientas), `storePackage.ts` (lo que `public/` lleva y una tienda no), `icons.ts` (los PNG de instalación, hechos de `public/icon.svg`); trabajo `package` de la CI. |
| **Contratos de plataforma** | `src/platform/` (módulo **puro**: solo importa `save/`, y nada del juego lo importa todavía): `ports.ts` (compras, anuncios recompensados, consentimiento, guardado en la nube, háptica), `unavailable.ts` (los adaptadores nulos que enlaza la web), `entitlements.ts` (la caché de lo que se posee: la tienda es la verdad, la caché nunca concede por esperanza ni quita sin respuesta completa), `syncVerdict.ts` (dos copias de una partida: `same`, `local-newer`, `remote-newer` o `diverged`). Ningún SDK, ninguna cuenta, ninguna simulación. |
| **Qué recorren las escenas** | `TROID_COVERAGE=<dir> npm run test:e2e …` y `npm run coverage:e2e -- <dir>` (`tools/e2e/coverage.ts`, `tools/e2e/coverageReport.ts`): cobertura V8 de cada página de cada escena, llevada a las líneas de los archivos originales por el mapa en línea de cada módulo del servidor de desarrollo (`ast-v8-to-istanbul`). `npm run coverage` mide las pruebas unitarias. Ninguna de las dos es un umbral. |

Pruebas de esta parte: `enemyLedges`, `enemyFall`, `leechFairness`, `frameCap`, `gameLoop`, `soundHint`, `soundNotice`, `typeScale`, `arenaPieces` (unidad, vista e integración con el Coloso), `renderer2D`, `pieceView`, `checkPackage`, `platform/*`, `options`, `webMetadata`; E2E: `frameRate`, `accessibility`, `canopy`, `rig-lab`, `audio` (con un medidor de pico muestra a muestra), `readable` al 150 %.


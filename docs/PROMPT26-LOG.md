# Prompt 26 — Cierre de pendientes, calidad de juego y preparación comercial

> Registro de trabajo, en el orden en que ocurrió. Parte de lo que dejó el [Prompt 25](PROMPT25-LOG.md) —su §5 (plan P0–P3) y su §8 (pendientes y riesgos) son la fuente de verdad— y **no repite la auditoría ni rehace lo que funciona**: cada tarea de aquí está en aquel plan, y antes de tocarla se comprobó que seguía pendiente.
> Leyenda de la evidencia, la misma: ✅ comprobado ejecutándolo en esta sesión · 🔎 medido (Chromium con GL por *software*, sin hardware físico) · 📖 leído en el código, sin ejecutar · ⛔ lo que no se pudo ver.
> Cada fase termina con la suite completa, la CI y el presupuesto de arranque; **nada se desactivó ni se subió un límite para que algo pasara** (lo que sí cambió en las pruebas se dice, con su razón).

## 1. El mandato

Seguir desde el último commit informado del Prompt 25 (`2733bb9`, rama `claude/troid-vertical-slice`) con los pendientes reales: **F1** riesgos de jugabilidad (criaturas fuera del mundo, copias corruptas del guardado, `leech_bite`), **F2** experiencia (modo de 30 FPS, sonido con mando, accesibilidad), **F3** una arena piloto, **F4** cobertura / dependencias / paquete de producción, **F5** preparación para iOS y Android sin simular nada que no exista, **F6** la verificación tras cada fase y **F7** el nuevo plan de producción. Sin añadir contenido por añadir, sin rediseñar criaturas, guardianes ni protagonista, sin pedir otra vez hojas de dibujos.

Dos precisiones que el encargo no hacía, y que se dicen aquí para no arrastrarlas:

- **Este juego no tiene parada (*parry*).** Donde el encargo pide no alterar «las ventanas de parada», lo que se conserva son las ventanas equivalentes que sí existen: el aviso de cada ataque enemigo (`startup`), la ventana de golpe del héroe, la invulnerabilidad tras un golpe y la del *dash*. El modo de 30 FPS (F2.4) no toca ninguna.
- **Los «ocho avisos» de `fullrun` salieron de `fullrun`, no del *soak*.** El *soak* de la auditoría encontró otra cosa (dos huecos del oráculo de la prueba, no del juego); los ocho avisos eran de las criaturas que se caían, y de eso trata F1.1.

## 2. Estado de las tareas

| Tarea | Origen | Estado |
|---|---|---|
| F1.1 Criaturas que se salen del mundo | P2-2 | ✅ §3 |
| F1.2 Copias `.corrupt` | P2-3 | ✅ §4 |
| F1.3 `leech_bite` | P2-4 | 🛠 §5 (medido; cambio en curso) |
| F2.4 Modo de 30 FPS | P2-7 | ◻ |
| F2.5 Sonido con mando | P2-8 | ◻ |
| F2.6 Accesibilidad | P2-9 | ◻ |
| F3.7 Arena piloto | P2-5 | ◻ |
| F4.8 Cobertura de `Game2D`, `Renderer2D` y laboratorios | P2-11 | ◻ |
| F4.9 `vite` y `happy-dom` | P2-14 | ◻ |
| F4.10 Paquete de producción | P2-12, P2-13 | ◻ |
| F5 iOS / Android | P0-1, P3-5, P3-8, P3-10 | ◻ |
| F7 Nuevo plan de producción | — | ◻ |

## 3. F1.1 · Criaturas que se salen del mundo (P2-2) — ✅

### 3.1 Dónde empieza: lo que pasaba, tick a tick

`GameSession.rescueFallenGuardians` devuelve a su sitio, con su vida, a toda criatura o guardián que baja de `killY` (lo que una criatura guarda no debe perderse). La auditoría contó **ocho avisos distintos** en `fullrun`. Se volvió a pasar la partida de guion (semilla 1) con un guion que registra, tick a tick, el cuerpo de cada criatura hasta el momento de la caída (`scratchpad/aud/fallen.mts`: posición, velocidad, estado y animación de los doce últimos ticks): **31 caídas de ocho criaturas** (el aviso solo sale la primera vez de cada una).

Clasificación, una por una:

| Criatura (sala) | Qué hacía en el tick anterior a caer | Clase |
|---|---|---|
| cuatro sapos: `mire_toad41`, `70` y `71` (`mr_edge`) y `mire_toad60` (`mr_mangrove`) — 22 de las 31 (el 70 solo, 13 veces) | estado `attack`/`leap` con `vx` 8–14 m/s hacia un héroe al otro lado de un foso, o `hop` hacia el borde; cae y vuelve a casa; **el mismo sapo cada dos segundos mientras el héroe siga ahí** | **error real de la IA**: el salto y el saltito se deciden sin preguntar si hay suelo donde acaban |
| tres fragmentos: `shardling149`, `150` y `152` (`mn_rails`) — 8 de las 31 | estado `roll` a 8,5 m/s hacia el extremo de su plataforma, `idle` en el aire con `vy −26`; cae y vuelve | **error real de la IA**: la bola solo rebotaba contra paredes, y el final del suelo no es una pared |
| `ink_spitter25` (`rt_bridge`) — 1 | `idle` con `vy −26` y un golpe del héroe 20 ticks antes (empujada por la sacudida de un golpe, la caída es de un salto de 2 m a un foso) | **esperado**: la red de seguridad existe para esto (una criatura empujada sobre un borde) |
| falso positivo | — | ninguno |

### 3.2 Cuánto es: un barrido de todo el mundo

Para no creer que eran solo los tres sitios de la partida de guion, se recorrió **cada sala de las 108, cada criatura de ella, tres puntos del héroe sobre cada superficie, dos semillas y 500 ticks** (`scratchpad/aud/ledgescan.mts`: 5 700 casos) y se anotó toda criatura que bajaba de `killY` sin que el héroe la hubiera golpeado en los tres segundos anteriores. **Antes: 3 pares criatura–sala** (los tres de arriba: `mr_edge`, `mr_mangrove`, `mn_rails`). **Después: 0.** Se escribió con las posiciones exactas del héroe que el barrido halló, en `tests/integration/enemyLedges.test.ts`.

### 3.3 Qué se cambió (y qué no)

- **Sapo (`toad.ts`).** Un salto se hace solo si **hay suelo donde acabaría**: se pregunta (`groundAt`, un sondeo nuevo en `senses.ts`) al pasar de `alert` a `crouch` y otra vez al terminar el agachado, que es cuando el salto fija su destino. Delante de un foso que no puede cruzar, el sapo **se queda vigilando en el borde** y salta cuando el héroe está donde puede alcanzarlo. El saltito de patrulla elige el otro lado si el suyo acaba en el vacío, y si ninguno tiene suelo no salta. En suelo ancho **hace exactamente lo de siempre** (no se tocó ninguna de sus cifras: la tirada al azar que decide el lado es la misma, y solo se pregunta después).
- **Fragmento (`roller.ts`).** Enrollado, **se detiene al borde de su suelo** (`floorAhead`) y se desenrolla ahí —queda a la vista de un golpe, igual que cuando se le acaba el tiempo—, y no empieza a rodar hacia un héroe al que no puede llegar. Una **pared** sigue haciéndolo rebotar dos veces, como siempre. (Una primera versión lo hacía rebotar también en los bordes; se descartó porque dos pasadas sobre una plataforma de seis metros endurecían la sala de las vías mucho más de lo que la IA original pedía: ver §3.5.)
- **La red de seguridad se queda** y ahora **distingue**: una criatura que **un golpe** sacó del suelo (3 s después de un golpe recibido: `Enemy.lastHitAt`) se devuelve con un aviso de depuración; la que **cayó sola** se devuelve con un `warn` que dice dónde estaba, en qué estado y a qué velocidad. Así un aviso nuevo es siempre un error nuevo, no el ruido de un empujón esperado.

### 3.4 Lo que se comprobó

- `tests/integration/enemyLedges.test.ts` (8 pruebas): sapo con foso de 7 m (no salta), de 4 m (cruza y sacude el suelo al otro lado), isla estrecha (seis mil ticks de saltitos sin caerse), fragmento con foso (rueda hasta el borde y no más), fragmento con suelo (rueda, rebota), y las tres salas reales. **Cinco de las ocho fallan con la IA anterior y las ocho pasan con la nueva** (se comprobó contra el código viejo).
- `tests/integration/enemyFall.test.ts`: una criatura empujada se devuelve en silencio (`debug`); una que cae sola avisa (`warn … by itself`).
- Las suites de criaturas, encuentros y *soak* de enemigos, en verde; y la partida completa (`fullrun`, tres semillas más la recarga en seis santuarios) vuelve a terminar —con lo que se explica en §3.5—.

### 3.5 Lo que costó, dicho sin adornos

Corregir la IA **cambió la dificultad de dos salas**, porque dos criaturas que **se quitaban de en medio solas** ahora hay que enfrentarlas: en `mr_mangrove` el sapo ya no salta al foso cuando el héroe pasa; en `mn_rails` los fragmentos ya no ruedan por el borde de su plataforma. La partida de guion (un bot que juega con la latencia de un teclado) lo notó:

- con la primera versión del fragmento (rebotando en los bordes) **no pasaba de `mn_rails`** (14 muertes en 114 000 ticks); con la que se queda («se detiene en el borde y se desenrolla») sí pasa;
- en la semilla 1 pasó de **2 a 7 muertes** y de 195 907 a 241 861 ticks (tres de las muertes nuevas en `mr_mangrove`, tres en `ec_river`: el bot llegaba allí con 2 de vida porque la línea de tiempo cambió; el rastreo está en `scratchpad/ecriver_trace.log`). **Una sola semilla no dice si una sala es más dura**: con otra línea de tiempo las muertes caen en otros sitios. Lo que la prueba comprueba —que **toda** la aventura se puede terminar con las entradas de un teclado— se sigue cumpliendo en las tres semillas.
- **Un hallazgo del bot, no del juego:** la nueva línea de tiempo hizo salir un fallo latente de `Pilot.recover` (soltar la tecla de salto y volverla a pulsar en el mismo tick: algo que un teclado no puede hacer, y que `sayableFrames` —la regla que obliga a que el navegador pueda repetir la partida— rechazó en las semillas 1 y 2). Se corrigió en el bot (un tick entre soltar y pulsar). No toca el juego.

Lo que **no** se puede afirmar desde aquí: que un jugador de carne y hueso encuentre estas dos salas más difíciles o más justas. Lo que sí se sabe es que **antes la criatura se quitaba sola y ahora hay que vencerla**, y que la sala del sapo tiene el borde estrecho donde el bot se cae (sin tocar al sapo) más que donde lo hiere. Está apuntado en el nuevo plan (§F7) como algo que mirar con una persona jugando.

## 4. F1.2 · Copias `.corrupt` (P2-3) — ✅

### 4.1 Antes

`SafeStore` guardaba un valor ilegible como `<clave>.corrupt`, pero **una segunda corrupción sobrescribía la primera**: en el caso extremo de dos seguidas, la primera copia —la que se habría podido rescatar a mano— se perdía. (La primera sigue siendo una copia de lo que el jugador tenía: nunca se borra un guardado, solo se aparta.)

### 4.2 Qué se cambió

`SafeStore.fileCorrupt(texto)` (`load()` y `restart()` lo llaman): conserva las **tres** últimas copias distintas (`<clave>.corrupt`, la más nueva, y `.corrupt.1` y `.corrupt.2`) **sin pasarse de 256 KiB entre las más viejas** (`CORRUPT_COPIES`, `CORRUPT_BUDGET`; la más nueva se guarda siempre, aunque sola ocupe más: puede ser lo único que queda de lo que el jugador tenía). Reglas:

- **el mismo daño dos veces no empuja a las anteriores** (si la copia más nueva ya es ese texto, no se hace nada);
- se escribe **de la más vieja a la más nueva, saltando lo que no cambia**: si el proceso muere a mitad de la rotación, queda una copia de más, nunca una de menos;
- las ranuras que sobran se borran, **`erase()` las borra todas** (borrar una partida borra también lo que quedó de ella) y `inspect()` sigue contando `.corrupt` como datos del jugador (un guardado dañado se enseña como dañado, no como vacío);
- **nunca lanza**: si el almacenamiento falla en medio, vuelve al comportamiento antiguo (sobrescribir la única) y lo dice en el registro.

### 4.3 Lo que se comprobó

- 13 pruebas nuevas en `tests/unit/save/safeStore.test.ts` (dos corrupciones seguidas conservan ambas; cuatro dejan tres; el mismo daño repetido no rota; el tope de 256 KiB; la más nueva siempre cabe; rotación con el almacenamiento que falla a mitad y con un proceso que muere a mitad; `erase`; `inspect`; las claves de las partidas guardadas).
- Los dos *soaks* de persistencia (`storageSoak`, `progressSoak`: ocho semillas por defecto y hasta 300 con `SOAK_SEEDS`) comprueban ahora, al final de cada historia, que el almacenamiento tiene **solo** el valor, su copia y como mucho tres copias dañadas dentro de su presupuesto (`vaultViolations`, en `tests/helpers/chaosStorage.ts`), y que **la bóveda se llenó de verdad** (todas las semillas llegan a las tres copias: un *soak* que nunca ve un archivo dañado no demuestra nada sobre lo que se hace con ellos). 🔎 Con 40 semillas × 2 000 operaciones: 0 violaciones.

## 5. F1.3 · `leech_bite` (P2-4) — medido primero

El plan decía **medir antes de tocar**: «cuántos mordiscos acierta un bot con 250 ms de reacción»; solo si acertaba de forma desproporcionada, alargar el aviso a 18 ticks o anunciarlo antes desde el *rig*. Se midió.

### 5.1 Qué se midió y cómo

Un héroe corre (o camina) hacia una sanguijuela dormida en suelo llano; cuando empieza la subida —lo primero que hay que ver—, un «jugador» con una latencia de reacción de `rt` ticks (1 tick = 16,7 ms: 150 ms = 9, 250 ms = 15, 400 ms = 24) responde con una de cinco cosas (parar, retroceder, saltar en el sitio, **saltar hacia delante**, *dash* hacia atrás), y se cuenta si el mordisco acierta (`scratchpad/aud/leechmeasure*.mts`; las tablas se repiten con `tests/integration/leechFairness.test.ts`).

### 5.2 Lo que dicen los números (aviso de 12 ticks, el de antes)

- La subida empieza con el héroe a **1,70 m** (`ambushRange`) y el mordisco acierta **11 ticks después**, con el héroe ya encima de ella: a la velocidad de carrera (8,4 m/s) son 1,5 m, y el mordisco alcanza 1,6 m (la caja de 1,1 m más 0,5 m de embestida). **Nadie que corra puede evitarlo respondiendo a la subida:** la mejor respuesta (saltar hacia delante, por encima) lo evita solo con una reacción de **150 ms o menos**; retroceder, solo con **menos de 50 ms**. Con 250 ms —un jugador atento en una pantalla— **no se evita con ninguna de las cinco respuestas**.
- Es decir: el primer mordisco no es un peligro que se pueda leer, es un **impuesto de 2 puntos** (un tercio de la vida) por pasar por donde hay una. Lo que sí es correcto: **después** del primer mordisco el encuentro está acotado: con cualquier reacción de hasta 500 ms, retroceder, hacer *dash* o golpearla deja el total en **un** mordisco (y a golpes muere: tiene 3 de vida); quedarse quieto son **tres** (5 puntos).
- Al que **sabe** que hay una y la ve dormida (el charco con el ondeo y los dos destellos ya se dibuja siempre), pasar por encima **sin tocarla** exige despegar entre **3,6 y 4,7 m antes** (una ventana de 1,1 m: unos 130 ms a la velocidad de carrera; antes aterriza encima de ella, después la despierta con los pies aún bajos), salvo que tenga el *dash* en el aire (de 3,6 m en adelante, sin tope).
- El aviso de 12 ticks, en suma: la mordida no se puede responder, y esquivarla sabiendo dónde está pide un salto de precisión.

### 5.3 Qué se decidió (y qué no)

El plan lo dice: alargar el aviso a 18 ticks, o hacer que el *rig* lo anuncie antes. Se hacen **las dos**, y **no se toca el daño** ni la caja del mordisco ni la recuperación (la identidad del emboscador es el daño y la sorpresa; lo que falta es que se pueda leer):

1. **Subida de 12 a 18 ticks (200 → 300 ms)** (`LEECH_BITE.startup`). Con 18: saltar hacia delante o hacer *dash* a los **250 ms** evita el mordisco (con 12 no); a los 300 ms ya no. **Un corredor que no responde sigue recibiéndolo** (el mordisco acierta cuando el héroe pasa por encima de ella): sigue siendo una emboscada. Se descartaron 20–24 ticks: **con 24 el corredor sale de la zona del mordisco antes de que llegue** y la sanguijuela deja de morder a quien corre, que es su razón de ser.
2. **Un aviso antes de saltar** (el *rig*, solo presentación): cuando el héroe entra en un radio de **6,5 m** (vertical ±2,7 m) la superficie del charco **se hincha, el ondeo se acelera, los destellos se encienden y el halo violeta sube** —cuanto más cerca, más—; es el estado de animación `alert` que ya existe en el vocabulario, y **ninguna regla del juego lo lee**. A velocidad de carrera da **más de 0,4 s** de aviso antes de que empiece la subida; y 6,5 m **no es un número redondo elegido a ojo**: con una reacción de 250 ms desde el primer signo (8,4 m/s × 0,25 s = 2,1 m), el jugador despega a unos 4,4 m, **justo dentro de la ventana de 3,6–4,7 m** de arriba.

(La detalla de lo hecho y de cómo se comprobó se completa en §5.4 al cerrar la tarea.)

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
| F1.3 `leech_bite` | P2-4 | ✅ §5 |
| F2.4 Modo de 30 FPS | P2-7 | ✅ §6 |
| F2.5 Sonido con mando | P2-8 | ✅ §7 |
| F2.6 Accesibilidad | P2-9 | ✅ §8 |
| F3.7 Arena piloto | P2-5 | ✅ §9 |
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

### 5.4 Cómo se comprobó

- `tests/integration/leechFairness.test.ts` (12 pruebas): el mordisco sigue siendo de 2; **un corredor que no responde sigue recibiéndolo** (a velocidad de carrera y de paso: es una emboscada); a los **250 ms (15 ticks)** un salto hacia delante o un *dash* lo evitan, y también a cualquier reacción más rápida; a los 400 ms ya no (es un peligro, no una cortesía); **con la subida de 12 ticks** una reacción de 150 ms lo evita y una de 250 ms no (la medida que justifica el cambio queda en la suite); **un héroe mordido paga un solo mordisco** —se aparte o se quede, con una reacción de hasta 500 ms— y **a golpes la mata** por el precio de ese mordisco; el aviso empieza a más de **0,4 s** de la subida a la velocidad de carrera, **no lo lee ninguna regla del juego** (la misma historia da el mismo mordisco en el mismo tick) y no sale para un héroe en otro suelo.
- La figura `docs/img/prompt26/leech_stir.jpg` (el *build* de producción, `ru_cistern`): lejos, 6,2 m, 4,5 m, 2,2 m, la subida y el mordisco. A 6,2 m el aviso apenas se nota —empieza ahí a hincharse—; a 4,5 m el charco se enciende y a 2,2 m el halo es claro.
- Las pruebas de criaturas, de encuentros (`encounters*`: la sanguijuela cuesta **0** de vida al jugador de pruebas con la subida de 12 y con la de 18) y los *soaks* de enemigos siguen en verde; el arranque en frío no se mueve (la sanguijuela viaja en el trozo diferido: 197 712 B).

### 5.5 Lo que pasó con el jugador de guion, y por qué no es lo que parece

Tras el cambio, la partida de guion de las semillas 1, 2 y 3 (las de `fullrun`) pasó de **3 · 3 · 3 muertes y 53–56 min** (Prompt 23) a **8 · 8 · 13 muertes y 63–72 min**. No se dejó pasar sin averiguar:

- **El daño de la sanguijuela al jugador de guion bajó**, como se quería: antes daba **8 puntos por partida** en las tres semillas y figuraba entre las doce fuentes de daño más altas; ahora ya no figura.
- Las muertes nuevas **están en `ec_river`** (2 · 6 · 9 en las tres semillas), `fd_catwalks` y `mr_mangrove`: salas **sin sanguijuelas** (o muy lejos de ellas). El jugador de guion llega a `ec_river` en las dos líneas de tiempo casi con lo mismo (6/8 de vida y 3 frascos contra 7/8 y 4); en una la cruza en 2 366 ticks y en la otra tarda 38 970 (10,8 min y seis muertes): **esa sala es caótica para ese jugador**, y cuál de las dos pasa depende de en qué tick llega (el estado del generador de números de la simulación al llegar).
- Se repitió la comparación **con nueve semillas** (del estado «solo F1.1» y del estado final, el mismo jugador): muertes **2,7 → 5,3 de media**, pero con **las semillas 4 a 9 idénticas** (3,3 → 3,2 muertes y 56,9 → 56,8 min); la diferencia viene de tres semillas que cayeron del mismo lado de `ec_river`. Con esa dispersión (0 a 13 muertes) **no se puede afirmar un efecto** de la sanguijuela en el resto del juego, ni descartarlo del todo: la prueba `fullrun` solo exige que se pueda terminar, y se termina en las tres semillas, en la recarga en seis santuarios y en las seis restantes.
- Queda anotado para el plan (§F7): **`ec_river` es la sala que más mata al jugador de guion** (muere allí en 6 de las 9 historias del estado final y en 3 de las 6 del anterior que se miraron —las semillas 4 a 9—; en la peor, nueve veces) y conviene verla con una persona jugando.

### 5.6 Lo que no se hizo, y por qué

- **No se bajó el daño** (2): el plan lo prohíbe sin evidencia y la medida no la pide (tras el primer mordisco el coste está acotado).
- **No se hizo visible el charco dormido de otra manera** (no se rediseñó la criatura): el aviso es una animación que ya existía en el vocabulario (`alert`) y que ningún otro estado de esta criatura usaba.
- **No se midió con personas**: la reacción de 250 ms es la de un jugador atento en una pantalla (el plan hablaba de «≈ 250 ms»); un teléfono con latencia de entrada la empeora, y eso solo lo dice un teléfono (§7.2 de PROMPT25).

## 6. F2.4 · Modo de 30 FPS (P2-7) — ✅

### 6.1 El diseño: dibujar no es simular

La simulación es un paso fijo de 60 Hz alimentado por el tiempo real de cada fotograma de animación (`GameLoop` + `FixedStepper`): cuántas imágenes se dibujan **no entra en ella**. Por eso el modo de 30 no necesita separar dos relojes —ya están separados—: solo deja de **entregar a la GPU** uno de cada dos fotogramas. Todo lo demás —los *ticks*, la interpolación, la cámara, las vistas, los efectos, las luces, el sonido, la lectura de las entradas— corre en cada fotograma de animación, como siempre, y la entrada se muestrea en cada *tick*, no en cada imagen. **Lo que no se toca:** el movimiento, la física, las animaciones (su tiempo es el real de cada fotograma), el combate, los avisos y duraciones de cada ataque (`startup`, `active`, `recovery`), la invulnerabilidad, los temporizadores, la cámara y las partículas.

- `src/app/frameCap.ts` (puro, 40 líneas): `admit(timestamp)` dice si se dibuja este fotograma. Lleva un **calendario** y no «el momento del último dibujado», para que el ritmo no se desvíe en una pantalla que no divide por treinta: en 60 Hz dibuja uno de cada dos, en 120 Hz uno de cada cuatro, en 144 Hz treinta por segundo de media; una pantalla (o un dispositivo en apuros) que ya va a 30 o menos se dibuja entera —**el tope nunca hace más lento a un juego lento**—; tras una pausa (una pestaña en segundo plano, un fotograma de un segundo) el siguiente se dibuja y el ritmo vuelve a empezar de él.
- `GameLoop` pasa el sello de tiempo del fotograma a quien lo dibuja (`frame(alpha, realDt, timeMs)`); `Game2D.render` consulta el tope y, cuando dice que no, **se salta solo `renderer.render()`** (y su contador): un mundo retenido (detrás de la cortina, en el negro de un cambio de zona) se dibuja siempre, porque lo que la GPU toma en el primer dibujo se toma antes de que alguien mire.
- El ajuste (`frameRate: 60 | 30`, por defecto 60) es la versión 6 del guardado de ajustes: migración 5 → 6 (llega en 60, lo que todo juego anterior dibujaba), reparación (cualquier cosa que no sea 30 es 60), un archivo de oro por versión (`settings.v6.json`) y su prueba. Se elige en **Ajustes → Fotogramas** (60 / 30 «ahorro de batería»), en español e inglés, con una nota que dice lo que es: *«solo cambia lo fluido que se ve»*.

### 6.2 Lo que se comprobó

- `tests/unit/app/frameCap.test.ts` (9): 60 dibuja todo en cualquier pantalla; 30 en 60 Hz alterna sin dos seguidos; 120, 144, 165 y 240 Hz dan **30 por segundo sin deriva** (ningún segundo dibuja menos de 29 ni más de 31); 30 Hz o menos se dibuja entero; con **±3 ms de ruido** en las marcas de tiempo sigue siendo 30 y nunca dos seguidos; el margen de 4 ms; la pausa; el cambio de ritmo.
- `tests/unit/gameLoop.test.ts` (3 nuevas): **el mismo número de *ticks* con el tope de 30 que con el de 60**, en 60, 120 y 144 Hz, y unos 600 *ticks* en diez segundos a cualquiera de los dos ritmos (el héroe corre igual de rápido, un golpe dura lo mismo): la propiedad que importa, comprobada con el bucle real.
- `tests/unit/save/settingsData.test.ts` (migración 5 → 6, valores raros, ida y vuelta) y `settingsMenu.test.ts` (la fila, los dos idiomas, el lugar en el menú).
- La escena E2E **`frameRate`** (en el grupo `play`; ya son **70** escenas), contra el *build* de producción: 60 no deja pasar ni un fotograma; elegir 30 **por el menú, como lo haría una persona**, dibuja la mitad (cuando la página tiene 50 fotogramas por segundo o más; en este entorno de dibujo por *software* la página solo llega a 11–14, y ahí el tope **no recorta**, que es lo correcto), la simulación sigue a los mismos *ticks* por segundo (≥ 80 % de los de 60), el ajuste **se guarda y vuelve tras recargar**, y 60 lo devuelve todo.

### 6.3 Lo que no se pudo medir

**Batería, temperatura y fotogramas por segundo en un teléfono real** (§7.2 de la bitácora del Prompt 25): este entorno dibuja por *software* a 11–14 fotogramas por segundo, de modo que **el beneficio del tope no se mide aquí** —solo que hace lo que dice—. La reducción esperada es la del trabajo de la GPU (la mitad de las entregas de imagen) y la del recorrido del grafo de escena de Pixi; el trabajo de JavaScript de las vistas, que corre en cada fotograma de animación, no baja. Coste del propio tope: una comparación y una suma por fotograma, **+504 B** en el arranque en frío (ajuste, migración, el tope y la vigilancia del sonido: 197 712 → 198 216 B de 204 800).

## 7. F2.5 · Sonido con mando (P2-8) — ✅

### 7.1 Qué pasaba, y qué es del navegador

Un navegador deja sonar a una página solo tras un **gesto de la persona** —una tecla, un clic, un toque— y **no cuenta un botón de mando como gesto** (lo dice `GESTURES` en `src/app/audio.ts`; **no se pudo comprobar con un mando físico** en ningún navegador: lo que cuenta como gesto varía con la versión y puede cambiar, §7.2 de PROMPT25). Quien juega solo con mando no oía nada y **el juego no lo decía**: parecía un juego sin sonido. Es una limitación de la plataforma; lo que sí es del juego es **no dejar el silencio sin explicar**.

### 7.2 Qué se hizo

- **Intentarlo:** mientras el mando es el dispositivo en uso y el sonido sigue bloqueado, la página le pide al navegador que lo despierte (`AudioSystem.unlock()`), una vez cada 1,5 s (`SOUND_RETRY_MS`: no sesenta veces por segundo). En un navegador que sí cuente el mando, ahí acaba todo y el aviso no llega a verse.
- **Decirlo:** si sigue bloqueado, sale al pie de la pantalla una línea de estado, para lectores de pantalla incluida (`role=status`, `aria-live=polite`): *«Todavía sin sonido: el navegador no cuenta un botón del mando. Pulsa una tecla o toca la pantalla para activarlo.»* (y en inglés). Se va sola en cuanto el sonido despierta. **No sale** para quien juega con teclado o dedo (su primer gesto ya lo despierta), ni con el sonido apagado en la configuración (silencio a propósito), ni con la página sin sonido (`?audio=off`).
- La regla es una función pura (`soundHintWanted`), la línea es un componente DOM del trozo diferido de las superposiciones (no pesa en el arranque), y el ajuste «volumen general» que se lee es el que **suena** (los niveles en vigor), no el guardado.

### 7.3 Lo que se comprobó

`soundHint.test.ts` (la regla: solo mando, solo bloqueado, solo con volumen), `soundNotice.test.ts` (DOM: cerrada hasta que se pide, estado cortés, dos idiomas, sin botón), el reparto de catálogos de las superposiciones (`catalogs.test.ts`) y la **sección K de la escena `audio`**, contra el *build* de producción: con un navegador que **rechaza** el intento (el gancho `refuseSoundUnlock` hace de él: el Chromium sin cabeza no rechaza, una página sin tocar suena ahí) el mando se usa, el sonido sigue bloqueado y no se crea ningún contexto, **la línea sale con el texto correcto**, una tecla despierta el sonido y la línea se va; con un navegador que **deja** pasar el intento, el sonido despierta solo y la línea nunca sale; con el volumen en cero, tampoco. `docs/img/prompt26`: la captura de la línea sobre el juego.

**Lo que no se pudo ver:** qué hace un navegador de verdad con un botón de mando (las versiones de Chrome, Firefox y Safari lo tratan de forma distinta y cambian); el intento de despertar es inofensivo donde se rechaza (un contexto suspendido y un aviso del navegador en la consola) y útil donde se acepta.

## 8. F2.6 · Accesibilidad (P2-9) — ✅ lo que se podía hacer y comprobar aquí

El plan decía, **por orden de coste**: el tamaño de texto global; el alternar en lugar de mantener; los avisos de peligro con forma y no solo con color; un filtro de daltonismo. Antes de añadir nada se miró qué había (`reduceFlashes`, `reduceShake`, `hudScale`, la remapa de teclas, el editor de botones táctiles, cuatro volúmenes) para no repetirlo, y se auditó el resto de lo que pedía el encargo (contraste, legibilidad, información solo sonora, información solo de color). **La versión 7 del guardado de ajustes** (migración 6 → 7: llegan con lo que todo juego anterior tenía, archivo de oro `settings.v7.json`) lleva tres opciones nuevas:

### 8.1 Tamaño del texto (100 % – 150 %)

Un solo número en la página, `--tz`, llega a **todo el texto de la interfaz** —los menús, los avisos, el mapa, los rótulos—: cada parte de la interfaz pasa su estilo por `scaledType` (`src/ui/typeScale.ts`), que convierte `font-size: 13px` en `calc(13px * var(--tz, 1))`, y lo que está escrito en `rem` (casi todo el menú) sigue a la raíz, cuyo tamaño se pone como **porcentaje** (`150 %`: la base sigue siendo el tamaño que la persona tiene en su propio navegador, que un número fijo de píxeles pisaría). Un estilo nuevo lo recibe pasando por `scaledType`; la prueba `typeScale.test.ts` falla si queda un tamaño en píxeles sin escalar en los estilos del menú y de los avisos. **Fuera de esto** queda el HUD, cuyas placas son imágenes de tamaño fijo y tiene su propia escala (`hudScale`).

- **Comprobado en el navegador** (escena `accessibility`, ampliada): al 150 % el mismo texto del menú pasa de 11,8 a 17,8 px (×1,5 exacto); se guarda; vuelve tras recargar y la página arranca ya con él.
- **Y que no se rompe nada con el texto grande** (escena `readable`, con una pasada nueva al 150 %): todas las pantallas del menú (mapa, controles, sonido, ajustes, partidas, perfil) en **los dos idiomas**, en escritorio y en un teléfono de lado, **sin un solo texto cortado** (`fitAudit`), con **todos los contrastes** (WCAG 4,5 : 1 y 3 : 1) y la letra más pequeña ≥ 11 px.
- La pantalla de ajustes **ya no cabe sin desplazarse** ni en una ventana alta (lleva los fotogramas y tres opciones más y el marco del menú mide como mucho 660 px): la prueba que decía lo contrario («en una ventana alta cabe entera») se cambió por la que importa —**el degradado que avisa de que hay más debajo es verdad en cada tamaño de ventana**—, no se subió ningún límite.

### 8.2 «Agacharse con un toque» (alternar en lugar de mantener)

Agacharse era la única acción que exigía **mantener** una tecla (el salto se mantiene para llegar más alto, pero un toque ya salta). Con la opción, **un toque en «abajo»** —tecla, palanca del mando hacia abajo, gesto táctil: son el mismo eje— agacha y **sigue agachado hasta el siguiente toque**; «arriba», un salto o una ventana que pierde el foco lo levantan. **Está hecho en la capa de entradas** (`InputManager.sample`), antes de construir el cuadro de entrada: la simulación recibe el mismo `move.y` de siempre y no sabe que la opción existe, así que **ninguna regla ni ninguna duración cambia** (el grabado y la repetición de una partida siguen siendo teclas mantenidas, y la prueba de que cada tick de `fullrun` es uno que un teclado puede pulsar no se toca). Pruebas: `inputManager.test.ts` (6 nuevas: el comportamiento, el repetido de tecla que no parpadea, lo que lo suelta, pad y táctil, que no toca otros ejes) y la escena `accessibility`, **con el teclado real** (S abajo y arriba: sigue agachado; otra vez: se levanta).

### 8.3 Sonido mono

Para quien oye con un oído o con un solo auricular: el último nodo antes de los altavoces recibe **un canal** (`channelCountMode: 'explicit'`, `channelCount: 1`: la imagen estéreo se pliega con la mezcla de los altavoces) y los altavoces lo reciben dos veces. No cambia **cuánto suena** cada sonido (prueba) y vale para un sonido que llega después de que la persona lo eligiera (la elección se guarda y se aplica al crear el contexto). Pruebas de motor con el contexto de pruebas (4) y la opción en el menú; **no se pudo oír** (la mezcla se verificó con medidores, no con oídos).

### 8.4 Lo auditado y no cambiado (con su razón)

- **Información que solo da el sonido:** se repasó cada familia de señales sonoras de `AudioDirector` (los 36 eventos de la simulación que hacen ruido) contra su correlato visual. Los gestos fallidos (`skill:denied`, `bottle:denied`) tienen respuesta en el HUD (`magicDenied`, `bottlesDenied`); el aviso de una criatura, el del guardián y el golpe tienen su animación; las puertas, los santuarios y las habilidades nuevas tienen su aviso escrito. **Lo único que es solo sonido es lo que pasa fuera de la imagen** (el aviso de una criatura que no se ve), y no puede dañar a la heroína sin entrar en ella (el cuerpo a cuerpo necesita cercanía; los proyectiles se ven). Un indicador de borde de pantalla para eso es un candidato (P3), no una carencia de lo jugable. **No se construyeron subtítulos de sonido**: no hay información jugable que solo ellos den.
- **Información que solo da el color:** se miró con la emulación de deficiencias de visión del propio Chromium (`Emulation.setEmulatedVisionDeficiency`: protanopía, deuteranopía, tritanopía, acromatopsia) —`docs/img/prompt26/vision_lava.jpg`—: la lava, el peligro más importante de la segunda mitad, **sigue siendo la banda más clara y con dibujo** en las cuatro (en acromatopsia es una banda blanca con textura sobre un suelo oscuro); la vida y la magia se distinguen por **icono y posición** además de por color (corazón / espiral, arriba / abajo). Por eso **no se añadió un filtro de daltonismo**: no hay nada que el color solo diga, y un filtro sobre el lienzo entero cuesta GPU en un teléfono para corregir lo que no falla. (La escena del jefe de la misma toma no pilló el aviso de la lluvia de rocas: no se afirma nada sobre él con esta prueba; sus avisos son columnas y carriles con forma.)
- **Reducir los efectos:** `reduceFlashes` y `reduceShake` ya existen (y una página que pide «menos movimiento» arranca con ambas); no se añadió otro interruptor.
- **Contraste y legibilidad:** `readable` ya mide contraste y letra mínima en todas las pantallas; ahora también al 150 %.
- **Lector de pantalla:** el juego no es jugable con uno (es un lienzo); las partes DOM —menús, avisos— llevan `role`/`aria` (el aviso del sonido es un `status` cortés), y eso es todo lo que se afirma.
- **El zoom del navegador** sigue impedido por el *viewport* (`user-scalable=no`, propio de un juego de lienzo): su compensación es ahora el tamaño del texto y el del HUD.

**Lo que no se pudo ver:** a una persona con baja visión, con un solo oído o con movilidad reducida jugando con estas opciones, ni un lector de pantalla real. Arranque en frío: 198 216 → 198 579 B (+363 B: tres campos del guardado, el pliegue del estilo, el retén del agachado y la aplicación de las opciones); 2 125 B antes de la reserva.

## 9. F3.7 · Arena piloto: los toldos de cristal del Coloso (P2-5) — ✅

**Lo pedido:** *una* arena representativa que aproveche a su jefe, con consecuencias reales en el combate (no decoración), que no sea igual para todos los guardianes, y que se pueda extender; sin rediseñar guardianes ni criaturas. **Lo hecho:** la cámara del Coloso de Cristal (`mn_arena`) tiene ahora **dos toldos de cristal**, y las rocas que el Coloso hace caer del techo se detienen en ellos.

### 9.1 Por qué esta arena y esta regla

- **El Coloso tiene el ataque más «de arena» del juego:** un techo a 26 m del que caen columnas de roca de 2 m de ancho (`colossus_rockfall`: una sobre la heroína y tres al azar en la primera fase; tres sobre la heroína y tres al azar en la segunda), avisadas con marcas en el suelo. Hasta ahora la cámara era **53 m de suelo plano**: la única respuesta a la lluvia era correr. La arena no tenía ninguna decisión propia.
- **No hubo que rediseñar nada:** las columnas ya eran datos (`eruptions`, `src/enemies/boss/handlers.ts`). Ni un número del ataque cambió (aviso, daño, anchos, alturas, pesos).
- **No es decoración:** tres consecuencias reales —
  1. *Cobijo:* una columna que cae sobre un toldo se **detiene** ahí; quien está debajo no recibe la roca.
  2. *Se gasta:* cada roca que cae sobre un toldo es un golpe (6 en cada uno) y al sexto **se rompe** —deja de ser suelo y deja de ser techo—. Las rocas caen donde caen: las tres «al azar» también desgastan el toldo que nadie usa. Quien se queda debajo toda la pelea lo agota; quien lo guarda para la segunda mitad (el doble de rocas por tanda) lo encuentra a medias.
  3. *El alto está expuesto:* quien está **encima** del toldo recibe la roca (la parte de la columna que queda por encima de su cara superior sigue siendo peligrosa). Subirse (un salto normal desde el suelo basta: ápice 5,12 m, la cara superior está a 4,6 m, el suelo a 2) es una decisión, no un refugio.
- **No es igual para todos los guardianes:** los datos viven en la **sala** (`pieces`) y el ataque del guardián se apunta con `falls: 1`. Las otras nueve arenas y sus guardianes **no cambian ni una línea** (`encounters` lo confirma: el guion sigue venciendo a los seis guardianes del motor en cuatro semillas); el temblor y las esquirlas del propio Coloso **no respetan** los toldos (no caen del techo).

### 9.2 La regla, con precisión

- Dos toldos de 5 × 0,4 m a 2,6 m del suelo (x 29,5–34,5 y 37,5–42,5), 6 golpes cada uno (con 3, los dos se gastaban antes de la mitad de la pelea con la heroína sin haberlos usado: se midió y se subió a 6, no se tocó otra cosa).
- Un toldo es un **saledizo de una sola vía** como los de las otras salas: se sube a él saltando desde abajo (nunca atrapa un salto), se pisa, y se puede bajar de él. Al romperse se desactiva.
- Una columna que cae se **parte** en lo que sigue siendo peligroso: la parte a la izquierda del toldo, la de la derecha y, sobre él, lo que queda por encima de su cara superior (`ArenaPieces.shelter`). Una columna que cae sobre un toldo roto no se detiene.
- **Nada se guarda:** la sala se construye otra vez, con los toldos enteros, cada vez que se entra (también tras morir y volver): una pelea empieza con su cobijo.
- Las rocas hacen ruido de piedra (el mismo evento `seal:rejected` que ya sonaba y sacudía la cámara: el sonido, el temblor y las partículas vienen de código que ya existía).

### 9.3 Lo que cambió (qué archivos)

| Capa | Archivos |
|---|---|
| Datos | `world/RoomDefinition.ts` (`PieceDef`, `pieces?`), `world/validateRoom.ts` (`piece-box`, `piece-outside`, `piece-hp`, `piece-overlaps`, id único), `content/rooms/mines.ts` (los dos toldos), `content/bosses.ts` (`falls: 1`) |
| Simulación | `gameplay/ArenaPieces.ts` (nuevo: `ArenaPiece` es una entidad, `shelter`, `crush`), `gameplay/GameSession.ts` (se construyen con la sala), `gameplay/SimServices.ts`, `gameplay/events.ts` (`piece:hit`), `enemies/boss/handlers.ts` (`submitFalling`, `crush`, parámetro `falls`), `enemies/boss/Boss.ts` |
| Vista | `render/PieceView.ts` (nuevo, en el *chunk* diferido `app/bossViews`), `app/Game2D.ts` (la fábrica `piece`) |
| Pruebas | `tests/unit/gameplay/arenaPieces.test.ts` (14), `tests/unit/render/pieceView.test.ts` (10), `tests/unit/world/validateRoom.test.ts` (+1), `tests/integration/arenaPieces.test.ts` (5, con el Coloso de verdad), escena E2E `canopy` (grupo `fights`), ganchos `state().pieces` y `advanceActors` |

### 9.4 Lo que se comprobó

- ✅ **Con el Coloso de verdad** (`tests/integration/arenaPieces.test.ts`, la cámara real): una heroína bajo el toldo **no recibe ni una roca** mientras está en pie; cada roca que cae es **una grieta** (6, 5, 4, 3, 2, 1, 0: de una en una); **al romperse, la siguiente roca sí la golpea y ninguna lo hizo antes**; encima del toldo la roca golpea y el toldo se agrieta igual; en descampado la roca apuntada cae una y otra vez; los toldos vuelven enteros al reconstruir la sala.
- ✅ **En un navegador real** (escena `canopy`, 1 000 × 500, producción): el toldo **se ve** (2 595 px de cristal pálido en la franja de su losa; 0 px cuando se rompió y sus trozos cayeron), el toldo oeste se rompió tras **1 070 ticks** de cobijo y el este quedaba con 3 de 6; una roca golpeó a la heroína, **después**. Determinista: las dos ejecuciones dieron los mismos 1 070 ticks.
![Los toldos de cristal en el juego real: entero, la roca que cae, tres golpes, cinco golpes, el que rompe, y lo que queda](img/prompt26/canopy.jpg)

- ✅ **No cambia la pelea para quien esquiva** (el jugador de guion que lee los avisos, 12 semillas, con y sin toldos): **idéntico en todo** —12/12 victorias, 43,1 s, 1,50 puntos de vida perdidos, 0 rocas que le toquen—; el toldo recibió 5,08 rocas por pelea sin que a nadie le sirviera. **Esto es lo esperado:** las pruebas sólo se distinguen si alguien recibe una roca, y el guion nunca la recibe. La pelea no es ni más fácil ni más difícil para quien juega bien; **lo que cambia es lo que se puede hacer**.
- ✅ **Quien se queda bajo el toldo** (una heroína sujeta en x = 32 con la vida devuelta cada tick, 12 semillas, 60 s): **con toldo** la primera roca llega a los **33,1 s** (el toldo se rompe a los 33,1 s en las 12) y caen **5,08 rocas** en el minuto; **sin toldo** la primera llega a los **6,7 s** y caen **10,0**. En el cobijo la primera roca **tarda casi cinco veces más** en llegar y **caen la mitad** de las rocas del primer minuto; **y se acaba** a los 33 s (contados desde que despierta el Coloso): tres cuartos de una pelea que el guion gana en 43 s, de modo que está pensado como un respiro y no como una guarida (la intención es de diseño: no se midió a nadie intentando ganar desde debajo).
- ✅ Sigue en pie todo lo demás: `encounters` (el guion vence a los seis guardianes en cuatro semillas), `world/mines`, `fullrun` (el recorrido entero), todos los *soaks* y la suite completa (287 archivos, 6 255 pruebas, **todas verdes**; con las 10 de la vista y la escena `canopy`, 6 265 + 1 escena).

### 9.5 Lo que costó (medido, en producción)

| Qué | Cifra |
|---|---|
| Arranque en frío (el código de la simulación va en el *chunk* principal) | 198 579 → **199 172 B** (+593 B; **1 532 B** antes de la reserva, 5 628 antes del techo de 204 800) |
| Vista (`PieceView`, *chunk* diferido de los jefes: no cuenta para el arranque) | `bossViews` 5 089 → 6 082 B gz (+993 B, se pide con los efectos) |
| Llamadas de dibujo (GL, las dos losas) | +3,8 por imagen (17,6 con los toldos, 13,8 sin ellos: 5 `Graphics` cada uno, 2 mezclas aditivas) |
| CPU de la vista | **0,17 µs** por toldo y fotograma (200 000 llamadas a `sync`) |
| Pruebas | +30 pruebas y +1 escena E2E (≈ 10 s); la escena `fights` de la CI pasa de 15 a 16 escenas |

### 9.6 Cómo extenderlo a otra arena (receta)

1. **Los datos van en la sala.** En el `RoomDefinition` de la arena, `pieces: [{ id, x0, y0, x1, y1, hp }]` (metros; el validador rechaza una caja vacía o fuera de la sala, un `hp` que no sea un entero ≥ 1, un id repetido o una pieza dentro de un sólido).
2. **El ataque se apunta, no todos.** Un ataque `eruptions` cuyas columnas son *rocas del techo* lleva `falls: 1` en sus parámetros. Un ataque nuevo que caiga de arriba llama a `c.submitFalling(rect)` en vez de `c.submit(rect)` y a `c.crush(x0, x1)` al empezar el golpe. Los demás ataques —incluidos los géiseres que *salen* del suelo— no cambian.
3. **La vista ya está:** cualquier entidad de tipo `piece` se dibuja como un toldo de cristal. Otra materia (madera, hielo, hierro) sería un campo `look` de `PieceDef` y una variante en `PieceView`; **no se construyó** porque hoy sólo hay una arena con piezas.
4. **Las pruebas se copian de `tests/integration/arenaPieces.test.ts`:** la cámara real, el guardián real, la heroína sujeta y con la vida devuelta, y se cuenta cada golpe (quién y de qué ataque).
5. **Qué medir antes de dar por buena otra arena:** cuánto aguanta el cobijo bajo una heroína sujeta (aquí 33 s de una pelea de ~43 s para quien esquiva) y que la pelea del guion siga siendo la misma; si el cobijo dura más que la pelea del guion, hay que bajar su `hp`.

### 9.7 Lo que no se hizo

- Sólo **una** arena (la pedida): las demás quedan como estaban. Otros guardianes admitirían otra regla (un peligro que cambia con el avance de la pelea, un suelo que cae, plataformas que se rompen); cada una sería otra decisión de diseño, no una configuración.
- **No se oyó ni se vio a una persona jugándola:** los números son los de un guion y los de un navegador sin GPU. La pregunta que sigue abierta es **si 6 golpes es el equilibrio que alguien sentiría justo**: se eligió con el criterio de arriba (el cobijo cubre la primera mitad de la pelea sin ser eterno), no con jugadores.

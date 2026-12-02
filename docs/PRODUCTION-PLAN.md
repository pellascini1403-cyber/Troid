# Plan de producción — qué falta, en qué orden y de quién depende

> Escrito al cierre del [Prompt 26](PROMPT26-LOG.md) (rama `claude/troid-vertical-slice`), a partir del plan P0–P3 del [Prompt 25](PROMPT25-LOG.md) —del que se comprobó cada punto antes de darlo por pendiente o por hecho— y de lo que el Prompt 26 hizo, midió y descubrió. **No declara el juego terminado:** que las pruebas estén en verde dice que lo que se pensó en comprobar funciona; no dice que el juego esté listo para la gente, y **nadie ha jugado esta versión en un dispositivo** (⛔ lo más importante que no se sabe).
> Leyenda de la evidencia: ✅ comprobado ejecutándolo · 🔎 medido (Chromium con GL por *software*) · 📖 leído en el código · ⛔ no se pudo ver.

## 1. Cómo se clasifica

| Categoría | Qué quiere decir | Cómo se reconoce |
|---|---|---|
| **Crítico** | Un fallo que hace perder el progreso de alguien, lo deja atascado, corrompe su partida, impide arrancar, o impide publicar por una causa **del código** | Las cinco condiciones del [Prompt 25](PROMPT25-LOG.md) §5 P0 |
| **Necesario antes de pruebas físicas** | Lo que hay que tener hecho o decidido **antes** de poner el juego en un teléfono, para que la prueba valga | Sin ello el dispositivo no puede ejecutar el juego, o lo que midiera no se podría interpretar |
| **Necesario antes de publicación** | Lo que una tienda, la ley o una persona razonable exigirían antes de ofrecer el juego | Sale de las listas de [PUBLISHING](PUBLISHING.md) y de [MOBILE-READINESS](MOBILE-READINESS.md) |
| **Pulido opcional** | Mejora real que no bloquea nada | Su ausencia no pierde a nadie ni impide publicar |
| **Dependiente de servicios externos** | Necesita una cuenta, un certificado, un servicio, un SDK o una decisión de negocio que un repositorio no puede producir | Cruza las demás: cada punto aparece en su categoría **y** aquí |

## 2. Dónde está el proyecto

| Área | Estado | Evidencia |
|---|---|---|
| Simulación, combate, mundo (108 salas, 10 guardianes, 24 criaturas) | ✅ determinista; una partida entera se repite bit a bit en el navegador | `fullrun` (≈ 53–56 min de juego guionizado), `soak`, los *soaks* de guardado |
| Guardado | ✅ copia, reparación, tres copias dañadas con presupuesto, lectura de comprobación, exportar/importar, tres partidas | `save/`, escenas `save`, `slots`, `tabs`, `resilience` |
| Pruebas | ✅ 292 archivos, **6 344 pruebas unitarias y de integración** y **73 escenas E2E** en ocho grupos de la CI (+ el paquete de tienda y Firefox y WebKit de Linux: 13 trabajos) | [PROMPT26-LOG §15](PROMPT26-LOG.md) |
| Arranque en frío | ✅ **195 069 B** de los 204 800 del techo (con la actualización del empaquetador, §6; 5 635 B antes de la reserva) | `npm run bench:bundle` |
| Accesibilidad | ◐ tamaño del texto, agacharse con un toque, sonido mono, menos destellos y sacudida; contraste y texto cortado medidos | F2.6 |
| Paquete de tienda | ✅ sin mapas ni herramientas de desarrollo, con iconos PNG, comprobado archivo a archivo y arrancado en un navegador | F4.10 |
| **Aplicación nativa** | ⛔ **no existe** | [MOBILE-READINESS](MOBILE-READINESS.md) |
| **Un dispositivo real** | ⛔ **nunca se ha ejecutado en uno** | — |
| Compras, anuncios, nube, consentimiento | ⛔ no existen (por decisión); los contratos y sus reglas sí | `src/platform/`, [MOBILE-READINESS](MOBILE-READINESS.md) §3 |
| Arte y audio | ◐ lo que hay es provisional ([PROMPT22-LOG §16](PROMPT22-LOG.md)); el audio es sintetizado | P3-1, P2-6 |

## 3. Crítico

**Ninguno abierto en el código.** Se revisaron las cinco condiciones —pérdida de progreso, bloqueo, corrupción del guardado, fallo de arranque, imposibilidad de publicar— y ninguna se cumple dentro del repositorio: el guardado es la parte mejor construida, el mundo no tiene salas sin salida (`deadEnds`, `progressionOrder`), cada fallo de arranque provocable tiene una salida y los fallos de un fotograma no matan el juego (`resilience`). **Lo que sí impide publicar es externo** y está en §7: no hay cáscara nativa ni cuentas.

Lo que el Prompt 26 cerró y *habría sido* un riesgo de no haberse mirado: criaturas que se lanzaban solas al vacío y el sistema devolvía a su sitio (F1.1: 3 pares criatura–sala en un barrido de las 108 salas, ahora 0); una segunda corrupción del guardado que borraba la única copia recuperable (F1.2: ahora tres copias, con un presupuesto que no puede llenar el almacenamiento).

## 4. Necesario antes de pruebas físicas

Lo que hay que hacer **primero** para que probar en un teléfono valga. Todo es corto salvo la cáscara.

| # | Tarea | Qué la desbloquea | Esfuerzo | Estado |
|---|---|---|---|---|
| T1 | **Crear la cáscara** de Capacitor para iOS y Android con un identificador **provisional de desarrollo** (no el de publicación) y los dos *plugins* que el juego ya usa (`@capacitor/app`, `@capacitor/preferences`) | Un Mac con Xcode (iOS) y Android Studio con su SDK; **no hace falta pagar una cuenta** para instalar en el propio teléfono (iOS permite firma de desarrollo personal con límites; Android, una APK de depuración) | M (media jornada con las herramientas) | ⛔ externo |
| T2 | Compilar el **paquete de tienda** y copiarlo a la cáscara (`npm run build:store` → `dist-store/`) | T1 | S | ✅ el paquete; ⛔ la copia |
| T3 | Poder **leer lo que pasa en el teléfono**: el inspector de Safari (iOS) y `chrome://inspect` (Android) sobre el *WebView*; el log del juego (`log.scope`) escribe en la consola | T1 | S | ✅ el log; ⛔ el inspector |
| T4 | Una **hoja para anotar** (modelo, versión del sistema, qué se probó, qué pasó): la lista de [PUBLISHING §6.3](PUBLISHING.md) y la de [PROMPT25-LOG §7.2](PROMPT25-LOG.md) | — | S | ✅ las listas |
| T5 | **Medir de verdad** lo que hoy solo se sabe en software: fotogramas sostenidos con un guardián, batería y temperatura a los 20 minutos (justifica o no el modo de 30), memoria a la media hora, el audio con el interruptor de silencio | T1–T3, un iPhone, un Android de gama media y uno de gama baja | M | ⛔ hardware |
| T6 | Recoger **partidas de personas** (`npm run session:report` está hecho para recibir esa medida) | T1 y gente dispuesta | M | ⛔ humano |

**Qué se sabe que podría salir mal en T5** (para saber qué mirar): el audio mudo con el interruptor de silencio y el contexto `interrupted` al volver de una llamada (`audioSession = 'playback'` está pedido, 📖 no comprobado); la memoria de un `WKWebView` (el sistema mata la página por encima de un uso que no se puede saber desde aquí); el rendimiento en gama baja (si no llega, «Calidad: Baja» y el modo de 30 fotogramas están hechos para eso, ⛔ no medidos).

## 5. Necesario antes de publicación

| # | Tarea | Por qué | De quién depende | Estado |
|---|---|---|---|---|
| P1 | **Política de privacidad alojada** que diga lo que sea verdad ese día (hoy: no se envía ningún dato; `privacy` lo prueba) | Las dos tiendas la piden | Quien publica (texto, alojamiento) | ⛔ — plantilla en [PUBLISHING §4](PUBLISHING.md) |
| P2 | **Icono de marca** definitivo y las capturas de cada tamaño exigido | Las tiendas | Arte | ⛔ — `public/icon.svg` es un marcador de posición; `npm run icons:build` hace los PNG en cuanto se sustituye |
| P3 | **Ficha de cada tienda** (título, subtítulo, descripciones, palabras clave) en los dos idiomas | Las tiendas | Quien publica | ⛔ |
| P4 | **Identificador de la aplicación, cuentas, certificados, perfiles, *keystore*** | Firmar y subir | Quien publica | ⛔ — [PUBLISHING §5, §6](PUBLISHING.md) |
| P5 | **Cuestionarios** de clasificación por edades y de seguridad/privacidad de los datos | Las tiendas | Quien publica | ⛔ — propuesta en [PUBLISHING §4](PUBLISHING.md) |
| P6 | **Nombres de los créditos** (hoy provisionales: no se inventaron) | Los créditos del final | Quien publica | ⛔ — `src/content/credits.ts` |
| P7 | **Pruebas físicas hechas** (T5) y lo que salga de ellas corregido | Publicar un juego que nadie ha probado en un teléfono es publicar a ciegas | Todo lo anterior | ⛔ |
| P8 | **Prueba cerrada o interna** que la consola de Google pida a una cuenta nueva, y TestFlight en Apple | Requisito de las tiendas (**comprobar el vigente ese día**) | Cuentas | ⛔ |
| P9 | **Decisión del modelo y del precio** | Define si hace falta algo de [MOBILE-READINESS](MOBILE-READINESS.md) §3 | Quien publica | ⛔ |
| P10 | **Una revisión de accesibilidad con personas** que la necesiten, y la corrección de lo que digan | Lo que se midió (contraste, texto cortado, daltonismo por emulación) no sustituye a una persona | Humano | ⛔ |
| P11 | **Una decisión sobre el audio**: publicar con el sintetizado (que suena a prototipo) o sustituirlo | Calidad percibida; no bloquea | Presupuesto y un autor | ⛔ decisión |
| P12 | **Repasar el arranque en frío contra la reserva** antes de añadir cualquier cosa que viaje en el primer fotograma | El techo (204 800 B) es una pared; la reserva (4 KiB) está para lo que no puede esperar | Quien añada | ✅ hoy: 5 635 B de margen antes de la reserva |

## 6. Dependencias y cadena de construcción

| Tema | Estado | Detalle |
|---|---|---|
| Producción | ✅ **0 vulnerabilidades** (la única dependencia es `pixi.js`) | `npm audit --omit=dev` |
| Desarrollo | ✅ **0 vulnerabilidades** tras actualizar `vite` 8.3.2 → 8.4.0 (con `rolldown` 1.2.12 → 1.3.4), `ws` 8.22 → 8.23 y `happy-dom` 20 → 21.0.4 | F4.9, [PROMPT26-LOG §11](PROMPT26-LOG.md) |
| Efecto en el arranque en frío | ✅ **−3 740 B** (198 809 → 195 069 B) y 20 *scripts* en vez de 12 | el empaquetador nuevo reparte mejor Pixi |
| Riesgo que queda | El empaquetador es el sitio donde un cambio mueve el tamaño y el orden de evaluación de los módulos (el experimento de partir el *chunk* de canvas ya mostró lo frágil que es) | cada actualización de `vite`/`rolldown` se valida con `build`, `bench:bundle`, las escenas de arranque, `package:smoke` y la suite |

## 7. Dependiente de servicios externos

Todo lo que un repositorio no puede producir. Cada uno está en su categoría de arriba; aquí, juntos:

| Qué | Para qué | Dónde está el detalle |
|---|---|---|
| Cuenta del programa de desarrolladores de Apple · App Store Connect · certificados y perfiles · TestFlight | Publicar en iOS | [PUBLISHING §6](PUBLISHING.md) |
| Cuenta de Google Play Console · firma de Play · prueba cerrada | Publicar en Android | ídem |
| Un Mac con Xcode; Android Studio con su SDK | Compilar las cáscaras | ídem |
| Alojamiento HTTPS de la política de privacidad (y de la versión web, si se quiere) | Tiendas / web | [PUBLISHING §7](PUBLISHING.md) |
| Un *plugin* de compras (StoreKit 2 / Play Billing) y un servidor de validación | Compras, restaurar, quitar anuncios | [MOBILE-READINESS](MOBILE-READINESS.md) §3.1 |
| Un SDK de anuncios recompensados y el formulario de consentimiento de la plataforma | Anuncios | §3.2, §3.3 |
| iCloud / Google Play Games / un servidor propio, y una forma de identificar al jugador | Guardado en la nube | §3.4 |
| Un servicio de informes de fallos | Saber qué falla en el teléfono de la gente (P3-7); **cambia la declaración de privacidad** | — |
| Un autor de audio y presupuesto | Audio definitivo (P3-1, P2-6) | — |

## 8. Pulido opcional

Ordenado por lo que más devuelve por lo que cuesta. Nada bloquea publicar.

| # | Mejora | Estado | Nota |
|---|---|---|---|
| O1 | **Sonidos propios de las 34 especies** y música de las cuatro zonas de la segunda mitad (P2-6) | ◻ | Contenido: es la diferencia entre «prototipo» y «juego» al oído |
| O2 | **Háptica** y mantener la pantalla encendida (P3-10) | ◻ — contrato escrito | Necesita un dispositivo para decidir la fuerza; en iOS, un *plugin* |
| O3 | **Más idiomas** y formatos regionales (P3-6) | ◻ | Catálogos con las mismas claves; el otro idioma ya se podría cargar aparte (P2-10) |
| O4 | **Política de seguridad de contenido** (P3-3) | ◻ | Pixi exige `unsafe-eval`; más bytes en el primer fotograma (a medir contra la reserva) |
| O5 | **Un linter con pocas reglas** (P3-9) | ◻ | Otra dependencia de desarrollo; el compilador estricto cubre casi todo |
| O6 | `grapple` y `swim` declaradas e inertes (P3-2) | ◻ | Decisión de diseño: implementarlas o quitar la declaración |
| O7 | La razón `regen` de `magic:changed` mezcla dos cosas (P3-11) | ◻ | Sin efecto hoy |
| O8 | Partir `Game2D.ts` por responsabilidades (P3-4) | ◻ | **Solo cuando una tarea lo exija**; ahora lo miden 70+ escenas y la cobertura de escenas (F4.8) |
| O9 | Indicador de borde para sonidos fuera de la imagen | ◻ | No es una carencia jugable |
| O10 | Más margen de arranque por cargar el otro idioma aparte y sacar los *placeholders* del primer fotograma (P2-10) | ◻ | Ya no urgente (5 635 B antes de la reserva) |
| O11 | Un modo para daltónicos | descartado hasta que algo lo pida | Se miró con emulación de las cuatro deficiencias: nada de lo que importa se dice solo con el color (F2.6) |

## 9. Riesgos abiertos, sin adornos

1. **Nadie ha jugado esto en un teléfono.** Todo lo medido es Chromium con GL por *software* o una prueba determinista. El rendimiento, la batería, el pulgar sobre el cristal y el audio de un iPhone son hipótesis.
2. **El equilibrio del juego es el de un jugador de guion.** Un guion que lee los avisos gana a todos los guardianes; eso prueba que se pueden ganar, no que sean divertidos o justos. Cuánto dura una partida real, dónde se pierde la gente, si la arena del Coloso (F3.7: seis golpes por toldo) se siente justa, y si `mr_mangrove` y `mn_rails` —cuya dificultad cambió al dejar de caerse solas las criaturas que las vaciaban (F1.1)— son más duras o solo distintas, **no se sabe**: hay que mirarlo con una persona jugando (T6).
3. **La CI es larga y a veces no es fiable de la forma que nadie ve venir:** en este prompt dos escenas mías (`frameRate`, `audio`) se volvieron rojas en el corredor —por medir con un instrumento que dependía de la velocidad de la máquina— y se corrigieron cambiando el instrumento, no el umbral. Es de esperar que vuelva a pasar con una escena nueva: cada una se escribe contra una máquina lenta.
4. **El arranque en frío es una pared.** 5 635 B de margen antes de la reserva hoy, tras una actualización que devolvió 3,7 KB; la siguiente función grande que viaje en el primer fotograma volverá a gastarlo.
5. **Todo lo de mobile está sin ejecutar:** `nativeApp` y `nativeStorage` están probados contra dobles de la API documentada de los *plugins*; ningún *plugin* real ha corrido.

## 10. Orden recomendado

1. **Hoy, sin nada externo:** nada crítico queda en el código. Lo que el repositorio podía hacer por sí solo, está hecho (§2).
2. **Decidir el modelo y el precio** (P9): condiciona todo lo demás y la opción más simple no necesita ningún servicio.
3. **Crear la cáscara y probar en el propio teléfono** (T1–T6): es lo que más información da y lo que de verdad desbloquea publicar.
4. **Corregir lo que salga** de las pruebas físicas (P7).
5. **Reunir lo externo** (P1–P6, P8) mientras tanto: no depende del código.
6. **Publicar en una prueba cerrada** (TestFlight, prueba interna de Play), recoger partidas de personas y corregir (O1, O2 según lo que se oiga y se sienta).
7. **Publicar.**

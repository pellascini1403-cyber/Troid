# Preparación para iOS y Android — la auditoría y la arquitectura de lo que falta

> **Qué es esto y qué no.** Troid **no tiene aplicación nativa**: el repositorio produce una **página web** (`dist/`, y `dist-store/` para entregar a una tienda) pensada para vivir dentro de una cáscara de Capacitor que **no existe todavía**. Nada de lo que sigue se ha ejecutado en un dispositivo ni contra una tienda, y **no se simula ninguna compra ni ningún anuncio**: no hay SDK de pagos, de anuncios, de consentimiento, de cuentas ni de nube, y este documento no pretende que los haya. Contiene (1) la **auditoría** de lo que hay y lo que falta para iOS y Android, en cinco categorías según *quién o qué* lo desbloquea; (2) la **arquitectura** de las integraciones que faltan —compras, restaurar compras, quitar anuncios, anuncios recompensados, ajustes de privacidad, guardado en la nube—, escrita como **contratos y reglas** que ya están en `src/platform/` con sus pruebas, sin ningún adaptador real; y (3) el **orden de trabajo** para cuando haya una decisión de negocio y una cuenta.
> Leyenda de la evidencia, la de siempre: ✅ comprobado ejecutándolo · 🔎 medido (Chromium con GL por *software*) · 📖 leído en el código, sin ejecutar · ⛔ no se pudo ver.
> Sigue a [PUBLISHING](PUBLISHING.md) (qué decide quien publica, los pasos de Capacitor y las listas de comprobación) y a [PROMPT25-LOG](PROMPT25-LOG.md) §7 (lo que pide un dispositivo): no los repite, los completa.

## 1. Estado en una línea por plataforma

| | iOS | Android |
|---|---|---|
| Código del juego listo para una cáscara | ✅ la página es relativa (`base: './'`), guarda en un almacén nativo detrás de un adaptador (con sonda), pausa al pasar a segundo plano y trata *Atrás* como la tecla de pausa | ✅ lo mismo |
| Cáscara (`capacitor.config`, proyecto nativo) | ⛔ no existe | ⛔ no existe |
| Ejecutado en un dispositivo | ⛔ nunca | ⛔ nunca |
| Cuenta de tienda, certificados, identificador | ⛔ externo | ⛔ externo |
| Compras, anuncios, nube, consentimiento | ⛔ no existen (por decisión: [PUBLISHING §3](PUBLISHING.md)); **los contratos sí** (§3 de este documento) | ⛔ igual |

## 2. La auditoría, en cinco categorías

Cada fila dice **qué hay hoy** (con su evidencia), **qué falta** y **quién lo desbloquea**. Lo que ya estaba hecho de antes se cita, no se vuelve a explicar.

### A · Se puede implementar ahora, sin cuentas ni dispositivo

**Ya está** (✅ por las pruebas y las escenas citadas; ⛔ en un dispositivo real):

| Tema | Dónde | Estado |
|---|---|---|
| Controles táctiles (multitáctil, editor de botones, zonas seguras, aviso de giro) | `ui/touch`, escenas `touch`, `touchEditor`, `mobile`, `vertical` | ✅ en emulación; el pulgar real es de la categoría D |
| Pausa al pasar a segundo plano y con *Atrás* | `app/nativeApp.ts` (contrato contra un doble del *plugin*), `visibilitychange` en `Game2D`, escena `focus` | ✅ el contrato; ⛔ el *plugin* en un teléfono |
| Guardado seguro (copia `.bak`, tres copias `.corrupt`, lectura de comprobación), tres partidas, exportar/importar | `save/`, `app/nativeStorage.ts` (con sonda de escritura), escenas `save`, `slots`, `tabs` | ✅ |
| Silencio del interruptor de iOS | `audio/engine.ts` pide `navigator.audioSession.type = 'playback'` donde el navegador lo ofrece | 📖 no comprobado en un iPhone |
| Sonido que no despierta con un mando; aviso al jugador | F2.5: `presentation/soundHint`, `ui/overlays/SoundNotice` | ✅ el aviso; la regla del navegador es suya |
| Modo de 30 fotogramas, para batería | F2.4: `app/frameCap.ts` (el tope solo salta el dibujo; la simulación sigue a 60 Hz) | ✅ la regla; ⛔ cuánta batería ahorra |
| Accesibilidad: tamaño del texto, agacharse con un toque, sonido mono, menos destellos/sacudida | F2.6 y anteriores | ✅ |
| Calidad Auto/Baja/Alta con descenso automático | `presentation/qualityGovernor.ts` | ✅ el criterio; ⛔ el modelo de teléfono |
| Iconos para instalar la versión web (192, 512, *maskable*, `apple-touch-icon` de 180) | F4.10: `npm run icons:build`/`icons:check` | ✅ el procedimiento; el dibujo final es de la dueña |
| Un paquete sin herramientas de desarrollo ni mapas de fuentes, comprobado archivo a archivo | F4.10: `npm run build:store`, `package:check`, `package:smoke`, trabajo `package` de la CI | ✅ |
| **Los contratos de lo que falta** | F5: `src/platform/` (§3) | ✅ la forma; ⛔ ningún adaptador |

**Se puede hacer y no se hizo** (decisiones de producto que conviene tomar con un dispositivo en la mano; ninguna bloquea publicar):

| Tema | Por qué no se hizo hoy | Cuando se haga |
|---|---|---|
| **Háptica** (P3-10) | Safari de iPhone no tiene `navigator.vibrate`: en iOS exige un *plugin* nativo (categoría B), y qué golpes merecen vibrar y con qué fuerza **se decide con la mano**, no desde un repositorio | Contrato ya escrito (`HapticsPort`); un ajuste «Vibración» (versión 8 de los ajustes) y llamadas desde los eventos que ya existen (`combat:hit`, `player:hurt`) |
| **Mantener la pantalla encendida** | `navigator.wakeLock` existe en navegadores recientes pero no se sabe qué hace un `WKWebView`; un final largo puede apagar la pantalla | Pedirlo mientras el juego esté en primer plano y soltarlo al pausar |
| **Bloqueo de orientación** | En la web solo funciona a pantalla completa; en nativo es **configuración** del proyecto (`Info.plist`, `AndroidManifest`), no código | Categoría B/C: se hace al crear la cáscara; el manifiesto ya pide `landscape` |
| Indicador de borde para sonidos que ocurren fuera de la imagen | No es una carencia jugable (§8.4 de [PROMPT26-LOG](PROMPT26-LOG.md)) | Mejora (P3) |

### B · Pide una integración externa (un *plugin*, un SDK, un servicio)

Código que **depende de algo que no está en el repositorio** y que, una vez escrito, hay que probar contra ello.

| Tema | Qué hace falta | Contrato |
|---|---|---|
| La cáscara | `@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`, `@capacitor/android` ([PUBLISHING §6.1](PUBLISHING.md)) | — |
| Lo que el juego ya usa de la cáscara | `@capacitor/app` (atrás, segundo plano) y `@capacitor/preferences` (guardado), pedidos **por nombre** a `window.Capacitor`: el código web no los importa | `app/nativeApp.ts`, `app/nativeStorage.ts` (probados con dobles) |
| **Compras dentro de la aplicación** | StoreKit 2 en iOS y Google Play Billing en Android, a través de un *plugin* de Capacitor (hay varios; el criterio de elección —mantenido, StoreKit 2, validación en servidor— está en §3.1) | `PurchasePort` |
| **Anuncios recompensados** | Un SDK de anuncios con formato recompensado y su *plugin* | `RewardedAdPort` |
| **Consentimiento** | El formulario de la plataforma (el de la Unión Europea, la petición de seguimiento de iOS) a través de un *plugin* | `ConsentPort` |
| **Guardado en la nube** | iCloud / Google Play Games / un servidor propio, y una forma de identificar al jugador | `CloudSavePort` + `syncVerdict` |
| **Validación de recibos** | Un servidor que hable con Apple y Google (sin él, un recibo en el cliente se falsifica) | §3.1 |
| Informes de fallos, analítica | Un servicio (P3-7) — y cambiaría la declaración de privacidad | — |
| Háptica, pantalla de arranque, barra de estado | *Plugins* de Capacitor | `HapticsPort` |

### C · Pide una cuenta, un certificado o una decisión de quien publica

Ya listado con detalle en [PROMPT25-LOG §7.3](PROMPT25-LOG.md) y [PUBLISHING §5](PUBLISHING.md); aquí, solo lo que **cambia o se añade** al haber compras, anuncios y nube:

- **Apple:** cuenta del programa de desarrolladores; registro de la aplicación y de **cada producto** (el de quitar anuncios) en App Store Connect; contratos, bancos e impuestos para vender; la declaración de privacidad de la tienda (cambia si hay anuncios: identificadores y seguimiento); el cuestionario de cifrado; **un manifiesto de privacidad** (`PrivacyInfo.xcprivacy`) que declare los usos de las API que Apple exige justificar —el almacén de preferencias es una de ellas— y el de cada SDK que se añada (⛔ **a comprobar en el momento de integrar**, con lo que Apple exija ese día: no se afirma aquí el detalle).
- **Google:** cuenta de Play Console; el producto en la consola; el perfil de pagos; el formulario de seguridad de los datos (cambia con los anuncios); la clasificación de contenido; la política de familias **si la clasificación por edades incluye menores** (restringe qué anuncios y qué SDK se pueden usar); el identificador de publicidad y su declaración.
- **Las dos:** política de privacidad alojada (que diga lo que sea verdad el día de publicar: hoy, que no se envía ningún dato); texto del consentimiento; condiciones de reembolso; decisión de modelo (de pago, gratis con un pago único, con anuncios) y de precio.

### D · Pide hardware físico

Lo de [PROMPT25-LOG §7.2](PROMPT25-LOG.md) sigue en pie (rendimiento sostenido, batería, el pulgar sobre el cristal, muesca real, Safari de iOS real, Android real, mando físico, tabletas y plegables, mezcla en altavoces y auriculares). **Lo que este prompt añadió y solo un dispositivo puede decir:**

1. **Cuánta batería ahorra el modo de 30 fotogramas** (F2.4) y si la temperatura lo justifica como valor por defecto en un modelo concreto.
2. Si el **texto al 150 %** (F2.6) se lee mejor *y* cabe en un teléfono pequeño de verdad (la prueba mide que no se corta, no que se lea cómodamente).
3. Si el **aviso de sonido** (F2.5) aparece en el navegador de un iPhone con un mando (las reglas de activación de usuario cambian entre versiones).
4. Si el *interruptor de silencio* deja el sonido mudo con `audioSession = 'playback'`, y qué hace el contexto de audio al volver de una llamada (`interrupted` en iOS).
5. Con compras y anuncios (cuando existan): **todo** —el flujo de compra con las cuentas de prueba de cada tienda, la restauración tras reinstalar, un anuncio recompensado que se interrumpe (llamada, segundo plano, pérdida de red), y que el juego **vuelve** al mismo estado.

### E · Pide intervención humana

Decisiones, textos y juicio que no se pueden generar ni comprobar con una prueba: el **modelo de negocio y el precio**; las respuestas de los cuestionarios de edad y de privacidad; la **política de privacidad** y su alojamiento; el **icono y el arte de marca definitivos** y las capturas de cada tienda; los **textos de la ficha** en cada idioma; los **nombres de los créditos**; el **audio definitivo**; **personas jugando** (cuánto dura una partida real, dónde se pierden, si 6 golpes en un toldo es justo —F3.7—); una revisión de accesibilidad **con personas** que la necesiten; una **revisión legal** de anuncios y compras si hay menores o venta en la Unión Europea.

## 3. La arquitectura de lo que falta

### 3.0 Reglas que valen para todas las integraciones

1. **Puertos y adaptadores.** El juego depende de interfaces pequeñas (`src/platform/ports.ts`); la página web enlaza adaptadores **nulos** que dicen la verdad (`src/platform/unavailable.ts`: «aquí no hay tienda, ni anuncios, ni nube»); una cáscara nativa enlazará reales **desde un *chunk* propio** que solo se pide cuando existe `window.Capacitor`, como ya se hace con el guardado y *Atrás*. Un módulo que nada importa no entra en una compilación: los contratos **no cuestan un byte del arranque** (y una prueba de arquitectura impide que `platform/` dependa de otra cosa que `save/` o que alguien del juego lo importe antes de que haya un adaptador).
2. **Nada hace falta para jugar.** Cada puerto tiene su respuesta de «no disponible». Sin conexión, sin cuenta, con el consentimiento negado, con una tienda que no contesta: el juego sigue y no espera.
3. **Un fallo de la plataforma no es un fallo del juego:** una promesa rechazada se atrapa, se dice una vez y se sigue con lo que había.
4. **La tienda es la verdad de las compras; el juego guarda una caché.** Nada se concede por esperanza (solo `purchased`, o una respuesta *completa* de la tienda que lo nombre).
5. **Nada que envíe datos se añade sin una decisión visible:** la escena `privacy` (que hoy prueba que no sale ninguna petición) **tiene que cambiar a propósito** en el commit que añada un adaptador real.
6. **No se vende ventaja de juego.** Lo único que el diseño nombra es *quitar anuncios*; un anuncio recompensado ofrece algo que se elige y no interrumpe: ni en una pelea, ni sin que el jugador lo pida.

### 3.1 Compras, restaurar compras y quitar anuncios — `PurchasePort`, `Entitlements`

- **Un producto:** `remove_ads`, **no consumible** (se compra una vez y es de la cuenta). Añadir otro es un identificador en `ENTITLEMENT_IDS` y una entrada en las dos tiendas.
- **`PurchasePort`** (`products()`, `purchase(id)`, `owned()`, `restore()`, `onChange()`): el precio es **el texto de la tienda**, nunca calculado; `owned()` es una respuesta **completa** (lo que no nombra se ha reembolsado o revocado) o rechaza; `purchase` termina en `purchased`, `cancelled`, `pending` o `failed` y **solo la primera concede algo**.
- **`Entitlements`** (`src/platform/entitlements.ts`, 15 pruebas con una tienda **falsa que solo existe en las pruebas**): la caché de lo que la tienda dijo, en su propia clave (`troid.entitlements`, por `SafeStore`: copia, reparación, `.corrupt`), **fuera de la partida guardada** —exportar, importar, borrar o copiar una partida ni lleva una compra ni la pierde—; se lee al arrancar (así el juego lo sabe al instante y sin conexión) y se corrige en cuanto la tienda contesta. Sus reglas, todas probadas: una compra cancelada, pendiente o fallida no concede ni escribe nada; un `purchased` de *otro* producto no concede el pedido; **una respuesta completa reemplaza la caché (un reembolso quita) y una tienda que no contesta no cambia nada (un teléfono sin señal no pierde lo que tiene)**; un pago pendiente que la tienda aprueba después se concede solo (`onChange`); borrar los datos del jugador borra la caché, no la compra (la tienda la recuerda y «restaurar compras» la devuelve); una caché adulterada o dañada no rompe el juego.
- **Restaurar compras:** un control **siempre visible** en el menú cuando `available()` (Apple lo exige); llama a `restore()` y muestra lo que quedó.
- **Quitar anuncios:** en el menú, «Quitar anuncios — *precio de la tienda*» solo si hay tienda y aún no se posee; al poseerlo, `RewardedAdPort.ready()` sigue pudiendo decir que sí **a los anuncios recompensados que el jugador elija** (quitar anuncios quita lo que interrumpe, no lo que se pide), y nada que interrumpa se ha construido ni se construirá sin que esa compra lo apague.
- **Validación:** un recibo se valida en un **servidor** (Apple y Google ofrecen la API); sin servidor, el cliente confía en lo que el *plugin* diga de la tienda —aceptable para un producto de bajo valor como este, **y hay que decirlo así en la revisión**—. Si algún día hay un producto de más valor (contenido nuevo, una moneda), la validación en servidor deja de ser opcional.
- **Cómo se prueba una integración real** (por una persona, en dispositivo): cuentas de prueba de cada tienda (probadores de *sandbox* de Apple, probadores de licencia de Google), una compra, una cancelación, una compra con «preguntar para comprar», un reembolso, reinstalar y restaurar, otro dispositivo de la misma cuenta, sin conexión. El conjunto `tests/helpers/portContracts.ts` (`purchasePortContract`) es lo que **cualquier adaptador** debe cumplir en forma; no prueba una compra: eso es de la persona.

### 3.2 Anuncios recompensados — `RewardedAdPort`

- `ready(placement)` / `show(placement)` → `rewarded | dismissed | unavailable | failed`.
- **Cuándo se ofrece:** solo en `defeat` (la pantalla de derrota) y `shrine` (un descanso en un santuario): **momentos de pausa natural**, nunca en una pelea, nunca de forma automática. El juego no ofrece nada cuando `ready()` dice que no.
- **Qué se recompensa** es una **decisión de diseño que no está tomada** (una poción extra en el siguiente intento, un punto de vida al reaparecer…): lo que el contrato fija es que **no es una ventaja que no se pueda conseguir jugando** y que no toca la simulación determinista (se entrega como un cambio de estado de la partida, igual que cualquier objeto).
- **Durante el anuncio** el juego está en pausa y en silencio (el adaptador se lo pide a `app/`, que ya sabe pausar por `visibilitychange` y por el menú); al terminar —o al interrumpirse por una llamada, un cambio de aplicación o la pérdida de red— el juego **vuelve al mismo estado** y no queda sonido atascado. Es lo primero que hay que probar en un dispositivo (D.5).
- **Consentimiento:** un anuncio personalizado exige el consentimiento (3.3); sin él, el SDK debe poder mostrar uno no personalizado o ninguno.

### 3.3 Privacidad y consentimiento — `ConsentPort`

- `ConsentStatus`: `unknown | required | granted | denied | not-required`; dos usos: `ads-personalization` y `analytics`.
- **Hoy** (`noConsent`): todo es `not-required` —no se recoge nada, así que no hay nada que pedir—; es la verdad, y `privacy` (E2E) la prueba.
- **Con anuncios:** el formulario de la plataforma antes de la primera petición de anuncio (en la Unión Europea y el Reino Unido, el de consentimiento; en iOS, la petición de seguimiento, **solo si** el SDK usa el identificador de publicidad); el estado se guarda con `SafeStore` en su propia clave y **se puede cambiar después desde los ajustes** (`revoke`).
- **La pantalla de ajustes** (una nueva, «Privacidad y compras», solo con lo que exista): *Restaurar compras* · *Quitar anuncios* · *Cómo se usan los anuncios* (el estado y el botón para cambiarlo) · *Exportar mis datos* (ya existe: exportar partida) · *Borrar mis datos* (borra las partidas, la caché de compras, el consentimiento y la marca de sincronización; **no** el producto comprado, que es de la cuenta) · enlace a la política. Con la versión 8 de los ajustes (migración con archivo de oro, como todas) cuando haya algo que guardar.
- **Datos de menores:** si la clasificación por edades incluye menores, las políticas de familias de las dos tiendas limitan los anuncios y los SDK permitidos: **es una decisión previa a elegir un SDK**, no posterior.

### 3.4 Guardado y sincronización — `CloudSavePort`, `syncVerdict`

- La partida **local sigue siendo la copia con la que se juega**; la nube es una copia de seguridad que se sincroniza **en segundo plano** y nunca bloquea ni se espera (regla 2).
- **Qué se compara:** `savedAt` y `revision` (un contador que lleva el adaptador de la nube). **`syncVerdict(local, remoto, base)`** (`src/platform/syncVerdict.ts`, 5 pruebas, pura y escrita ya porque no necesita una nube): *igual* si se escribieron en el mismo instante o ninguna ha cambiado desde que coincidieron; *local* o *remota más nueva* si **solo un lado** se ha movido desde entonces (se pone al día sin preguntar); **`diverged` si se han movido los dos** (dos dispositivos jugaron la misma partida): **nadie elige por el jugador** —se muestran las dos con su hora, su sala y su tiempo de juego y el jugador decide—, y **la que no se elige se guarda como copia**, no se tira. **Un reloj más tardío nunca prueba que una partida sea la más nueva** cuando las dos han cambiado: los relojes de dos dispositivos no coinciden.
- **Un dispositivo nuevo** (una partida vacía junto a una de la nube) toma la de la nube; dos partidas jugadas sin haber sincronizado nunca son `diverged`.
- **La partida en la nube es el mismo texto versionado** que ya exporta e importa el juego: `parseProgress` lo lee, lo migra y lo repara, y rechaza uno de una versión **más nueva** que la que sabe (el que lo tiene en otro dispositivo con una versión posterior no pierde nada: se queda como está).
- **Identidad:** iCloud (clave-valor o documentos), Google Play Games (partidas guardadas) o un servidor propio con «Iniciar sesión con Apple» (que Apple exige si hay otros inicios de sesión de terceros) — **cada una es una cuenta y un servicio externos** (B y C). El juego no tiene cuentas propias y este documento no propone crearlas.
- **Lo que no se resuelve en un repositorio:** qué ocurre con el progreso **cuando el jugador borra la aplicación** (la nube lo guarda; el almacén local, no: [PROMPT25-LOG §7.2](PROMPT25-LOG.md)).

### 3.5 Háptica — `HapticsPort`

`impact('light' | 'medium' | 'heavy' | 'warning')` y `available()`. Se enlazaría a los eventos de la simulación que ya existen (golpe recibido y dado, aterrizaje, aviso de un ataque enemigo) **a través de un ajuste** («Vibración», apagado por quien lo pida) y **nunca** desde dentro de la simulación (el mismo límite que ya tienen el sonido y los efectos: reciben eventos, no deciden).

### 3.6 Qué datos tocan estos contratos

| Dato | Dónde viviría | Clave | Se exporta con la partida | Se borra con «Borrar mis datos» |
|---|---|---|---|---|
| La partida | `ProgressData` (sin cambios) | `troid.progress[.n]` | sí | sí |
| Los ajustes (con «Vibración», y los de privacidad si los hay) | `SettingsData` v8 | `troid.settings` | no | los de privacidad, sí |
| Lo que se posee (caché de la tienda) | `Entitlements` | `troid.entitlements` | **no** | la caché sí; la compra no |
| El consentimiento | un `SafeStore` propio | `troid.consent` | no | sí |
| La marca de sincronización (`base`) | un `SafeStore` propio | `troid.sync.<n>` | no | sí |

## 4. Lo que hay en el repositorio (F5)

| Qué | Dónde | Pruebas |
|---|---|---|
| Los puertos y sus tipos | `src/platform/ports.ts` | — (son tipos) |
| Los adaptadores nulos de la web | `src/platform/unavailable.ts` | `tests/unit/platform/ports.test.ts` (24) |
| La caché de compras y sus reglas | `src/platform/entitlements.ts` | `tests/unit/platform/entitlements.test.ts` (15, con `tests/helpers/fakeStore.ts`: **una tienda falsa, solo de pruebas**) |
| El veredicto de sincronización | `src/platform/syncVerdict.ts` | `ports.test.ts` |
| El conjunto que cualquier adaptador de compras debe cumplir | `tests/helpers/portContracts.ts` | lo pasan el adaptador nulo y la tienda falsa |
| Las reglas de capas | `tests/unit/architecture.test.ts`: `platform/` solo importa `save/`; nada del juego lo importa todavía | 2 |

**Nada de esto está enlazado al juego**: ningún módulo de `app/` importa `platform/`, así que no entra en ninguna compilación (se midió: el arranque en frío no cambió con este trabajo). Enlazarlo es la tarea de quien integre la primera tienda, y empieza por `app/` creando `Entitlements` con el adaptador que corresponda a `window.Capacitor`.

## 5. El orden de trabajo recomendado

1. **Decidir el modelo** (E): de pago, gratis con un pago único que desbloquea todo, o gratis con anuncios. **Todo lo de arriba depende de esta decisión**, y la más simple (de pago, sin compras ni anuncios) **no necesita ningún contrato de este documento**.
2. **Crear la cáscara y probar en dispositivos, sin monetización** (B, C, D): es lo que de verdad desbloquea publicar y lo que más información da (rendimiento, batería, controles, audio). Lista en [PUBLISHING §6.3](PUBLISHING.md).
3. **Si hay compras:** elegir el *plugin* (mantenido, con StoreKit 2 y Play Billing, con validación en servidor si el producto lo pide), escribir **un adaptador** de `PurchasePort` que pase `purchasePortContract`, enlazar `Entitlements` en `app/`, la pantalla «Privacidad y compras», y probar con las cuentas de prueba de cada tienda (3.1). La escena `privacy` cambia **a propósito**.
4. **Si hay anuncios:** primero el consentimiento y la política de familias (3.3), luego el SDK y el adaptador de `RewardedAdPort`, y **pruebas de interrupción en dispositivo** (3.2) antes de nada más.
5. **Si se quiere guardado en la nube:** la identidad primero (3.4), luego el adaptador de `CloudSavePort`, la pantalla que muestra dos copias en conflicto y la prueba con dos dispositivos.
6. **Háptica y el resto de la pulidura** (A): al final, con un dispositivo en la mano.

**Lo que este documento no afirma:** que alguna de estas integraciones funcione, que el juego esté listo para una tienda, ni que los números de este repositorio (fotogramas, memoria, batería) sean los de un teléfono. El estado real de producción está en el [plan de producción](PRODUCTION-PLAN.md).

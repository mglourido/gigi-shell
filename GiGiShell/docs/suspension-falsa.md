# Suspensión falsa

La suspensión real (S3) **rompe cosas**: una descarga a medias muere por timeout, una compilación
larga se congela con el reloj de pared corriendo, una sesión SSH se cae, un backup se queda a medias
y el dongle Bluetooth se reenumera al volver (ver la sección de BT en
`ags/modulos/ajustes-rapidos/CLAUDE.md`). Pero al dejar el equipo desatendido se quiere justo lo que
da: pantalla apagada, ventiladores callados, batería que no se evapora.

La **suspensión falsa** es el punto medio: apaga todo lo que se puede apagar **sin detener el
kernel**. La red sigue viva, los procesos siguen corriendo, el reloj no da un salto, y aun así el
escritorio queda tan quieto y tan barato como se pueda.

## Qué no es

- **No sustituye a la suspensión real ni se acerca a su consumo.** Un S3 baja a ~0,3 W; esto deja la
  CPU en idle con la red viva. Medido con RAPL en el sobremesa Intel (ventanas de 12 s, escritorio en
  reposo), el paquete de CPU está entre **17 y 22 W** con el perfil `performance` y baja a **~10 W**
  con `power-saver`: de ahí el efector de perfil de energía. Si no hay nada que proteger, suspender de
  verdad sigue siendo lo correcto.
- **No es un «modo ahorro más agresivo».** El modo ahorro reacciona a la batería y el usuario sigue
  delante; la suspensión falsa la pide el usuario y **asume que se va**.
- **No congela nada por su cuenta.** La lista de apps a congelar nace vacía y la escribe el usuario.

- **Configurable.**Tiene muchos ajustes de configuración para que se pueda exprimir el ahorro, pero esto requiere que el usuario le diga que hacer, en los ajustes.

## Cómo se usa

**Entrar**, siempre al instante:

- La función de la barra, junto a «Wake up» (`FUNCIONES_BARRA` en `modulos/barra/funciones/registro.ts`).
  Su chip enseña el tiempo que queda para suspender de verdad, o «sin suspender (Wake up)».
- `SUPER + SHIFT + D`, o `ags request toggle-suspension-falsa` desde un script. El menú de energía llama
  a la misma función sin pasar por el IPC.
- Cerrar la tapa del portátil, si Ajustes > Energía lo tiene como acción de la tapa.
- Desde el Wake up, con su opción «al vencer la inactividad, entrar en suspensión falsa».
- Sola, ante cualquier suspensión, si se activa el sustituto (ver «Sustituir la suspensión real»).

**Salir**: mover el ratón o pulsar una tecla enciende la pantalla, aparece hyprlock y desbloquear
dispara la salida. Además, `SUPER + SHIFT + D` sale directamente, también con hyprlock delante: es la
red de seguridad y no desbloquea la sesión. Con la opción de bloqueo apagada, la salida es solo el
atajo. Si hay un plazo (`sfSuspendMin`), al vencer sale y suspende de verdad.

**Qué hace al entrar**, en este orden, y el orden importa:

1. **Marcar el estado** (en RAM y en el fichero de estado): primero, para que ningún tick de
   mantenimiento corra durante los pasos siguientes.
2. **DPMS off** con `idle-action.sh dpms-off`.
3. **Bloquear**, si el ajuste está puesto (por defecto sí): `hayHyprlock() || hyprlock`.
4. **No molestar**, con la marca `autoOwned` para no pisar una elección manual.
5. **Suspensiones del shell**: los flags de `powerState.ts` se activan por OR con el estado de la
   suspensión falsa (cava, previsualización, mascota, píldora de Spotify, opacidad, sondeo de fondo).
6. **Ocultar las ventanas de AGS.**
7. **Retroiluminación del teclado y LEDs a 0.**
8. **Perfil TLP** y 9. **perfil de energía del sistema**, si el ajuste pide uno distinto de «no tocar».
10. **Congelar las apps de la lista**, lo último porque es lo único potencialmente destructivo.

La salida es la inversa. Regla: **restaurar solo lo que impusimos nosotros**; si el usuario tocó el
No molestar o el perfil TLP durante la suspensión falsa, manda lo suyo. El deshielo de las apps va
**primero** (una app congelada que recibe eventos antes de descongelarse llega con una cola de
basura). Al final se **reinicia hypridle** (`servicios/pantalla/reinicioHypridle.ts`): no repite un
`on-timeout` ya disparado y sin eso los contadores quedan vencidos.

**Apagar la pantalla es lo primero de la entrada**, no lo último: todo lo demás se ejecuta ya con el
sistema medio dormido.

## Ajustes

En **Ajustes > Energía** (`modulos/ajustes/energia/SeccionEnergia.tsx`). Se guardan junto a los del
modo ahorro, en `~/.config/power-save/config.json`, por el mismo escritor único de `powerState.ts`.
**No** van en `suspension-falsa.json`, que es estado vivo con guarda de pid. Regla heredada: todo lo
que se ve o puede perder datos nace apagado.

| Ajuste | Clave | Por defecto |
|---|---|---|
| Bloquear al entrar | `sfLock` | **sí** (es la puerta de salida) |
| No molestar mientras dure | `sfDnd` | sí |
| Silenciar audio de notificaciones | `sfMuteNotis` | sí |
| Silenciar alarmas, temporizador y cronómetro | `sfMuteReloj` | **no** |
| Apagar retroiluminación de teclado y LEDs | `sfLeds` | sí |
| Perfil TLP mientras dure | `sfTlp` | `"no-tocar"` |
| Perfil de energía del sistema (PPD) mientras dure | `sfPpd` | `"no-tocar"` |
| Apps a congelar | `sfFreezeApps` | **lista vacía** |
| Suspender de verdad tras N minutos (0 = nunca) | `sfSuspendMin` | 0 |
| **Usar la suspensión falsa en lugar de la real** | `sfSustituirReal` | **no** |
| Apagar Bluetooth | `sfBluetooth` | no |
| Silenciar audio del sistema | `sfMuteAudio` | no |

---

# Diseño: por qué es así

## Qué se reutiliza

Es un **orquestador, no un subsistema**: casi todo lo que hace ya estaba escrito. Antes de añadir
mecanismo nuevo, comprobar que no esté aquí.

- **Pantalla:** `idle-action.sh dpms-off`, que ya usa la tabla `{action='off'}` (ver «Trampas»).
- **Veto de la suspensión real:** el contrato de `wakeup.json` y `blocked()` en `idle-action.sh`.
- **Sondeo de fondo (updates, smartctl, unidades, clamscan):** `powerSaveFreeze` en
  `runtime-state.json`, que lee `hypr/scripts/lib/gaming-gate.sh`. La suspensión falsa es un motivo
  más: `powerSaveFreeze = backgroundJobsSuspended || suspensionFalsaActiva`.
- **Widgets del shell** (cava, previsualización, mascota, Spotify, opacidad): los flags de
  `servicios/energia/powerState.ts`.
- **TLP:** `servicios/energia/tlp.ts` → `/usr/local/bin/gigishell-tlp-apply` (helper root, sudoers fijo).
- **Sonido:** `decidirSonido()` en `modulos/notificaciones/sonido/decision.ts`, único punto por el que
  suena algo en todo el shell.
- **Punto de entrada scriptable:** `ags/puentes.ts`, igual que `toggle-bar` o `toggle-power-menu`.

### El lever más grande, y es gratis

Con **DPMS apagado el compositor deja de emitir frame callbacks** a ese output, y todo cliente Wayland
bien educado (Firefox, Discord, el propio AGS/GTK4) deja de pintar solo. No hay que parar el
renderizado de AGS a mano. Ocultar sus ventanas sigue mereciendo la pena, pero por los timers y los
wakeups de CPU, no por la GPU: no lo vendas como lo que apaga el renderizado.

⚠️ **Desmapear la ventana NO para los sondeos por sí solo.** GTK deja de dibujar, pero los
`GLib.timeout_add` de los widgets cuelgan del proceso, no de la ventana. Quien los gobierna es
`refrescar` de `estado/visibilidadBarra.ts`, y solo lo movían el hover y el auto-ocultado: con la barra
fija se quedaba en `true` y `Recursos.tsx` seguía leyendo `/proc/stat` cada 4 s con la pantalla
apagada. Por eso la suspensión falsa es la **primera rama de `checkVisibility()`** en `Barra.tsx`, la
única ruta que decide la visibilidad local de una salida. Primera y no última: cualquier rama de más
abajo puede llamar a `showNow()` y volver a encender `refrescar` sin un solo síntoma. Al salir no se
fuerza `true`: se vuelve a pasar por `checkVisibility()`.

## Estado en disco y estado en RAM

El lado bash (`idle-action.sh`, `gaming-gate.sh`) necesita saber si hay una suspensión falsa puesta.
Contrato, calcado del de `wakeup.json`, en `~/.config/gigishell/suspension-falsa.json`:

```json
{ "active": true, "until": 1756480000, "pid": 4231, "thenSuspend": false, "substitute": false }
```

- `until`: epoch **absoluto** en segundos, o `null` sin límite. Absoluto y no un contador, para que el
  lado bash lo resuelva contra el reloj de pared sin que nadie reescriba el fichero.
- `pid`: el de AGS. **Es una guarda, no información.** Sin ella, un AGS caído con la suspensión falsa
  puesta dejaría el mantenimiento congelado y la suspensión real vetada para siempre, sin UI donde
  apagarlo. Los pid se reciclan, así que el arranque del shell reescribe el fichero
  (`initSuspensionFalsa()`), como `initGamingState()` e `initWakeUp()`.
- `thenSuspend`: qué hacer al vencer `until`. `substitute`: ver «Sustituir la suspensión real».

**Fichero propio, no `runtime-state.json`.** Ese lo reescribe entero `gamingState.ts` en cada cambio y
dos escritores sobre el mismo JSON se pisan. La única clave que sí viaja allí es `powerSaveFreeze`.

**⚠️ No reusar `forcePowerSave`.** Es el interruptor manual guardado en `power-save/config.json`. La
suspensión falsa necesita su propio ciclo de vida y aplicar sus medidas aunque los ajustes de ahorro
estén apagados. Lo correcto es un estado **en RAM** que se OR-ea con `powerSaveActive` en los
computeds existentes: un crash devuelve el escritorio a su sitio. El residuo físico es la excepción:
el perfil TLP sobrevive al proceso (escribe `/etc/tlp.conf`), así que su efector apunta lo que impuso
y solo restaura eso. Ese apunte también vive en RAM: si AGS muere durante la suspensión falsa, al
arrancar solo se descongelan las apps y el resto (TLP incluido) se queda como se impuso.

## El veto de la suspensión real

Sin esto la función no sirve de nada: a los 20 min el listener de `hypridle.conf` dispara
`idle-action.sh suspend` y el equipo se suspende de verdad.

`blocked()` consulta `wakeup.json` **y** `suspension-falsa.json` con la misma rutina (helper
`alcance_vigente`: leer → `jq` con `now` → guarda de pid) y veta si cualquiera está vivo. No se
duplica el bloque, o la regla de fail-open acabaría escrita dos veces y divergiendo.

- **REGLA DE ORO — fail-open.** Sin fichero, sin `jq`, con JSON corrupto, con `until` vencido o con el
  pid muerto: **se ejecuta la acción**. Un fallo debe degradar a «la suspensión falsa no funciona»
  (visible y arreglable), nunca a «el PC no se suspende jamás» (silencioso y se come la batería).
- La caducidad se resuelve contra `now`.
- Veta `suspend`. **No veta `dpms-off` ni `lock`** (ya estamos apagados y bloqueados) y `dpms-on` no se
  veta nunca.

## Wake up y suspensión falsa

Son la misma familia (las dos vetan la suspensión real) y se tratan como un sistema:

1. **Entrada manual:** entra al instante, sin esperar a ninguna inactividad.
2. **Entrada delegada desde Wake up:** con su opción, cuando hypridle quiere suspender, en vez de
   tragarse la acción se **entra en suspensión falsa**. `idle-action.sh suspend` sigue vetando y AGS,
   que conoce la opción, decide entrar: el script no aprende reglas nuevas.
3. **El plazo de suspensión real queda suspendido mientras haya un Wake up vivo.** El Wake up promete
   que el equipo no se suspende, y un temporizador de otra función que lo suspendiera sería el fallo
   que existe para impedir. En la UI tiene que **verse**: el chip dice «sin suspender (Wake up)». Al
   apagarse el Wake up, el plazo se rearma desde ese instante (`until = now + N·60`), no recupera el
   tiempo transcurrido.

## Congelar apps

El primer instinto, `SIGSTOP` a un PID, está mal: los hijos se escapan y el árbol no se para
atómicamente. La primitiva correcta es el **freezer de cgroups**, porque las apps salen en scopes
propios (`app-discord-17743.scope`):

```sh
systemctl --user freeze app-discord-17743.scope
systemctl --user thaw   app-discord-17743.scope
```

La lista es un **allowlist explícito que nace vacío**, y no es prudencia decorativa:

- **Nunca congelar nada con red viva.** Un Firefox congelado cierra su ventana TCP y la descarga muere
  por timeout, que es el fallo que la función existe para evitar.
- **Nunca una slice entera.** Bajo `app.slice` conviven `xdg-desktop-portal-gtk`, `dconf.service` y el
  registry de a11y: congelarla es un deadlock del escritorio en cuanto algo pida un portal.
- **Nunca** AGS, Hyprland, `pipewire`/`wireplumber`, NetworkManager ni nada con un lock de D-Bus.
- **Nada por clase o heurística.** El usuario elige por nombre; equivocarse se paga en datos perdidos.

El scope lleva el PID en el nombre, así que la lista guarda el **nombre de app** y el scope se resuelve
al momento (`ags/servicios/energia/suspensionFalsa/scopesApps.ts`, una sola resolución que comparten UI y efector).

**Deshielo incondicional al arrancar el shell.** Un AGS que muere con apps congeladas las deja así
para siempre: el freezer es del cgroup, no del proceso que lo pidió, y la app «no responde» sin error
en ningún log.

## Cómo se sale: el punto que más fácil se rompe

Con la pantalla apagada **por nuestra mano**, el `on-resume` de `hypridle.conf` **no se dispara**:
hypridle solo lo emite para un timeout que disparó él. Si el deshielo cuelga de ese evento, la sesión
se queda congelada sin forma de volver, y con las ventanas de AGS ocultas no hay UI donde apagarlo.

La salida robusta es **hyprlock como puerta**: el ratón o una tecla enciende la pantalla
(`mouse_move_enables_dpms` y `key_press_enables_dpms` en `gigishell/ventanas.lua`; encender no
desbloquea ni sustituye el desbloqueo), aparece hyprlock y el desbloqueo dispara la salida.

El desbloqueo puede llegar con la entrada aún a medias (TLP puede hacerla esperar) y no se repite,
porque hyprlock ya no está: se apunta como pendiente y lo ejecuta la propia entrada al terminar.

**El atajo de escape tiene que ser `locked = true`:** con hyprlock delante, un bind normal no llega a
dispararse y la red de seguridad se caería justo en el escenario para el que existe. Va por el
envoltorio `bind()` de `gigishell/keybinds.lua`, nunca por `hl.bind` directo. El atajo **sale de la
suspensión falsa, no desbloquea**: restaura opacidad, No molestar, perfiles y apps; hyprlock sigue
pidiendo la contraseña.

## Salir a suspensión real

`thenSuspend` convierte el parche en **espera**: «suspensión falsa 40 min, luego suspender», con un
número de minutos y **0 = desactivado**. Al llegar el momento hay que **salir primero** de la
suspensión falsa (deshelar, restaurar perfiles, quitar el veto) y solo entonces `systemctl suspend`:
suspender con apps congeladas deja el freezer puesto al despertar.

**La cuenta atrás no puede ser un tick de un segundo:** con 40 min serían 2 400 despertares para
refrescar una cifra que nadie ve (barra desmapeada, paneles cerrados). `programarTick()` reprograma en
cada vuelta con la cadencia que la UI llega a enseñar: con más de 90 s, hasta el siguiente **múltiplo
de minuto** (`restante % 60`, no «60 s desde ahora», o la cifra saltaría a destiempo); por debajo, un
tick por segundo. El instante de disparo se recalcula cada vuelta contra `instanteSuspension`
(epoch absoluto), así que no acumula deriva.

## Alarmas, temporizador y No molestar

Un choque real que no se ve hasta leer `decidirSonido()`: las alarmas **no reproducen nada por su
cuenta**, emiten una notificación con hints de sonido y decide el subsistema de notificaciones, y ahí
**No molestar silencia el sonido** y una crítica **no** se salta el No molestar (deliberado). Con el DND
de la suspensión falsa, las alarmas no sonarían: un despertador mudo porque el equipo estaba en
suspensión falsa es el peor fallo posible de esta función, y es silencioso.

Resolución: el DND de la suspensión falsa entra como un motivo **propio**, `dndSuspensionFalsa`,
distinguible del manual. Sigue tapando los popups, pero el sonido lo gobiernan dos ajustes: silenciar
las notificaciones normales (por defecto sí) y silenciar las alertas del reloj (por defecto **no**: si
no, el ajuste no tendría nada que silenciar). El DND **manual** no cambia: si estaba puesto antes de
entrar, calla todo, alarmas incluidas. Las alarmas se distinguen por `x-gigishell-source` y los
temas `SONIDO_ALARMA` y `SONIDO_TEMPORIZADOR`; no se inventa un canal nuevo.

## El brillo no se toca

El diseño original lo bajaba a 0 al entrar. Se implementó, se probó y se retiró por dos motivos
independientes: **no ahorraba nada** (el paso 2 ya apagó el panel, y bajar el brillo de una pantalla
apagada no ahorra un vatio) y **se veía mal** (la salida la dispara el desbloqueo, pero cualquier tecla
enciende antes la pantalla, y en esa ventana el usuario se encontraba el panel al mínimo). Por DDC
dejaba además residuo físico en la firmware del monitor. Para reintentarlo habría que restaurar al
**encenderse la pantalla**, y no hay señal fiable de eso (mismo agujero que «Cómo se sale»). El aviso
está también en la cabecera de `brilloAhorro.ts`.

## Qué más se apaga

- **Retroiluminación del teclado y LEDs a 0**, el delator visual de que no está suspendido de verdad.
  `brightnessctl` **sin** `-c backlight` cae al primer dispositivo `leds` y enciende el LED de
  scroll-lock; aquí se quiere justo esa clase, así que el selector va explícito (`-d <dispositivo>`).
- **Bluetooth off**, opcional y apagado por defecto: es lo que hace la suspensión real, y el dongle RTL
  se reenumera igual al encender.
- **Silenciar el audio**, opcional y apagado por defecto: la música puede ser justo lo que se quiere
  dejar sonando.

## Perfiles de energía

**TLP:** el selector ofrece `no-tocar`, `ahorro` y `normal`. Con un modo explícito, `tlpAuto.ts` le da
prioridad temporal sobre el ahorro de batería. Al salir vuelve a evaluar el ahorro y restaura la
configuración anterior cuando ya no queda ningún motivo activo. Manda también
sobre una selección manual hecha durante el ahorro, y la devuelve al salir. Si la selección se hace con la
suspensión falsa ya puesta, se queda. La tarjeta depende de `tlpAvailable` (TLP, el
ayudante y una batería del sistema).

**El perfil de energía del sistema (PPD) es el efector que más vatios mueve.** En un sobremesa
`tlpAvailable` es falso, así que sin él la suspensión falsa se quedaba sin un solo control de energía de
CPU. Medido con RAPL (escritorio en reposo, ventanas de 12 s):

| Perfil PPD | Paquete de CPU |
|---|---|
| `performance` | 22,10 W / 17,40 W |
| `power-saver` | 9,97 W / 9,91 W |

Entre **7 y 12 W**, más que todo lo demás junto. Se diferencia de TLP en tres cosas:

- **No necesita root:** `powerprofilesctl` habla por D-Bus con un demonio que ya autoriza al usuario de
  la sesión. No hay helper en `/usr/local/bin`, ni regla en `sudoers.d`, ni paso en `install.sh`.
- **No deja residuo persistente:** PPD es estado vivo del demonio, así que el efector no lleva apunte en
  disco (eso se reserva a lo que se pierde para siempre, como el brillo por DDC).
- **Conviven en un portátil, y es correcto:** TLP gobierna periféricos, disco y radios; PPD, el EPP y el
  gobernador de la CPU. No se leen entre sí. Por eso el selector de TLP lleva «TLP» en el título.

`performance` **no se ofrece**: el ajuste existe para gastar menos. La comparación de `restaurar()`
(«¿sigue puesto el que puse yo?») cubre de golpe tres fallos sin una segunda bandera: el usuario lo
cambió a mano, el `set` falló al entrar (hay drivers que no publican `power-saver`), o algo tomó un
**hold** (`powerprofilesctl launch`, como hacen los juegos).

## Sustituir la suspensión real

`sfSustituirReal` cambia lo que hace **todo el sistema** al suspender. Es para equipos cuyo S3 no vuelve
bien (típico: drivers de la GPU), donde una suspensión que gasta más pero siempre despierta le gana a
una que a veces cuelga el equipo. Un interruptor que cubriera un solo camino sería peor que no tenerlo,
porque el usuario creería estar protegido. Cubre cuatro:

| Camino | Cómo se sustituye |
|---|---|
| Inactividad (`hypridle` → `idle-action.sh suspend`) | `sustituye_suspension()` veta y el aviso del veto hace que AGS entre en suspensión falsa |
| Menú de energía → «Suspender» | `solicitarSuspension()` (`servicios/energia/accionesSesion.ts`) decide entre la real y la falsa |
| Botón físico de encendido y tapa del portátil (`gigishell/boton-apagado.lua`, `gigishell/tapa.lua`) | `pedir-ags.sh suspend \|\| systemctl suspend`, que llega a la misma función por IPC; la tapa reutiliza las acciones del botón |
| El plazo de la propia suspensión falsa (`thenSuspend`) | deja de existir |

El menú y `ags request suspend` acaban en `solicitarSuspension()`, el **punto único** que conoce el ajuste: sin él, encender el
sustituto arreglaría la inactividad y dejaría el botón de encendido suspendiendo de verdad.

El `|| systemctl suspend` de reserva no es cosmético: sin AGS no hay quien haga una suspensión falsa y
la real es la degradación correcta. Es la misma REGLA DE ORO: `sustituye_suspension()` comprueba el pid
y, con AGS caído, deja pasar la suspensión real. Un equipo que no se suspende jamás es peor que un S3
que quizá no vuelva, porque aquello no se ve.

**`substitute` viaja aunque `active` sea `false`.** Es la única clave del fichero que se mira sin
suspensión falsa puesta: el ajuste dice «en este equipo la suspensión real no se usa», así que tiene que
vetar ya la primera inactividad del día. Por eso `suspensionFalsa.ts` se suscribe al ajuste y reescribe
el fichero al cambiarlo.

**Lo que el sustituto anula:**

- El plazo «suspender de verdad tras N minutos» **deja de existir**: cumplirlo dejaría colgado justo el
  equipo cuyo dueño lo encendió para evitarlo. En la UI el control se deshabilita y dice por qué, y
  `replanificarPlazo()` no arma el temporizador. `suspenderDeVerdad()` vuelve a comprobar el ajuste
  antes de llamar a `systemctl suspend`, porque puede encenderse después de armar el temporizador.
- La opción del Wake up «entrar en suspensión falsa al vencer» se vuelve redundante: la fila se
  deshabilita, pero el valor guardado no se toca, y al apagar el sustituto vuelve a mandar.
- El puente (`wakeUpSuspensionFalsa.ts`) convierte el veto en suspensión falsa si el sustituto está
  puesto **o** si hay un Wake up con su opción.

## Qué se descartó

- **Modo juego / `gamemode`:** hace lo contrario (sube el gobernador a `performance`). Lo aprovechable
  de la infraestructura de juegos es el **gate** (`gaming-gate.sh`), que ya congela el sondeo caro.
- **Apagar animaciones y blur por `hl.config`:** innecesario, sin frame callbacks no pinta nadie.
- **Apagar la Wi-Fi:** contradice el motivo de existir de la función.
- **`systemctl --user stop` de servicios:** parar no es congelar; un servicio parado pierde estado.
- **Un servicio propio de fondo:** no hay nada que parar que no pare ya el gate o ocultar las ventanas.

## Trampas

1. **`hl.dsp.dpms('off')` es un toggle silencioso:** el argumento tiene que ser una tabla. Ver
   [`../hypr/CLAUDE.md`](../hypr/CLAUDE.md), sección «El config es LUA». Usa `idle-action.sh`, que ya
   lo tiene bien, en vez de escribir el dispatcher otra vez.
2. **hyprlock no tiene guarda de instancia única:** lanzarlo con uno ya puesto arranca un segundo
   proceso. Se comprueba siempre antes, y **sin `pidof`**: `hayHyprlock()` recorre `/proc` en proceso
   (compara `comm`, no la línea de órdenes). Lanzar `pidof` era un fork bloqueando el bucle de GTK cada
   5 s, y sin `pidof` instalado se lanzaba un segundo hyprlock encima. Los 5 s del sondeo **no se
   estiran**: son la latencia con la que vuelve el escritorio por ese camino.
3. **Un bind sin `locked = true` no existe con hyprlock delante.**
4. **`jq '.clave // true'` trata un `false` literal como ausente** y siempre da `true`. Para booleanos,
   `if has("clave") then … else … end` (mismo tropiezo que en `battery-monitor.sh`, `temp-monitor.sh`
   y `gaming-gate.sh`).
5. **Una crítica no se salta el No molestar** (`decidirSonido`, deliberado): no basta con marcar la
   alarma como urgente.
6. **`claseCss` del menú de energía es la clave con la que se guarda en `preferences.json`:** elegirla
   bien a la primera, renombrarla obliga a migrar la preferencia.

## Dónde vive cada cosa

| Pieza | Fichero |
|---|---|
| Orquestador: estado, secuencias, plazo, puerta de salida | `ags/servicios/energia/suspensionFalsa.ts` |
| Contrato de los efectores y su orden (la salida lo recorre al revés) | `ags/servicios/energia/suspensionFalsa/efectores.ts` |
| Efectores | `suspensionFalsa/{dnd,leds,tlp,perfilEnergia,bluetooth,audio,congelarApps}.ts` |
| Los doce ajustes `sf*` (carga, persistencia) y el OR con las suspensiones del shell | `ags/servicios/energia/powerState.ts`; su forma y validación, `powerConfig.ts` |
| Puente «Wake up → suspensión falsa al vencer» | `ags/servicios/energia/wakeUpSuspensionFalsa.ts` |
| Veto, aviso del veto y sustituto | `hypr/scripts/idle-action.sh` (`alcance_vigente`, `sustituye_suspension`, `blocked`, `SIGNAL_VETO`) |
| «Suspender» del sistema con el sustituto aplicado | `solicitarSuspension()` en `servicios/energia/accionesSesion.ts`; la usan el menú de energía y `ags request suspend`, que llaman `boton-apagado.lua` y `tapa.lua` |
| Atajo `SUPER + SHIFT + D`, con `locked = true` | `hypr/gigishell/keybinds.lua` |
| UI: función de la barra y sus opciones | `ags/modulos/barra/funciones/{registro.ts,OpcionesSuspensionFalsa.tsx}` |
| UI: Ajustes > Energía | `ags/modulos/ajustes/energia/{SuspensionFalsa,AppsCongeladas}.tsx` |
| Sonido: el motivo distinguible del DND manual | `ags/modulos/notificaciones/sonido/decision.ts` |
| Punto de entrada scriptable | `ags/app.ts` → `ags request toggle-suspension-falsa` |

Estado en `~/.config/gigishell/`: `suspension-falsa.json` (estado vivo con guarda de pid, lo lee bash),
`idle-suspend-vetado` (epoch del último veto, lo lee el puente) y `wakeup-opciones.json` (la opción del
Wake up). Los ajustes van en `~/.config/power-save/config.json`.

## Cómo probar cada pieza

- **El veto:** entrar, bajar el timeout de suspensión a 60 s (`suspend.timeout` en
  `~/.config/gigishell/inactividad.json` + `hypr/scripts/hypridle.sh`) y esperar: **no** debe suspenderse.
  Repetir matando AGS: debe suspenderse (fail-open).
- **La salida con la pantalla apagada por nuestra mano** y sin que ningún listener de hypridle haya
  vencido: es el caso que rompe el diseño ingenuo. Con bloqueo, debe seguir pidiendo la contraseña y la
  suspensión falsa debe terminar al desbloquear.
- **El atajo de escape con hyprlock delante:** sin él la red de seguridad no existe.
- **Un crash de AGS a mitad:** `pkill ags` con todo puesto y mirar opacidad, DND, perfiles y apps
  congeladas; el arranque siguiente debe descongelarlas.
- **Una alarma programada para dentro de 2 min debe SONAR** con la suspensión falsa puesta y los ajustes
  por defecto. Es el fallo más caro de todos.
- **Wake up activo:** el plazo de suspensión real **no** salta, y al apagarlo empieza a contar desde ese
  momento.
- **Con el sustituto:** la inactividad, «Suspender», el botón físico y la tapa entran en suspensión
  falsa en vez de suspender, y el plazo aparece deshabilitado. Repetir matando AGS: los cuatro deben
  volver a suspender de verdad.
- **Una descarga larga sobrevive a un ciclo completo** de entrada y salida. Es el motivo de existir de la
  función y debería ser el primer test.

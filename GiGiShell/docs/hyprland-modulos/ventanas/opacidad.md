# Opacidad de las ventanas (`gigishell/ventanas.lua`)

`decoration:active_opacity`/`inactive_opacity` salen siempre de `valores_opacidad()` (misma cuenta al cargar
el config y en vivo). Los valores base viven en la tabla `aspecto` de `ventanas.lua` (`inactive_opacity` =
0.92: toda ventana sin foco va semitransparente). **Hay tres razones para cambiarlos**, que se componen:

## 1. Transparencia al perder el foco (Ajustes > Comportamiento)

`opacidadVentanasInactivas` en `preferences.json`, tres valores; solo toca la opacidad **inactiva**:

- `desactivado` → inactiva 1.0 en todas, también las que tienen regla propia.
- `predeterminado` → nada forzado: la global y las reglas tal cual.
- `activado` → inactiva = `aspecto.inactive_opacity` en todas, también kitty, VS Code y Firefox, cuyas reglas
  la dejan en 1.0.

«Forzar» contra una regla con `override` solo se puede desde otra regla, así que cada regla de opacidad se
registra con `regla_opacidad` (la usa `reglas.lua`) en **tres variantes, una por modo**, y solo la del modo
vigente está habilitada. `set_enabled` reaplica en vivo a las ventanas abiertas (medido en 0.57.0). Valor
ausente o desconocido → `predeterminado`. AGS cambia el modo con `GiGiShell.opacidad_inactivas(modo)` tras
guardar `preferences.json` (que es lo que relee un reload).

## 2. Modo ahorro (gemelo del ajuste «quitar la transparencia de los paneles»)

Aquel deja opacas las láminas de AGS; este las **ventanas**. Lo que se ahorra es del compositor: una
superficie con alfa < 1 obliga a Hyprland a componer lo que hay debajo en cada fotograma y la excluye de los
atajos de región opaca. Es de los pocos ajustes del ahorro que ahorran mientras el usuario mira algo.

- **La condición viene resuelta de AGS y aquí no se reevalúa**: `~/.config/gigishell/opacidad-ventanas.json`
  trae una clave, `forzada` (ahorro activo **y** ajuste encendido), con el mismo criterio que
  `powerSaveFreeze` ([juegos](../juegos/README.md)): rederivarlo obligaría a mirar `/sys/class/power_supply`,
  que lista la pila del ratón. Fichero ausente o corrupto → la opacidad de siempre.
- **Dos caminos, los dos necesarios**: `hyprctl eval "GiGiShell.opacidad_ahorro(<bool>)"` desde
  `ags/servicios/energia/opacidadVentanas.ts` en cada transición (en vivo) y leer el JSON al cargar el módulo
  (no hay señal de recarga que AGS pueda observar: sin esto un `hyprctl reload` repondría 0.92 a espaldas de
  AGS). El estado de arranque se lee **antes** del `hl.config` grande y se aplica dentro de él: sin instante
  con ventanas transparentes en la recarga.
- **AGS llama a la función del config**, no manda un `hl.config` con valores: el valor al que volver solo lo
  sabe `aspecto`, y copiarlo en TypeScript sería la desincronización silenciosa de siempre. La llamada es
  defensiva (`GiGiShell and GiGiShell.opacidad_ahorro and …`) porque `hyprctl eval` envuelve lo que le pasas
  en `return …;`: con el módulo sin cargar el error saldría por stdout con rc 0.
- **Sin apunte de recuperación**: no aparta ningún valor del usuario. Un AGS que muera con el ahorro puesto
  deja como mucho las ventanas opacas hasta el siguiente `hyprctl reload`.

## 3. Peticiones temporales: `opacidad_forzada(quien, activar)`

El ahorro y el menú de escritorios (`blur-suave.lua`, SUPER+Tab) piden opaco registrándose por nombre en
`forzadas`; las opacidades de `aspecto` solo vuelven cuando **no queda ninguno** (si el menú se cierra con el
ahorro activo, las ventanas siguen opacas). Con alguno activo las reglas van como `desactivado`, para que
ninguna `override` deje una ventana transparente, y **gana al ajuste del usuario** (son temporales). Un
reload recarga el módulo con `forzadas` vacía: solo se siembra el ahorro (tiene fichero); un menú abierto
durante el reload pierde su petición.

# SUPER + tecla sin atajo no debe escribirse (`gigishell/nop-binds.lua`)

Con SUPER pulsado, una tecla que no forma atajo llegaba a la aplicación (`SUPER+C` escribía una `c`), al
revés que en Windows. El módulo registra un no-op por cada combinación libre.

**La API Lua no ofrece un filtro global que consuma solo las combinaciones sin atajo** (comprobado en
0.56.2; revísalo si el compositor lo añade). `hl.bind("catchall", …)` se rechaza fuera de un submap y
`HL.BindOptions` no tiene comodín. Se enumera una combinación por tecla (letras, dígitos, puntuación,
F1–F12, teclado numérico, navegación y edición) para `SUPER`, `SUPER SHIFT`, `SUPER CTRL` y `SUPER ALT`.

**La alternativa por eventos no sirve**: `hl.on("input.keyboard.key")` recibe la tecla antes de resolver los
binds pero solo observa; el puente Lua descarta el resultado del callback y no expone el `SCallbackInfo`
cancelable, así que devolver `true`/`false` no bloquea nada (`LuaEventHandler.cpp`,
`LuaBindingsToplevel.cpp`). Un submap con `catchall` exigiría coordinar entrada/salida, modificadores y atajos
reales, y un bind con `ignore_mods` + `auto_consuming` llevaría trabajo Lua a cada pulsación. Se mantienen los
binds explícitos para conservar la resolución nativa, los inhibidores y el bloqueo de sesión. Quitar la
enumeración requiere soporte del compositor o un plugin nativo.

- **La lista de «lo que ya es atajo» no hay que descubrirla**: el envoltorio `bind()` de `keybinds.lua`
  anota cada combinación (normalizada: mods ordenados y en mayúsculas, así `"SUPER SHIFT + E"` y
  `"shift+super+e"` casan) en la tabla `usados`, que `nop-binds` consulta. **Todo atajo nuevo debe pasar por
  `bind()`**: saltárselo no da error y deja esa combinación con dos binds (el tuyo y un sordo de más).
- **El no-op es `hl.dsp.no_op()`**, creado una vez por carga y compartido (evita un `HL.Dispatcher` por
  combinación). Es inerte siempre, no solo mientras no exista un submap.
- **Orion lee solo los atajos reales de `keybinds.lua`**: el bloqueo usa `hl.bind` directamente y no mete
  filas sin función en la sección Atajos.
- **Va el último de la carga** (necesita `usados` completa) y se recalcula en cada carga del config: nada
  que regenerar ni que se desincronice.
- **Ajuste**: `absorberSuperSinAtajo` en `preferences.json` (Ajustes > Personalización > Ventanas y
  escritorios), **ausente = activado** (se comprueba `== false`: un `nil` tiene que activar). Se aplica en
  caliente: AGS escribe la preferencia (síncrono) y dispara `hyprctl reload`. Desactivado, los sordos no se
  registran.

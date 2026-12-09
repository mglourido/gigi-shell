# Salir de suspensión: `dpms` es un toggle disfrazado de `on`

**Síntoma:** al volver de suspensión la pantalla se encendía y, entre 0,1 s y 16 s después, volvía a
ponerse negra. Ni ratón ni teclas la recuperaban; solo **cambiar de workspace**. A veces solo un
parpadeo de ~200 ms, y a veces nada: intermitente.

**Causa: `hl.dsp.dpms('on')` es un toggle.** El argumento tiene que ser una **tabla**
(`hl.dsp.dpms({ action = 'on' })`). Con un string, `tableToggleAction()` sale por su primera línea
(`if (!lua_istable(...)) return TOGGLE_ACTION_TOGGLE`), no lee el `'on'` y `hyprctl` responde `ok`. El
`on-resume` y el `after_sleep_cmd`, cuyo único trabajo era encender, apagaban la pantalla siempre que
ya estuviera encendida (al despertar suele estarlo: la enciende antes el restore de sesión). Aplica a
todo `eTogglableAction` (ver [`hypr/CLAUDE.md`](../../../hypr/CLAUDE.md)).

**Por qué quedaba pegada en negro:** dos pestillos mentían.

- `Actions::dpms(ENABLE)` deja `m_dpmsStateOn = true`, y `InputManager` solo enciende la pantalla al
  teclear con `!m_dpmsStateOn`: el teclado dejaba de despertarla.
- `CMonitor::setDPMS()` sale con `if (m_dpmsStatus == on) return;`: un `dpms on` posterior no repite
  el commit del output.

Solo forzar un commit nuevo (cambiar de workspace) la recuperaba. La intermitencia era el número de
toggles que caían en cada despertar: par → encendida, impar → negra.

## Dónde vive el comando

Las llaves de la tabla viven en `idle-action.sh` (`dpms_on()` / `dpms_off()`), no en `hypridle.conf`:
`after_sleep_cmd` y el `on-resume` del listener de dpms llaman a `idle-action.sh dpms-on`, que es la
única acción que no consulta a Wake up (encender no se veta nunca). Un `| grep -q "^ok" || …` de
repliegue no serviría: el toggle devuelve `ok` incluso haciendo lo contrario.

**Regla que sale de aquí:** «mira el stdout (`ok`), no el rc» no detecta este fallo (rc 0, `ok`,
acción invertida). Si un dispatcher conmutable no hace lo que dice, comprueba primero que le pasas una
tabla.

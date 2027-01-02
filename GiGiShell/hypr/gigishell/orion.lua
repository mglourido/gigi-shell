-- gigishell/orion.lua — GiGiShell.toggle_orion(), el atajo del launcher Orion
-- (SUPER + ALT + SPACE, bind en gigishell/keybinds.lua).
--
-- `orion` de preferences.json se lee EN VIVO en cada pulsación (util.leer_json, NO
-- util.prefs(), que cachea por ejecución del config): así apagar Orion en Ajustes
-- surte efecto sin reload. Con Orion desactivado no se pide nada, porque no hay
-- ninguna ventana registrada en AGS. Ausente = ACTIVADO (máquina sin
-- preferences.json), de ahí el `== false` explícito.

local util = require("gigishell.util")

local RUTA_PREFS = util.CONFIG_USUARIO .. "/gigishell/preferences.json"

-- Fuera del callback del bind (tiene 100 ms): un `ags request` ahí dentro lo
-- bloquearía. pedir-ags.sh corta la espera si AGS no contesta.
local CMD = util.script_hypr("pedir-ags.sh") .. " toggle-orion >/dev/null"

function GiGiShell.toggle_orion()
  local ok = pcall(function()
    local prefs = util.leer_json(RUTA_PREFS)
    if type(prefs) == "table" and prefs.orion == false then return end
    hl.exec_cmd(CMD)
  end)
  -- Fail-open hacia "el atajo funciona": si la lectura del JSON falla por lo
  -- que sea, se manda el toggle igual. El peor caso es abrir un panel con la
  -- función apagada; el contrario sería un atajo muerto sin ningún aviso.
  if not ok then hl.exec_cmd(CMD) end
end

return {}

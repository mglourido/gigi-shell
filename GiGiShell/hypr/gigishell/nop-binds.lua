-- Consume combinaciones SUPER sin atajo mediante binds no-op. Se carga al final,
-- tras registrar los atajos reales; límites y preferencias: docs/hyprland-modulos/ventanas/nop-binds.md.

local util = require("gigishell.util")

-- Ausente = activado; solo el booleano false desactiva la preferencia.
if util.prefs().absorberSuperSinAtajo == false then
  return
end

-- Reutiliza la tabla registrada por keybinds.lua; no mantengas una copia.
local kb = require("gigishell.keybinds")
local usados, normalizar = kb.usados, kb.normalizar

-- Teclas que producen un carácter (o que no hacen nada útil sueltas con
-- SUPER). No se tocan las de multimedia/XF86 ni las del ratón.
local TECLAS = {
  "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M",
  "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z",
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
  "minus", "equal", "bracketleft", "bracketright", "semicolon", "apostrophe",
  "grave", "backslash", "comma", "period", "slash", "less",
  "space", "Tab", "Return", "BackSpace", "Delete", "Insert", "Escape",
  "Home", "End", "Page_Up", "Page_Down",
  "Up", "Down", "Left", "Right",
  "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
  "KP_0", "KP_1", "KP_2", "KP_3", "KP_4", "KP_5", "KP_6", "KP_7", "KP_8", "KP_9",
  "KP_Add", "KP_Subtract", "KP_Multiply", "KP_Divide", "KP_Decimal", "KP_Enter",
}

local MODIFICADORES = { "SUPER", "SUPER + SHIFT", "SUPER + CTRL", "SUPER + ALT" }

-- El dispatcher no guarda estado: todos los binds pueden compartirlo. Crearlo
-- dentro del bucle generaba un userdata HL.Dispatcher temporal por combinación.
local sin_accion = hl.dsp.no_op()

for _, mods in ipairs(MODIFICADORES) do
  for _, tecla in ipairs(TECLAS) do
    local combo = mods .. " + " .. tecla
    if not usados[normalizar(combo)] then
      -- hl.bind directo A PROPÓSITO: los sordos no deben apuntarse en
      -- `usados` (no son atajos) ni pisarse a sí mismos.
      hl.bind(combo, sin_accion)
    end
  end
end

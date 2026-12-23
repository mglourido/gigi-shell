-- gigishell/avisos-steam.lua — que los avisos de Steam («X está jugando a…») no
-- se acumulen. Issues #388 y #389; el porqué, en
-- docs/hyprland-modulos/ventanas/avisos-steam.md.
--
--   · Clic central sobre un aviso: se cierra y no sale otro en SILENCIO_MS.
--   · Como mucho MAXIMO a la vez; los que lleguen de más se pierden.
--   · Con dos a la vista, al primero le quedan RELEVO_MS.
--
-- Un aviso bloqueado se cierra en cuanto abre, y además nace en un
-- escritorio especial que nadie muestra: el cierre es una petición que Steam
-- atiende cuando quiere, y sin la regla se vería un destello.
local util = require("gigishell.util")

local SILENCIO_MS = 10000
local RELEVO_MS   = 3000
local MAXIMO      = 2
local TITULO      = "^notificationtoasts_"

-- Avisos a la vista, del más antiguo al más nuevo. Tras un `hyprctl reload`
-- empieza vacía: los que hubiera abiertos duran segundos y se van solos.
local avisos   = {}
local silencio = nil   -- timer del silencio tras el clic central
local relevo   = nil   -- timer que cierra el primero cuando hay dos

-- `workspace` y no `move` ni `opacity`: `move` se recorta al monitor y `opacity`
-- ocultaría también los avisos que ya se ven.
local regla_ocultar = hl.window_rule({
  name      = "steam-avisos-bloqueados",
  match     = { class = "steam", title = TITULO .. ".*" },
  workspace = "special:avisos-steam silent",
})

local function bloqueado()
  return silencio ~= nil or #avisos >= MAXIMO
end

local function actualizar_regla()
  regla_ocultar:set_enabled(bloqueado())
end

local function cancelar(timer)
  if timer then timer:set_enabled(false) end
end

local function cerrar(address)
  hl.dispatch(hl.dsp.window.close({ window = "address:" .. address }))
end

local function protegido(fn)
  return function(...)
    local ok, err = pcall(fn, ...)
    if not ok then util.notificar("avisos-steam: " .. tostring(err):sub(1, 200)) end
  end
end

--- Deja de contar un aviso. Se vaya el primero o el segundo, ya no hay pareja y
--- el relevo pendiente sobra.
local function olvidar(address)
  for i, a in ipairs(avisos) do
    if a == address then
      table.remove(avisos, i)
      cancelar(relevo)
      relevo = nil
      actualizar_regla()
      return
    end
  end
end

local function silenciar()
  cancelar(silencio)
  silencio = hl.timer(protegido(function()
    silencio = nil
    actualizar_regla()
  end), { timeout = SILENCIO_MS, type = "oneshot" })
  actualizar_regla()
end

hl.on("window.open", protegido(function(ventana)
  if not ventana or ventana.class ~= "steam" or not (ventana.title or ""):find(TITULO) then return end

  if bloqueado() then
    cerrar(ventana.address)
    return
  end

  avisos[#avisos + 1] = ventana.address
  if #avisos == MAXIMO then
    local primero = avisos[1]
    relevo = hl.timer(protegido(function()
      relevo = nil
      cerrar(primero)
    end), { timeout = RELEVO_MS, type = "oneshot" })
  end
  actualizar_regla()
end))

hl.on("window.close", protegido(function(ventana)
  if ventana then olvidar(ventana.address) end
end))

--- Clic central (gigishell/keybinds.lua). El bind no consume el clic, así que
--- fuera de un aviso todo sigue igual.
GiGiShell.cerrar_aviso_steam = protegido(function()
  if #avisos == 0 then return end
  local cursor = hl.get_cursor_pos()
  if not cursor then return end
  -- Del más nuevo al más antiguo: si se solapan, el nuevo está encima.
  for i = #avisos, 1, -1 do
    local w = hl.get_window("address:" .. avisos[i])
    if w and w.workspace and w.workspace.visible
        and cursor.x >= w.at.x and cursor.x < w.at.x + w.size.x
        and cursor.y >= w.at.y and cursor.y < w.at.y + w.size.y then
      silenciar()
      cerrar(avisos[i])
      return
    end
  end
end)

actualizar_regla()

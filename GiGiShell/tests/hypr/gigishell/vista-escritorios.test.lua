-- El submap de SUPER+Tab: soltar SUPER siempre devuelve el teclado, con o sin AGS.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo()
  local m = T.nuevo()
  m.cargar("vista-escritorios")
  return m
end

--- El bind de `teclas` (dentro del submap).
local function pulsar(m, teclas)
  for _, b in ipairs(m.binds) do
    if b.teclas == teclas then return b.accion() end
  end
  error("sin bind " .. teclas)
end

local function avisos_ags(m)
  local r = {}
  for _, o in ipairs(m.ordenes) do r[#r + 1] = o:match("vista%-escritorios%-(.+)$") end
  return r
end

T.caso("abrir entra en el submap y soltar SUPER sale y avisa una vez", function()
  for _, tecla in ipairs({ "Super_L", "Super_R" }) do
    local m = mundo()
    GiGiShell.vista_escritorios_abrir()
    T.igual(m.submap, "vista-escritorios")
    pulsar(m, tecla)
    pulsar(m, tecla)
    T.igual(m.submap, "")
    T.igual(avisos_ags(m), { "tab", "soltar-super" })
  end
end)

T.caso("SUPER soltado antes que Tab se detecta al soltar Tab", function()
  local m = mundo()
  GiGiShell.vista_escritorios_abrir()
  m.teclas.Super_L = true
  pulsar(m, "Tab")
  T.igual(m.submap, "vista-escritorios")
  m.teclas.Super_L = false
  pulsar(m, "Tab")
  T.igual(m.submap, "")
  T.igual(avisos_ags(m), { "tab", "soltar-tab", "soltar-tab", "soltar-super" })
end)

T.caso("los soltados universales no hacen nada fuera del submap y no se tragan la tecla", function()
  local m = mundo()
  for _, tecla in ipairs({ "Tab", "Super_L", "Super_R" }) do pulsar(m, tecla) end
  T.igual({ m.ordenes, m.despachos }, { {}, {} })
  for _, b in ipairs(m.binds) do
    if b.opciones.submap_universal then
      T.igual({ b.opciones.release, b.opciones.non_consuming }, { true, true }, b.teclas)
    end
  end
end)

T.fin()

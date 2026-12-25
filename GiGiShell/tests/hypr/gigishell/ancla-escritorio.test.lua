-- El escritorio ancla: SUPER+SHIFT+S lo marca, SUPER+S va y vuelve.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function mundo()
  local m = T.nuevo()
  m.cargar("ancla-escritorio")
  return m
end

local function saltar(m, desde)
  m.activo = desde or m.activo
  GiGiShell.saltar_ancla()
  return m.activo
end

T.caso("el vaivén vuelve al sitio del último salto", function()
  local m = mundo()
  m.activo = 1
  GiGiShell.anclar_escritorio()
  T.igual(saltar(m, 3), 1)
  T.igual(saltar(m), 3)
  T.igual(saltar(m), 1)
  T.igual(saltar(m, 2), 1, "desde otro sitio se apunta ese")
  T.igual(saltar(m), 2)
end)

T.caso("sin ancla la primera pulsación ancla; sin sitio de vuelta no salta", function()
  local m = mundo()
  m.activo = 4
  T.igual(saltar(m), 4)
  T.igual(saltar(m), 4)
  T.igual(m.despachos, {})
  T.igual(saltar(m, 6), 4)
end)

T.caso("repetir desancla, y re-anclar olvida la vuelta anterior", function()
  local m = mundo()
  m.activo = 1
  GiGiShell.anclar_escritorio()
  saltar(m, 3)
  GiGiShell.anclar_escritorio()
  T.igual(saltar(m, 5), 5, "desanclado: pulsar ancla el 5")
  T.igual(saltar(m, 2), 5)
  m.activo = 2
  GiGiShell.anclar_escritorio()
  T.igual(saltar(m), 2, "la vuelta del ancla vieja no vale")
end)

T.caso("un fichero de estado corrupto o un escritorio especial no mueven al usuario", function()
  for _, texto in ipairs({ "", "3", "basura", "-5 -2", "0 7" }) do
    local m = mundo()
    m.escribir("run/gigishell-ancla-escritorio", texto)
    m.activo = 2
    GiGiShell.saltar_ancla()
    T.igual(m.despachos, {}, texto)
  end
  local m = mundo()
  m.activo = -99
  GiGiShell.anclar_escritorio()
  GiGiShell.saltar_ancla()
  T.igual(m.despachos, {})
  T.igual(m.avisos, {})
end)

T.fin()

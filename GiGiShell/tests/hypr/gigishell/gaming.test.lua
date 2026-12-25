-- VRR y tearing salen de display.json en cada recarga; cualquier valor raro los apaga.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

local function cargar(json)
  local m = T.nuevo()
  if json then m.gigi("display.json", json) end
  m.cargar("gaming")
  return { m.opciones["misc.vrr"], m.opciones["general.allow_tearing"] }
end

T.caso("lo guardado se respeta", function()
  for vrr = 0, 3 do
    T.igual(cargar('{"global":{"vrrMode":' .. vrr .. ',"allowTearing":true}}'), { vrr, true })
  end
end)

T.caso("ausente, corrupto o fuera de rango = apagado", function()
  for _, json in ipairs({ false, "{", "{}", '{"global":5}', '{"global":{"vrrMode":-1}}',
      '{"global":{"vrrMode":4}}', '{"global":{"vrrMode":1.5}}',
      '{"global":{"vrrMode":"1","allowTearing":"true"}}' }) do
    T.igual(cargar(json or nil), { 0, false }, tostring(json))
  end
end)

T.fin()

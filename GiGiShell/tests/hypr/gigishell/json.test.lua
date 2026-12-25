-- El único decodificador JSON del config: todo lo que escribe AGS pasa por aquí.
local T = dofile((arg[0]:match("^(.*)/") or ".") .. "/_hl.lua")

T.caso("objetos, listas, escapes, \\u con par sustituto y números", function()
  local m = T.nuevo()
  local d = m.cargar("json").decode
  T.igual(d(' { "a" : [1, -2.5, 1e3, true, false] , "b": {} , "c": [] } '),
    { a = { 1, -2.5, 1000, true, false }, b = {}, c = {} })
  T.igual(d([["l\n\t\"\\\/ \u00f1 \ud83d\ude00"]]), "l\n\t\"\\/ ñ 😀")
  -- Los nombres de monitor y de app traen UTF-8 tal cual.
  T.igual(d('{"Señal 4K · ñ":1}'), { ["Señal 4K · ñ"] = 1 })
  T.igual(d('{"a":null,"b":1}'), { b = 1 }, "null se omite")
end)

T.caso("la entrada rota lanza siempre (nunca devuelve algo a medias ni se cuelga)", function()
  local m = T.nuevo()
  local d = m.cargar("json").decode
  for _, malo in ipairs({ "", " ", "{", "[1,", "[1,]", '{"a":1,}', '{"a" 1}', '{a:1}', '[1 2]', '{"a":1 "b":2}', '"abc', '"\\x"',
                          '"\\u12"', "-", "tru", "{}x", "\0\0\0", '{"a":1', string.rep("[", 100000) }) do
    T.igual(pcall(d, malo), false, "debía rechazar " .. malo:sub(1, 20))
  end
end)

T.fin()

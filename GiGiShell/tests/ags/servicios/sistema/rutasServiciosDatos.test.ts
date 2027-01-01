import test from "node:test"
import assert from "node:assert/strict"
import {
  SERVICIOS_RUTA, directoriosPorDefecto, interpretarRutas, normalizarRuta,
} from "../../../../ags/servicios/sistema/rutasServiciosDatos.ts"

test("los servicios son los del instalador y en su orden", () => {
  assert.deepEqual([...SERVICIOS_RUTA], ["kde", "mime", "udev", "modulos", "logind", "sddm", "sudoers"])
})

test("normaliza una ruta absoluta y rechaza lo demás", () => {
  assert.equal(normalizarRuta("  /etc/mi ruta/ "), "/etc/mi ruta")
  assert.equal(normalizarRuta("/opt/año's \"x\""), "/opt/año's \"x\"")
  assert.equal(normalizarRuta("/"), "/")
  assert.equal(normalizarRuta("   "), "")
  for (const mala of ["etc/x", "~/x", "/a\nb"]) assert.equal(normalizarRuta(mala), null)
})

test("del JSON solo cuenta lo válido; lo que no es un objeto lanza", () => {
  assert.deepEqual(interpretarRutas('{"sddm":"/a/","udev":3,"otro":"/x","kde":"rel","mime":""}'), { sddm: "/a" })
  for (const roto of ["{", "[]", "null"]) assert.throws(() => interpretarRutas(roto))
})

test("los directorios de la detección son los del instalador", () => {
  assert.deepEqual(directoriosPorDefecto("udev", []),
    ["/etc/udev/rules.d", "/run/udev/rules.d", "/usr/local/lib/udev/rules.d", "/usr/lib/udev/rules.d"])
  assert.equal(directoriosPorDefecto("modulos", [])[0], "/etc/modules-load.d")
  assert.equal(directoriosPorDefecto("logind", [])[0], "/etc/systemd/logind.conf.d")
  assert.deepEqual(directoriosPorDefecto("kde", ["/etc/xdg"]), ["/etc/xdg"])
  assert.deepEqual(directoriosPorDefecto("sddm", []), ["/etc/sddm.conf.d"])
})

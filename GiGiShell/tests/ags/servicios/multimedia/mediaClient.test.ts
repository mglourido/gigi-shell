// Qué ventana de Hyprland es la del reproductor (para enfocarla).
import { test } from "node:test"
import assert from "node:assert/strict"
import { findMediaClient } from "../../../../ags/servicios/multimedia/mediaClient.ts"

const ventana = (address: string, clase: string, pid = 0, title = "") => ({ address, class: clase, pid, title })

test("casa por entry, identidad o bus, también con clase en formato de dominio", () => {
  const v = [ventana("1", "kitty"), ventana("2", "org.mozilla.firefox")]
  assert.equal(findMediaClient({ entry: "firefox.desktop" }, v)?.address, "2")
  assert.equal(findMediaClient({ bus_name: "org.mpris.MediaPlayer2.firefox.instance_1_85" }, v)?.address, "2")
})

test("con varias ventanas gana la del PID y, si no, la que lleva el título", () => {
  const v = [ventana("1", "brave-browser", 10, "Correo"), ventana("2", "brave-browser", 20, "Mi canción - Brave")]
  assert.equal(findMediaClient({ entry: "brave-browser", title: "Mi canción" }, v)?.address, "2")
  assert.equal(findMediaClient({
    entry: "brave-browser", title: "Mi canción", bus_name: "org.mpris.MediaPlayer2.brave.instance10",
  }, [ventana("1", "brave-browser", 10), ventana("2", "brave-browser", 20)])?.address, "1")
})

test("sin coincidencia, sin dirección o sin reproductor no devuelve nada", () => {
  assert.equal(findMediaClient({ entry: "spotify" }, [ventana("1", "kitty"), ventana("", "spotify")]), null)
  assert.equal(findMediaClient({}, [ventana("1", "")]), null)
  assert.equal(findMediaClient(null, [ventana("1", "spotify")]), null)
  assert.equal(findMediaClient({ entry: "spotify" }, undefined), null)
})

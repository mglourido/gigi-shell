import { Gtk, Gdk } from "ags/gtk4"

function focusSearchAndType(entry: Gtk.Entry, char: string) {
  entry.text = entry.text + char
  entry.set_position(-1)
  entry.grab_focus()
}

function isTextInputWidget(widget: Gtk.Widget | null) {
  if (!widget) return false
  const editable = widget as any
  return widget instanceof Gtk.Entry
    || (typeof editable.get_text === "function" && typeof editable.set_text === "function")
}

export function handleSearchSectionKey(controller: Gtk.EventControllerKey, entry: Gtk.Entry, keyval: number, state: Gdk.ModifierType) {
  const widget = controller.get_widget()
  const root = widget?.get_root() as any
  const focus = root?.get_focus?.() as Gtk.Widget | null
  if (isTextInputWidget(focus)) return false

  const s = state as unknown as number
  const CTRL = 4, ALT = 8, SUPER = 0x4000000
  if ((s & CTRL) || (s & ALT) || (s & SUPER)) return false

  if (keyval === Gdk.KEY_BackSpace) {
    entry.text = entry.text.slice(0, -1)
    entry.set_position(-1)
    entry.grab_focus()
    return true
  }

  const cp = Gdk.keyval_to_unicode(keyval)
  if (cp < 0x20) return false

  focusSearchAndType(entry, String.fromCodePoint(cp))
  return true
}

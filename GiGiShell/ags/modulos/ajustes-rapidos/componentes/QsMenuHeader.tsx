import { Gtk } from "ags/gtk4"

export default function QsMenuHeader({ title, onBack, titleHexpand = true, children }: {
  title: any, onBack: () => void, titleHexpand?: boolean, children?: any
}) {
  return (
    <box spacing={6} cssClasses={["qs-wifi-header"]} valign={Gtk.Align.CENTER}>
      <button cssClasses={["qs-icon-btn"]} onClicked={onBack}><label label="󰅁" /></button>
      <label cssClasses={["qs-section-label"]} label={title} hexpand={titleHexpand} halign={Gtk.Align.START} />
      {children}
    </box>
  )
}

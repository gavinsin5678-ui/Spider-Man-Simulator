// A piece of the page that stays in reach while paused, such as the city's
// name. The modal dialog leaves the rest of the page inert under its
// backdrop, so keep(node, back) holds the piece in the dialog while that is
// open, above the backdrop and after the card in the focus order; place(),
// called as the dialog opens and closes, puts it where it belongs. back()
// closes what the piece has open, if anything, and says whether it did;
// buttons() are the piece's own while it is in the dialog, for the
// gamepad's way round the card. Whether it shows is the piece's own affair.
export function keeper(dialog, page) {
  let kept = null
  // A move between the two closes what the piece had open: it opens
  // again where it is used.
  function place() {
    const host = dialog.open ? dialog : page
    if (!kept || kept.node.parentNode === host) return
    kept.back()
    host.append(kept.node)
  }
  return {place,
    keep(node, back = () => false) {
      kept = node ? {node, back} : null
      place()
    },
    back: () => !!(dialog.open && kept?.back()),
    buttons: () => kept && dialog.contains(kept.node) ? [...kept.node.querySelectorAll('button')] : []}
}

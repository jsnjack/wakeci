// openRow opens what a row of a list is about, on a click anywhere on the
// row, as its link does: in a new tab with the middle button, Ctrl or Cmd. A
// control on the row does its own thing, and text can still be selected.
// Bind it to click and auxclick. open replaces following the address
export function openRow(event, router, to, open = () => router.push(to)) {
    if (event.target.closest("a, button, input, label, .row-actions, .row-text") || window.getSelection()?.toString()) {
        return;
    }
    if (event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey))) {
        window.open(router.resolve(to).href, "_blank", "noopener");
    } else if (event.button === 0) {
        open();
    }
}

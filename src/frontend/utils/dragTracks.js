// What a dragged song row carries: a JSON list of track ids.
export const TRACKS_MIME = "application/x-echovault-tracks"

/** `ids` with the `moving` ones gathered where `target` is: below it when dragged down. */
export function moveIds(ids, moving, target) {
  const picked = new Set(moving)
  if (picked.has(target)) return ids
  const down = ids.indexOf(moving[0]) < ids.indexOf(target)
  const rest = ids.filter((id) => !picked.has(id))
  rest.splice(rest.indexOf(target) + (down ? 1 : 0), 0, ...ids.filter((id) => picked.has(id)))
  return rest
}

/** A small label under the pointer, in place of the browser's picture of the whole row. */
export function setDragChip(dataTransfer, label) {
  const chip = document.createElement("div")
  chip.textContent = label
  chip.style.cssText =
    "position:fixed;top:-1000px;left:0;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" +
    "padding:6px 12px;border-radius:999px;background:var(--surface-2);color:var(--text-primary);" +
    "border:1px solid var(--border-strong);font-size:var(--font-size-sm)"
  document.body.appendChild(chip)
  dataTransfer.setDragImage?.(chip, -12, -8)
  // the browser takes its picture as soon as this event is over
  setTimeout(() => chip.remove())
}

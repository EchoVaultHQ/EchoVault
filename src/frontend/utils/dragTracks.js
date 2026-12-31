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

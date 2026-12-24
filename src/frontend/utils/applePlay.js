let loadCount = 0

// Tags a queue so later pages of the same load can be appended to it.
export const nextLoadId = () => ++loadCount

// Play an Apple album or playlist card without opening its page.
// Returns false when it has nothing to play.
export async function playAppleCard(card, player) {
  const load = String(card?.type || "").includes("album") ? "getAlbum" : "getPlaylist"
  const data = await window.api.apple[load](String(card.id))
  if (!data?.tracks?.length) return false
  const loadId = nextLoadId()
  await player.playQueue(data.tracks, 0, loadId)
  appendRest(data, loadId, player)
  return true
}

async function appendRest({ next, coverUrl }, loadId, player) {
  try {
    while (next) {
      const page = await window.api.apple.getPlaylistPage(next, coverUrl)
      player.extendQueue(loadId, page.tracks)
      next = page.next
    }
  } catch (err) {
    window.api?.warn?.(`apple :: partial queue: ${err?.message || err}`)
  }
}

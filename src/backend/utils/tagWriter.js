// Writes tags into an audio file. The work happens on a copy that replaces the
// original only once it saved, so a failed write does not damage the song.
import fs from "node:fs/promises"
import path from "node:path"
import { File } from "node-taglib-sharp"

const TYPES = {
  ".mp3": "taglib/mp3",
  ".flac": "taglib/flac",
  ".m4a": "taglib/m4a",
  ".wav": "taglib/wav",
  ".ogg": "taglib/ogg",
  ".aac": "taglib/aac",
  ".opus": "taglib/opus",
}

export const canWriteTags = (filePath) => Object.hasOwn(TYPES, path.extname(filePath).toLowerCase())

const list = (value) => String(value).split(";").map((v) => v.trim()).filter(Boolean)
const text = (value) => String(value).trim() || undefined
const one = (value) => (text(value) ? [text(value)] : [])
const number = (value) => Math.max(0, Math.trunc(Number(value)) || 0)

// our field name → how TagLib wants it
const FIELDS = {
  title: (tag, v) => (tag.title = text(v)),
  artist: (tag, v) => (tag.performers = one(v)),
  album: (tag, v) => (tag.album = text(v)),
  albumArtist: (tag, v) => (tag.albumArtists = one(v)),
  genre: (tag, v) => (tag.genres = list(v)),
  year: (tag, v) => (tag.year = number(v)),
  trackNo: (tag, v) => (tag.track = number(v)),
  discNo: (tag, v) => (tag.disc = number(v)),
}

/** Changes only the fields named in `changes`; the rest of the tag stays. */
export async function writeTags(filePath, changes) {
  if (!canWriteTags(filePath)) throw new Error("tags cannot be written to this format")
  // a link stays a link: the file it points to is the one replaced
  filePath = await fs.realpath(filePath)
  // not an audio extension, so the folder watcher ignores the copy
  const copy = `${filePath}.tagtmp`
  await fs.copyFile(filePath, copy)
  try {
    const file = File.createFromPath(copy, TYPES[path.extname(filePath).toLowerCase()])
    try {
      for (const [field, value] of Object.entries(changes)) FIELDS[field]?.(file.tag, value)
      file.save()
    } finally {
      file.dispose()
    }
    await fs.rename(copy, filePath)
  } finally {
    await fs.rm(copy, { force: true })
  }
}

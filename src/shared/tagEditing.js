// Which songs "Edit info" is offered for: library files in a format tags can be
// written to. Keep the formats in step with backend/utils/tagWriter.js.
const TAGGABLE = /\.(mp3|flac|m4a|wav|ogg|aac|opus)$/i

export const canEditTags = (track) =>
  Boolean(track?.id && !track.source && !track.server_id && !track.file_path?.startsWith("server://") && TAGGABLE.test(track.file_path ?? ""))

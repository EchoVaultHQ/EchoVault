// Names for the built-in mixes (backend/db/smartRules.js gives them ids).
export const isMixId = (id) => String(id ?? "").startsWith("mix:")

export function mixTitle(t, id) {
  const key = String(id).slice("mix:".length)
  return key.startsWith("genre:") ? t("smart.mixNames.genre", { genre: key.slice("genre:".length) }) : t(`smart.mixNames.${key}`)
}

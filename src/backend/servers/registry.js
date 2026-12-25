// Server type -> adapter. A new server type is one entry here plus its adapter.
import { createJellyfin } from "./jellyfin.js"
import { createSubsonic } from "./subsonic.js"

export const ADAPTERS = { jellyfin: createJellyfin(), navidrome: createSubsonic() }

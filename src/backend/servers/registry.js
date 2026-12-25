// Server type -> adapter. A new server type is one entry here plus its adapter.
import { createSubsonic } from "./subsonic.js"

export const ADAPTERS = { navidrome: createSubsonic() }

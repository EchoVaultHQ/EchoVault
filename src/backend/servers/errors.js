/** code: "auth" | "unreachable" | "wrong-type" | "failed". Messages never carry a URL. */
export class ServerError extends Error {
  constructor(code, message = code) {
    super(message)
    this.name = "ServerError"
    this.code = code
  }
}

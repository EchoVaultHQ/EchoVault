// Runs in every frame of the Apple sign-in window. Electron can't complete a
// passkey sign-in on macOS or Linux, so the page is told there is no support and
// offers the password instead.
const { contextBridge } = require("electron")

contextBridge.executeInMainWorld({ func: () => delete window.PublicKeyCredential })

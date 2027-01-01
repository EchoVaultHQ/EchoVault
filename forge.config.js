const path = require("path")
const { FusesPlugin } = require("@electron-forge/plugin-fuses")
const { FuseV1Options, FuseVersion } = require("@electron/fuses")

// Linux desktop entries: what "Open with" offers EchoVault for.
const AUDIO_MIME_TYPES = [
  "audio/mpeg",
  "audio/flac",
  "audio/x-flac",
  "audio/mp4",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/aac",
  "audio/opus",
  "audio/x-opus+ogg",
]

module.exports = {
  // IMP : dont touch the packagerConfig
  packagerConfig: {
    // EVS refuses to VMP-sign the macOS framework if packager writes this digest into it.
    // Asar integrity is still validated through Info.plist.
    asarIntegrityDigest: false,
    icon: path.join(__dirname, "src/frontend/assets/icons/app-icon"),
    executableName: "echovault",
    // macOS "Open With". Rank Alternate: listed, never takes over as the default.
    extendInfo: {
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: "Audio file",
          CFBundleTypeRole: "Viewer",
          LSHandlerRank: "Alternate",
          CFBundleTypeExtensions: ["mp3", "flac", "m4a", "wav", "ogg", "aac", "opus"],
        },
      ],
    },
    // The Widevine build of Electron is released by castlabs, not on the stock mirror.
    download: { mirrorOptions: { mirror: "https://github.com/castlabs/electron-releases/releases/download/" } },
    asar: {
      unpack: "*.{node,dll}",
    },
    // ignore node_modules and use it on runtime
    // dont modify this
    // onnx/ is dev-only tooling + the committed model + local build binaries — the
    // AI enhancer downloads its own binary/model into userData/enhancer at runtime
    // (see downloader.js), so none of onnx/ should ship inside the packaged app.
    ignore: [/node_modules\/(?!(better-sqlite3|bindings|file-uri-to-path)\/)/, /(^|[\\/])onnx[\\/]/],
    extraResource: ["./resources/engine"],
  },
  hooks: {
    // The audio engine ships inside the app; fetch the pinned, checksummed build.
    prePackage: async (_config, platform, arch) => {
      require("node:child_process").execFileSync(process.execPath, ["scripts/fetch-engine.mjs", platform, arch], {
        cwd: __dirname,
        stdio: "inherit",
      })
    },
    // Widevine VMP signature (castlabs EVS): without it Apple Music refuses to
    // license on Windows and macOS. Needs `pip install castlabs-evs` and a free
    // EVS account. Linux has no VMP. On macOS this must stay before code signing.
    postPackage: async (_config, { platform, outputPaths }) => {
      if (platform === "linux") return
      const { execFileSync } = require("node:child_process")
      execFileSync(
        process.platform === "win32" ? "python" : "python3",
        ["-m", "castlabs_evs.vmp", "--no-ask", "sign-pkg", ...outputPaths],
        { stdio: "inherit" }
      )
      // Packaging and fuses change the bundle after Electron's own signature, and macOS
      // calls a broken signature "damaged". Re-sign ad-hoc, after VMP.
      if (platform === "darwin") {
        const app = path.join(outputPaths[0], "EchoVault.app")
        execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" })
        execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "inherit" })
      }
    },
  },
  rebuildConfig: {
    force: true,
  },
  makers: [
    // Windows Installer
    {
      name: "@electron-forge/maker-squirrel",
      config: {
        icon: path.join(__dirname, "src/frontend/assets/icons/app-icon.ico"),
      },
    },

    // macOS disk image: open it and drag EchoVault into Applications
    {
      name: "@electron-forge/maker-dmg",
      platforms: ["darwin"],
      config: {
        format: "ULFO",
        name: "EchoVault",
      },
    },

    // Linux .deb
    {
      name: "@electron-forge/maker-deb",
      config: {
        options: {
          icon: path.join(__dirname, "src/frontend/assets/icons/app-icon.png"),
          categories: ["AudioVideo", "Audio", "Player"],
          mimeType: AUDIO_MIME_TYPES,
          genericName: "Music Player",
          description: "A modern music player for lossless audio formats",
        },
      },
    },

    // Linux AppImage (portable)
    {
      name: "@reforged/maker-appimage",
      config: {
        options: {
          icon: path.join(__dirname, "src/frontend/assets/icons/app-icon.png"),
          categories: ["AudioVideo", "Audio", "Player"],
          genericName: "Music Player",
          description: "A modern music player for lossless audio formats",
          bin: "echovault",
          mimeType: AUDIO_MIME_TYPES,
        },
      },
    },
    // {
    //   name: "@electron-forge/maker-rpm",
    //   config: {},
    // },
  ],
  publishers: [
    {
      name: "@electron-forge/publisher-github",
      config: {
        repository: { owner: "ACS-lessgo", name: "EchoVault" },
        prerelease: false,
        draft: true,
      },
    },
  ],
  plugins: [
    {
      name: "@electron-forge/plugin-vite",
      config: {
        // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
        // If you are familiar with Vite configuration, it will look really familiar.
        build: [
          {
            // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
            entry: "src/main.js",
            config: "vite.main.config.mjs",
            target: "main",
          },
          {
            entry: "src/preload.js",
            config: "vite.preload.config.mjs",
            target: "preload",
          },
        ],
        renderer: [
          {
            name: "main_window",
            config: "vite.renderer.config.mjs",
          },
        ],
      },
    },
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
}

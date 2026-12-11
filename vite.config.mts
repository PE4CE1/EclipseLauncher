import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'
import path from 'path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [
    {
      name: 'wallpaper-scene-renderer',
      apply: 'build',
      async generateBundle() {
        const directory = path.resolve(projectRoot, 'node_modules/webwallgl')
        const [source, license, decoderLicense] = await Promise.all([
          readFile(path.join(directory, 'webwallgl.global.min.js'), 'utf8'),
          readFile(path.join(directory, 'LICENSE'), 'utf8'),
          readFile(path.resolve(projectRoot, 'node_modules/mediabunny/LICENSE'), 'utf8'),
        ])
        this.emitFile({ type: 'asset', fileName: 'wallpaper-scene-renderer.js', source })
        this.emitFile({ type: 'asset', fileName: 'wallpaper-scene-renderer.LICENSE', source: license })
        // The prebuilt WebWallGL 3.1.1 browser bundle uses the decoder version from its own release lockfile.
        this.emitFile({ type: 'asset', fileName: 'wallpaper-media-decoder.LICENSE', source: `Mediabunny 1.56.0\nSource: https://registry.npmjs.org/mediabunny/-/mediabunny-1.56.0.tgz\n\n${decoderLicense}` })
      },
    },
    {
      name: 'development-csp',
      apply: 'serve',
      transformIndexHtml: html => html.replace("script-src 'self';", "script-src 'self' 'unsafe-inline';")
        .replace("connect-src 'none';", "connect-src 'self' ws://127.0.0.1:*;"),
    },
    react(),
    electron([
      {
        // Main process
        entry: 'electron/main.ts',
        onstart(options) {
          options.startup()
        },
        vite: {
          build: {
            outDir: 'dist-electron',
            // A main-process watch rebuild must not delete the other preloads.
            emptyOutDir: command === 'build',
            sourcemap: true,
            rollupOptions: {
              external: ['electron', 'webtorrent', 'discord-rpc', 'uiohook-napi', 'original-fs', 'ffmpeg-static', '7zip-bin-full'],
            },
          },
        },
      },
      {
        // Preload script
        entry: 'electron/preload.ts',
        onstart(options) {
          options.reload()
        },
        vite: {
          build: {
            outDir: 'dist-electron',
            emptyOutDir: false,
            sourcemap: true,
            rollupOptions: {
              external: ['electron'],
            },
          },
        },
      },
      {
        entry: 'electron/petPreload.ts',
        onstart(options) { options.reload() },
        vite: {
          build: {
            outDir: 'dist-electron',
            emptyOutDir: false,
            rollupOptions: { external: ['electron'] },
          },
        },
      },
    ]),
  ],
  resolve: {
    alias: {
      '@': path.resolve(projectRoot, './src'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(projectRoot, 'index.html'),
        overlay: path.resolve(projectRoot, 'overlay.html'),
        stream: path.resolve(projectRoot, 'stream.html'),
        pet: path.resolve(projectRoot, 'pet.html'),
      },
    },
  },
}))

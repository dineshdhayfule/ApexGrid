import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

interface NodeFsLike {
  existsSync(p: string): boolean
  readdirSync(p: string): string[]
  rmSync(p: string, opts: { force: boolean }): void
}

interface NodePathLike {
  resolve(...parts: string[]): string
  join(...parts: string[]): string
}

function pruneLocalSeedFromDist(): Plugin {
  let outDir = 'dist'
  return {
    name: 'prune-local-seed-from-dist',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    async closeBundle() {
      const fsId: string = 'node:fs'
      const pathId: string = 'node:path'
      const fs = (await import(/* @vite-ignore */ fsId)) as NodeFsLike
      const path = (await import(/* @vite-ignore */ pathId)) as NodePathLike
      const dataDir = path.resolve(outDir, 'data')
      if (!fs.existsSync(dataDir)) return
      for (const entry of fs.readdirSync(dataDir)) {
        if (entry === 'manifest.json' || /^predictions_.*\.json$/.test(entry)) {
          fs.rmSync(path.join(dataDir, entry), { force: true })
        }
      }
    },
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, '.', '')
  const shouldPrune =
    command === 'build' &&
    (env.VITE_PRUNE_LOCAL_DATA === '1' || env.VITE_PRUNE_LOCAL_DATA === 'true')
  const basePath = env.VITE_BASE_PATH || '/'

  return {
    base: basePath,
    build: {
      sourcemap: false,
    },
    plugins: shouldPrune ? [react(), pruneLocalSeedFromDist()] : [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          changeOrigin: true,
        },
      },
    },
  }
})

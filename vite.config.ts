import {defineConfig} from 'vite'
export default defineConfig({
  server:{watch:{ignored:['**/.cache/**','**/.towardyou/**','**/docs/**']}},
  build:{rollupOptions:{output:{manualChunks:{three:['three']}}}}
})

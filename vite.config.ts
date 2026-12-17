import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // GitHub Pages는 /ski-cctv/ 아래에 올라가므로 상대 경로를 쓴다.
  base: './',
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    css: true,
    // Workers 전용 모듈은 Node 테스트에서 해석되지 않으므로 스텁으로 바꾼다(relay/worker/index.test.ts).
    alias: { 'cloudflare:sockets': new URL('./relay/worker/sockets-stub.ts', import.meta.url).pathname },
  },
})

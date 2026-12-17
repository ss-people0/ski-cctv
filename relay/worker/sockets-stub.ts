// 테스트 전용 스텁: Cloudflare Workers 전용 모듈 'cloudflare:sockets' 대신 쓴다(vite.config.ts의 test.alias).
// 실제 소켓 연결은 테스트에서 일어나지 않는다(차단·파라미터 검증만 확인).
export function connect(): never {
  throw new Error('cloudflare:sockets is not available in tests')
}

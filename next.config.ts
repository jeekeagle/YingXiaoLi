import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // 用标准的 .next 作为构建输出目录。
  //
  // 曾经设成 .next-platform-build（想把它和普通 dev 缓存区分开），但发布沙箱
  // 只认 .next：它会把整个目录打包上传，574MB 的 turbopack 缓存一起进去，
  // 直接 413 Request Entity Too Large，而且报错信息里完全看不出是这个原因。
  // 标准目录名换来的是「能被正确忽略」，比名字好听重要得多。
  distDir: '.next',
  serverExternalPackages: ['@electric-sql/pglite', 'unpdf', 'mammoth'],
  experimental: {
    optimizePackageImports: ['lucide-react'],
  },
}

export default nextConfig

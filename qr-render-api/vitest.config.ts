import { defineConfig } from 'vitest/config';

// 渲染服务独立测试配置：显式声明避免向上继承捷径根配置的 tests/** include
//（2026-12-29 并仓后发现：渲染服务目录成为捷径子目录后，无本地配置会被父级 include 劫持导致「找不到测试文件」）
export default defineConfig({
  test: {
    environment: 'node',
    include: ['lib/**/*.test.ts'],
  },
});

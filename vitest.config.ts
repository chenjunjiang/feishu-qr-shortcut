import { defineConfig } from 'vitest/config';

// 子项目独立测试配置：node 环境（纯函数测试，无 DOM），不继承主仓 React/jsdom 配置
export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
});

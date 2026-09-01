// 官方 dev 测试钩子：本地模拟 execute（block-basekit-cli dev:field 使用）
// createFieldContext 返回 Partial<FieldContext>，类型断言收敛（运行时由 cli 填充完整字段）
import { testField, createFieldContext, FieldContext } from '@lark-opdev/block-basekit-server-api';

async function run() {
  const context = (await createFieldContext()) as FieldContext;
  testField(
    {
      sourceField: '400638133393',
      mode: 'ean13',
      size: '400',
      errorCorrection: 'M',
    },
    context,
  );
}

run();

import js from '@eslint/js';
import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'apps/web/components/liquid-glass/**', 'graphify-out/**'] },
  js.configs.recommended,
  { files: ['apps/web/*.jsx'], languageOptions: {parserOptions:{ecmaFeatures:{jsx:true}}} },
  ...tseslint.configs.recommended,
  { files: ['**/*.ts'], rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } }
);

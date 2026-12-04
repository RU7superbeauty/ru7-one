// 代码检查配置（ESLint 9 flat config）。不需要安装依赖，直接运行：
//
//     npx eslint@9 .
//
// 规则是 ESLint 官方 recommended 那一套，写成显式列表是为了让仓库保持零依赖、没有 package.json。
//
// public/ 下是共享全局作用域的普通脚本（函数会被 HTML 里的内联事件和其它文件调用），
// 所以关掉 no-undef / no-unused-vars / no-redeclare，只留能查出真 bug 的规则。
// api/、mcp/ 是 ES 模块，按完整规则检查。
const rules = {
  'constructor-super': 'error',
  'for-direction': 'error',
  'getter-return': 'error',
  'no-async-promise-executor': 'warn',
  'no-case-declarations': 'warn',
  'no-class-assign': 'error',
  'no-compare-neg-zero': 'error',
  'no-cond-assign': 'error',
  'no-const-assign': 'error',
  'no-constant-binary-expression': 'error',
  'no-constant-condition': 'error',
  'no-control-regex': 'off',
  'no-debugger': 'error',
  'no-delete-var': 'error',
  'no-dupe-args': 'error',
  'no-dupe-class-members': 'error',
  'no-dupe-else-if': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-empty': ['warn', { allowEmptyCatch: true }],
  'no-empty-character-class': 'error',
  'no-empty-pattern': 'error',
  'no-empty-static-block': 'error',
  'no-ex-assign': 'error',
  'no-extra-boolean-cast': 'error',
  'no-fallthrough': 'error',
  'no-func-assign': 'error',
  'no-global-assign': 'error',
  'no-import-assign': 'error',
  'no-invalid-regexp': 'error',
  'no-irregular-whitespace': ['error', { skipStrings: true, skipTemplates: true, skipComments: true, skipRegExps: true }],
  'no-loss-of-precision': 'error',
  'no-misleading-character-class': 'warn',
  'no-new-native-nonconstructor': 'error',
  'no-nonoctal-decimal-escape': 'error',
  'no-obj-calls': 'error',
  'no-octal': 'error',
  'no-prototype-builtins': 'warn',
  'no-redeclare': 'error',
  'no-regex-spaces': 'error',
  'no-self-assign': 'error',
  'no-setter-return': 'error',
  'no-shadow-restricted-names': 'error',
  'no-sparse-arrays': 'error',
  'no-this-before-super': 'error',
  'no-undef': 'error',
  'no-unexpected-multiline': 'error',
  'no-unreachable': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'no-unsafe-optional-chaining': 'error',
  'no-unused-labels': 'error',
  'no-unused-private-class-members': 'error',
  'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-useless-backreference': 'error',
  'no-useless-catch': 'error',
  'no-useless-escape': 'warn',
  'no-with': 'error',
  'require-yield': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
};

const nodeGlobals = Object.fromEntries([
  'process', 'console', 'Buffer', 'fetch', 'URL', 'URLSearchParams', 'AbortController', 'AbortSignal',
  'Headers', 'Request', 'Response', 'TextEncoder', 'TextDecoder', 'setTimeout', 'clearTimeout',
  'setInterval', 'clearInterval', 'setImmediate', 'queueMicrotask', 'structuredClone', 'performance',
  'crypto', 'atob', 'btoa', 'globalThis', '__dirname', '__filename',
].map((n) => [n, 'readonly']));

export default [
  { ignores: ['node_modules/**', '.vercel/**'] },
  {
    files: ['api/**/*.js', 'mcp/**/*.js', 'mcp/**/*.mjs', 'scripts/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: nodeGlobals },
    rules,
  },
  {
    files: ['public/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script' },
    rules: { ...rules, 'no-undef': 'off', 'no-unused-vars': 'off', 'no-redeclare': 'off' },
  },
  // 英文字典里有重复的 key（后面的会覆盖前面的）。先降为警告，逐条确认后再清。
  { files: ['public/i18n-en.js'], rules: { 'no-dupe-keys': 'warn' } },
];

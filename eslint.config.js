// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.claude/*'],
  },
  {
    rules: {
      // Hermes on device lacks the ES2023 copy-returning array methods; browsers have them, so web checks miss it.
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.property.name=/^(toSorted|toReversed|toSpliced|findLast|findLastIndex)$/]",
          message: 'Hermes does not support this method on device. Copy and sort instead: [...items].sort().',
        },
      ],
    },
  },
]);

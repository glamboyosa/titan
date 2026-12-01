/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Agent worktrees live under .claude/ and carry their own copy of the app.
  modulePathIgnorePatterns: ['<rootDir>/.claude/'],
  testPathIgnorePatterns: ['/node_modules/', '/.claude/'],
  // jest-expo's list of packages to compile, plus Garmin's FIT SDK, which ships only ES modules.
  transformIgnorePatterns: [
    '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|@garmin/fitsdk))',
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
};

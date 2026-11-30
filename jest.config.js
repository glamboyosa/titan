/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Agent worktrees live under .claude/ and carry their own copy of the app.
  modulePathIgnorePatterns: ['<rootDir>/.claude/'],
  testPathIgnorePatterns: ['/node_modules/', '/.claude/'],
};

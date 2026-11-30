const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// expo-sqlite on web runs SQLite as WebAssembly, so Metro has to bundle .wasm files.
config.resolver.assetExts.push('wasm');

module.exports = config;

const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const path = require('path');
const repoRoot = path.resolve(__dirname, '../..');
const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const blockedPaths = [
  path.resolve(repoRoot, 'docs'),
  path.resolve(repoRoot, 'test'),
  path.resolve(repoRoot, 'dist'),
  path.resolve(repoRoot, 'apps/tui'),
  path.resolve(__dirname, 'android/app/build'),
  path.resolve(__dirname, 'android/app/.cxx'),
  path.resolve(__dirname, 'android/.gradle'),
  path.resolve(__dirname, 'android/build'),
].map(dir => new RegExp(`^${escapeRegExp(dir)}(?:[/\\\\].*)?$`));

const config = {
  watchFolders: [
    path.resolve(repoRoot, 'src'),
    path.resolve(repoRoot, 'packages/core'),
    path.resolve(repoRoot, 'node_modules'),
  ],
  resolver: {
    nodeModulesPaths: [
      path.resolve(__dirname, 'node_modules'),
      path.resolve(repoRoot, 'node_modules'),
    ],
    blockList: blockedPaths,
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);

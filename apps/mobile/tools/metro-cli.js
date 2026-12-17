#!/usr/bin/env node
// Wrapper around React Native's CLI for Gradle release builds.
// Strips --reset-cache by default so Metro reuses its transform cache (~16s vs ~3m).
// Set BOB_RESET_METRO_CACHE=1 to force a cold Metro cache reset.
if (process.env.BOB_RESET_METRO_CACHE !== '1') {
  process.argv = process.argv.filter(arg => arg !== '--reset-cache');
}
const cli = require('@react-native-community/cli');
cli.run();

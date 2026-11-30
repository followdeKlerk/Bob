module.exports = {
  preset: '@react-native/jest-preset',
  testTimeout: 15000,
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?|react-native-markdown-display|react-native-fit-image|react-native-css-interop|react-native-sse|@rn-primitives|uuid)/)'],
};

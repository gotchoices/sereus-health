const path = require('path');

module.exports = {
  preset: 'react-native',
  // Jest resolves modules itself — it reads neither Metro's `extraNodeModules` nor tsconfig
  // `paths` — so health's local source packages have to be named here too. Three resolvers now
  // need telling about each one: this file, `metro.config.js` and `tsconfig.json`.
  moduleNameMapper: {
    '^@serfab/health-core$': path.resolve(__dirname, '../../packages/health-core/src/index.ts'),
    '^@serfab/health-core/(.*)$': path.resolve(__dirname, '../../packages/health-core/src/$1'),
    '^@serfab/ai-models$': path.resolve(__dirname, '../../packages/ai-models/index.ts'),
    '^@serfab/ai-models/chat$': path.resolve(__dirname, '../../packages/ai-models/chat.ts'),
    // Babel's helpers are emitted into transformed source, and jest resolves them relative to the
    // file that was transformed — which, for a local source package, is a directory with no
    // node_modules. Point them at the app's copy. (Metro solves the same problem in
    // `withCadreMetro`, which forces the CJS helpers.)
    '^@babel/runtime/(.*)$': path.resolve(__dirname, 'node_modules/@babel/runtime/$1'),
  },
};

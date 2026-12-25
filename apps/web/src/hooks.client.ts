// The client entry, which SvelteKit runs before any route or layout module: the polyfills go first, so
// the timer `.unref()` and `Buffer` shims are in place before any libp2p module evaluates.
import './polyfills';

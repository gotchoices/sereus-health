/**
 * The runtime globals this package may use.
 *
 * `tsconfig.json` sets `lib: ["ES2021"]` and `types: []` on purpose: no DOM, no Node, no React
 * Native. That is what makes an accidental `window`, `process` or `__DEV__` a type error here
 * rather than a crash on some other target. The cost is that even universal globals have to be
 * declared, so this file lists exactly the ones the core is allowed to assume — the handful that
 * every JavaScript runtime health targets provides (Hermes, Node, every browser).
 *
 * Adding to this list is a decision, not a formality: anything declared here is a promise that
 * every target has it.
 */

declare const console: {
  log(...args: unknown[]): void;
  debug(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
};

declare function setTimeout(handler: () => void, timeout?: number): unknown;
declare function clearTimeout(handle: unknown): void;

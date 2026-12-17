/**
 * The node-code inbox (`@serfab/cadre-client`'s `nodeCodeInbox`): a node code opened from outside
 * the app (the system camera, a tapped `sereus-join:` link) waits here until Sereus Connections can
 * show its approval prompt.  A newer code replaces one still waiting.  Its value carries a claim
 * secret: never log it.
 *
 * Imports only the client's stack-free entry point, so the app root can listen for links at launch
 * without loading the node.
 */
import { nodeCodeInbox } from '@serfab/cadre-client';

export const nodeCodes = nodeCodeInbox();

/** The subset of React Native's `Linking` the link listener needs. */
export interface LinkSource {
  getInitialURL(): Promise<string | null>;
  addEventListener(type: 'url', handler: (event: { url: string }) => void): { remove(): void };
}

/** Hand every opened link that carries a node code to the inbox (the launch link too).  Returns a stop. */
export function listenForNodeCodes(linking: LinkSource): () => void {
  const sub = linking.addEventListener('url', ({ url }) => { nodeCodes.offer(url); });
  linking.getInitialURL().then((url) => { nodeCodes.offer(url); }).catch(() => {});
  return () => sub.remove();
}

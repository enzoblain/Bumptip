/** Stands in for the Varial extension, and answers its SDK the way the extension does. */
import { NETWORK } from "../../cli/src/core/deployments.ts";

/** What the extension answers to each request. */
type Answers = Record<string, Record<string, unknown>>;

/**
 * Installs the extension in the page.
 *
 * @param address - the account it shares; null when the person refuses.
 * @returns how to remove it.
 */
export function installVarial(address: string | null, networkPassphrase = NETWORK.passphrase): () => void {
  const answers: Answers = {
    REQUEST_ACCESS: address
      ? { publicKey: address }
      : { publicKey: "", apiError: { code: -4, message: "The user rejected this request." } },
    REQUEST_NETWORK_DETAILS: {
      networkDetails: { network: "", networkUrl: "", networkPassphrase, sorobanRpcUrl: "" },
    },
  };
  const answer = ({ data }: MessageEvent) => {
    if (data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
    window.postMessage({
      source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
      // Spelled this way by the extension.
      messagedId: data.messageId,
      ...answers[data.type],
    });
  };
  Object.assign(window, { freighter: true });
  window.addEventListener("message", answer);
  return () => {
    window.removeEventListener("message", answer);
    Object.assign(window, { freighter: undefined });
  };
}

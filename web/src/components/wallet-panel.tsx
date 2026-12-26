import { useEffect, useRef, useState } from "preact/hooks";
import { explain, useWallet } from "../hooks.ts";
import { connectVarial, createThrowaway, type Wallet } from "../wallet.ts";
import { FullAddress, shortAddress } from "./links.tsx";
import { Notice } from "./notice.tsx";

/**
 * Lets the visitor choose the account that signs, or shows the current one.
 *
 * @param paidBefore - when only an account that already paid is of use, not a new one.
 * @param createAccount - makes the throwaway account; tests replace it.
 */
export function WalletPanel({
  paidBefore = false,
  createAccount = createThrowaway,
}: {
  paidBefore?: boolean;
  createAccount?(): Promise<Wallet>;
}) {
  const { wallet, setWallet } = useWallet();
  const panel = useRef<HTMLDivElement>(null);
  const shown = useRef(wallet);

  // The button that was pressed is gone once the account changes: without this,
  // a keyboard user would start again from the top of the page.
  useEffect(() => {
    if (shown.current !== wallet) panel.current?.focus();
    shown.current = wallet;
  }, [wallet]);

  return (
    <div class="wallet" ref={panel} tabIndex={-1}>
      {wallet ? (
        <ConnectedAccount wallet={wallet} onLeave={() => setWallet(null)} />
      ) : (
        <AccountChoices
          paidBefore={paidBefore}
          createAccount={createAccount}
          onConnect={setWallet}
        />
      )}
    </div>
  );
}

function ConnectedAccount({ wallet, onLeave }: { wallet: Wallet; onLeave(): void }) {
  return (
    <>
      <p>
        {wallet.kind === "varial" ? "Varial, on testnet" : "Throwaway testnet account"}
      </p>
      <p>
        <FullAddress address={wallet.address} />
      </p>
      {wallet.kind === "varial" ? (
        <button type="button" onClick={onLeave}>
          Disconnect account
        </button>
      ) : (
        <>
          <p class="secondary">
            Its key is only in this page's memory. If you reload or close the page, you lose the
            account, and the right to take its payments back. It holds play money, worth nothing.
          </p>
          <DiscardAccount address={wallet.address} onDiscard={onLeave} />
        </>
      )}
    </>
  );
}

/** Asks for a confirmation: the key of a throwaway account cannot be found again. */
function DiscardAccount({ address, onDiscard }: { address: string; onDiscard(): void }) {
  const confirmation = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" onClick={() => confirmation.current?.showModal()}>
        Discard account
      </button>
      <dialog ref={confirmation} aria-labelledby="discard-title">
        <h2 id="discard-title">Discard account {shortAddress(address)}?</h2>
        <p>
          Its key is erased for good: nobody can take back what this account paid, or use the
          play money it has left.
        </p>
        <div class="actions">
          <button type="button" autofocus onClick={() => confirmation.current?.close()}>
            Keep account
          </button>
          <button type="button" class="danger" onClick={onDiscard}>
            Discard account
          </button>
        </div>
      </dialog>
    </>
  );
}

function AccountChoices({
  paidBefore,
  createAccount,
  onConnect,
}: {
  paidBefore: boolean;
  createAccount(): Promise<Wallet>;
  onConnect(wallet: Wallet): void;
}) {
  const [pending, setPending] = useState<Wallet["kind"] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const connect = async (kind: Wallet["kind"]) => {
    if (pending) return;
    setPending(kind);
    setError(null);
    try {
      onConnect(await (kind === "varial" ? connectVarial() : createAccount()));
    } catch (failure) {
      setError(explain(failure));
    } finally {
      setPending(null);
    }
  };

  return (
    <>
      <div class="choices">
        <div>
          <button type="button" aria-busy={pending === "varial"} onClick={() => connect("varial")}>
            {pending === "varial" ? "Waiting for Varial…" : "Connect Varial"}
          </button>
          <p class="secondary">The Stellar browser extension formerly called Freighter, set to testnet.</p>
        </div>
        {!paidBefore && (
          <div>
            <button
              type="button"
              aria-busy={pending === "throwaway"}
              onClick={() => connect("throwaway")}
            >
              {pending === "throwaway" ? "Creating the account…" : "Create a throwaway account"}
            </button>
            <p class="secondary">
              No extension needed: this page creates a testnet account with 10,000 XLM of play
              money, worth nothing. Its key stays in the page's memory until you reload.
            </p>
          </div>
        )}
      </div>
      {error && (
        <Notice tone="error" title="No account connected">
          <p>{error}</p>
        </Notice>
      )}
    </>
  );
}

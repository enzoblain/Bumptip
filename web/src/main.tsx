import { render } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { NETWORK } from "../../cli/src/core/deployments.ts";
import { ExternalLink, shortAddress } from "./components.tsx";
import { FindPage } from "./find-page.tsx";
import { FundPage } from "./fund-page.tsx";
import { WalletContext } from "./hooks.ts";
import { REAL, TEST } from "./mode.ts";
import { PackagePage } from "./package-page.tsx";
import { formatRoute, parseRoute, type Route } from "./route.ts";
import type { Wallet } from "./wallet.ts";

const TITLES: Record<Route["page"], string> = {
  fund: "Pay your dependencies",
  find: "Find a package",
  package: "Package",
  unknown: "Page not found",
};

function App() {
  const [hash, setHash] = useState(location.hash);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const main = useRef<HTMLElement>(null);
  const route = useMemo(() => parseRoute(hash), [hash]);
  const mode = route.testData ? TEST : REAL;
  const { testData } = route;

  useEffect(() => {
    const follow = () => {
      setHash(location.hash);
      scrollTo(0, 0);
      main.current?.focus();
    };
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);
  useEffect(() => {
    const subject = route.page === "package" ? route.name : TITLES[route.page];
    document.title = `${testData ? "TEST DATA: " : ""}${subject} · Bumptip`;
  }, [route]);

  const link = (page: "fund" | "find", label: string) => (
    <a
      href={formatRoute({ testData, page })}
      aria-current={route.page === page ? "page" : undefined}
    >
      {label}
    </a>
  );
  return (
    <WalletContext.Provider value={{ wallet, setWallet }}>
      <button type="button" class="skip" onClick={() => main.current?.focus()}>
        Skip to content
      </button>
      {testData && (
        <div class="test-banner" role="note">
          <strong>TEST DATA.</strong> Nothing here comes from npm: fake packages, a fake signing key
          that anyone can use, and a separate contract. <a href={formatRoute({ testData: false, page: "fund" })}>Leave test data</a>
        </div>
      )}
      <header>
        <div class="bar">
          <a class="brand" href={formatRoute({ testData, page: "fund" })}>
            Bumptip
          </a>
          <nav aria-label="Main">
            {link("fund", "Pay packages")}
            {link("find", "Find a package")}
          </nav>
          <p class="secondary account">
            {wallet ? `Testnet, ${shortAddress(wallet.address)}` : "Testnet, no real money"}
          </p>
        </div>
      </header>
      <main ref={main} tabIndex={-1}>
        {route.page === "fund" && (
          <FundPage key={`${testData}${route.name ?? ""}`} mode={mode} name={route.name} />
        )}
        {route.page === "find" && <FindPage key={String(testData)} mode={mode} />}
        {route.page === "package" && (
          <PackagePage key={`${testData}${route.name}`} mode={mode} name={route.name} />
        )}
        {route.page === "unknown" && (
          <>
            <h1>Page not found</h1>
            <p>This address leads to no page, or to a name that npm does not allow.</p>
            <p>
              <a href={formatRoute({ testData, page: "find" })}>Find a package</a>
            </p>
          </>
        )}
      </main>
      <footer>
        <p>
          Runs on Stellar testnet only. The money is held by{" "}
          <ExternalLink href={`${NETWORK.explorerUrl}/contract/${mode.deployment.contractId}`}>
            {testData ? "the test contract" : "this contract"}
          </ExternalLink>
          . Read{" "}
          <ExternalLink href="https://github.com/enzoblain/Bumptip/blob/main/docs/contract.md#who-is-trusted">
            who you have to trust
          </ExternalLink>{" "}
          or <ExternalLink href="https://github.com/enzoblain/Bumptip">see the code</ExternalLink>.
        </p>
        {!testData && (
          <p>
            <a href={formatRoute({ testData: true, page: "package", name: "bumptip-example" })}>
              See a complete claim made with test data
            </a>
          </p>
        )}
      </footer>
    </WalletContext.Provider>
  );
}

render(<App />, document.getElementById("app")!);

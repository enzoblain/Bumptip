# npm spike: does the registry sign a version that is a Stellar address?

**Decision: GO**, on 2026-12-27. npm accepted and signed the claim version of [`bumptip-claim-version`](https://www.npmjs.com/package/bumptip-claim-version), a package of our own, and the contract accepted the claim.

Bumptip only works if the public npm registry accepts a version such as `0.0.0-stellar.1.<address>` and signs it like any other.

## What happened

Times are UTC.

| Step | When | Result |
|---|---|---|
| Publish A, the code | 2026-12-27 12:16:35 | `1.0.0`, tagged `latest` |
| Publish B, the claim | 12:22:24 | `0.0.0-stellar.1.GDDY…JTPR`, tagged `stellar`. `latest` stayed on `1.0.0` |
| Check the claim | after it | `npx --no bumptip verify bumptip-claim-version`: signed by npm's key `SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U`, contents intact, valid claim |
| Pay the package | 12:23:50 | 10 XLM of play money, from the live site with a throwaway account: [transaction](https://stellar.expert/explorer/testnet/tx/d810c81362cb9bcb2af7df1b43b895c8af2de2e69f1035729ca2521edb5a575a) |
| Claim | 12:24:20 | Accepted by the escrow that holds npm's key, `CCFZOC3T…OCST`: [transaction](https://stellar.expert/explorer/testnet/tx/6860ce2db7e0415b3582b1b146ea800d05ba75068c3947c1f16287577c39550d) |
| Release | 2026-12-28 12:26:16 | After the public delay of 1 day, 10 XLM of play money sent to `GDDY…JTPR`, the address in the version: [transaction](https://stellar.expert/explorer/testnet/tx/f699578b74f73a2259a8236764771784f6676325af2f015d082d546566fef347) |

**Not proven yet:** a claim of a package that is not ours. npm could also change its rules.

What npm did that we had not read anywhere:

- **A temporary version.** While it checked the new package, about 4 minutes, npm showed `0.0.0-stage`, first under `latest`. It is still in the list of versions. It is not a claim, and the command and the web app take it for an ordinary version.
- **No new approval.** Once the package existed, the claim was published without another one.
- **Two signatures.** npm lists two for `1.0.0` and two for the claim, all valid and by the same key.

## What was checked

| Question | Result | Evidence |
|---|---|---|
| Does the npm client accept the version format? | Yes | `npm run spike:build` rehearses it with `npm publish --dry-run` |
| Can the registry signature of a real package be checked off chain? | Yes | `npx --no bumptip verify express@5.3.0` |
| Does a Soroban contract accept that signature on testnet? | Yes | [transaction](https://stellar.expert/explorer/testnet/tx/759f6793a32e0499a086f95d07829ac04fb598cceaea861c53bb8ad838ceab3a), contract `CAQJKLUPBB4PMKMALARDLO4EX2FXLNYTL4PIHLL7L7HA7IQW6PT256YQ` |
| Does it refuse the same signature over altered text? | Yes | Simulation fails with `Error(Crypto, InvalidInput)`; unit tests in [`signatures.rs`](../soroban/src/test/signatures.rs) |
| Does the npm registry accept the version format? | Yes | [The package](https://www.npmjs.com/package/bumptip-claim-version?activeTab=versions) |
| Does it sign that version? | Yes | `npx --no bumptip verify bumptip-claim-version` |
| Does the escrow accept the claim? | Yes | [transaction](https://stellar.expert/explorer/testnet/tx/6860ce2db7e0415b3582b1b146ea800d05ba75068c3947c1f16287577c39550d) |

## The package

`bumptip-claim-version` is a small library that writes and reads claim versions, compiled from the [`claim-version.ts`](../cli/src/core/claim-version.ts) that the CLI and the web app use. It has no dependency and no install script. [`scripts/npm-spike/`](../scripts/npm-spike/npm-package.ts) builds two versions of it:

| | Version | Tag | Contents |
|---|---|---|---|
| **A** | `1.0.0` | `latest` | The code, its types and a [README](../scripts/npm-spike/package/README.md) |
| **B** | `0.0.0-stellar.1.GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR` | `stellar` | The claim: what `bumptip claim --to` prepares for any author, made by the same code |

A comes first so that B is tried as an author would publish it, on a package whose `latest` version must not move. The address is a throwaway testnet account; its secret key is not in the repository.

The rest of this page is the guide that was followed, to the end.

## Before you start

On npmjs.com, once:

1. [Create an account](https://www.npmjs.com/signup) and confirm its email address, which npm requires before a publication. **The username and the email address become public** in every package you publish: use an address you can show.
2. In the account settings, [turn on two-factor authentication](https://docs.npmjs.com/configuring-two-factor-authentication) with a security key: Touch ID works. Keep the recovery codes. Logging in with one of them blocks publications for 72 hours.

Money can only be released **1 day** after step 5: allow for it before a deadline.

## Publish, then claim

From the main folder of the repository, on `main`, with npm 11.

### 1. Build and log in

```bash
git pull
npm ci
npm run spike:build
git status -sb
npm login
npm whoami
```

`spike:build` publishes nothing: it writes both versions in `scripts/npm-spike/dist/`, rehearses them and prints the two commands below. `npm login` opens the browser; the session lasts two hours.

| Command | Expected |
|---|---|
| `spike:build`, first version | `bumptip-claim-version@1.0.0`, 5 files: `LICENSE`, `README.md`, `claim-version.d.ts`, `claim-version.js`, `package.json`. Then `with tag latest` |
| `spike:build`, second version | `bumptip-claim-version@0.0.0-stellar.1.GDDY…JTPR`, 2 files: `README.md`, `package.json`. Then `with tag stellar` |
| `git status -sb` | `## main...origin/main` and nothing else: npm makes the current commit public (`gitHead`), so it must be one that is on GitHub |
| `npm whoami` | Your username |

**Do not go on if anything differs.**

### 2. Publish A, the code

```bash
npm publish ./scripts/npm-spike/dist/code
```

npm asks for the second factor in the browser, then prints `+ bumptip-claim-version@1.0.0`. **This is public and its number can never be used again.**

Wait until npm has scanned it, about 5 minutes and sometimes more than 15. Then check:

```bash
npm view bumptip-claim-version dist-tags
npx --no -- bumptip verify bumptip-claim-version@1.0.0
cd "$(mktemp -d)"
npm init -y
npm install bumptip-claim-version
node --input-type=module -e 'import { parseClaimVersion } from "bumptip-claim-version"; console.log(parseClaimVersion("1.0.0"))'
cd -
```

| Command | Expected |
|---|---|
| `npm view` | `{ latest: '1.0.0' }`. `E404` means that the scan is not over |
| `verify` | `ok` for the signature and the contents, then `Result: authentic version, not a claim.` |
| the install | `added 1 package`, then `null`: 1.0.0 is not a claim |

Also open <https://www.npmjs.com/package/bumptip-claim-version>: it shows the README. **Do not go on until all of this passes.**

### 3. Publish B, the claim

First check that you hold the key of the address, which is about to become permanent. `bumptip-npm-spike` is its identity in the stellar CLI on the owner's computer:

```bash
stellar keys address bumptip-npm-spike
```

It must print the address at the end of the version, `GDDYGAQKTKCUXBC6JWHA3K3H7GA24ONDJEW4HVUCZGARO7A5LVORJTPR`. If not, stop: the money released could not be used. Then:

```bash
npm publish ./scripts/npm-spike/dist/claim --tag stellar
```

This was the question of this page: does npm take this number? It does, and prints `+ bumptip-claim-version@0.0.0-stellar.1.GDDY…`. Wait for the scan again, then check:

```bash
npm view bumptip-claim-version dist-tags
npx --no -- bumptip verify bumptip-claim-version
```

| Command | Expected |
|---|---|
| `npm view` | `latest: '1.0.0'`, **unchanged**, and `stellar: '0.0.0-stellar.1.GDDY…'` |
| `verify` | `ok` for the signature, the contents and the claim, then `Result: valid claim.` It exits with 0 |

### 4. Pay the package

Open <https://enzoblain.github.io/Bumptip/#/pay/bumptip-claim-version>, choose *Create a throwaway account*, then *Review payment*, and pay. Keep the link of the transaction.

### 5. Claim

`bumptip-testnet` is an identity of the stellar CLI on the owner's computer; any funded testnet identity works. It only pays the fee.

```bash
STELLAR_IDENTITY=bumptip-testnet npx --no -- bumptip claim bumptip-claim-version
```

Expected: `Contract: claim 1 accepted`, the link of the transaction, and the end of the delay, one day later. This is the contract that holds npm's real key.

### 6. Release, one day later

```bash
STELLAR_IDENTITY=bumptip-testnet npx --no -- bumptip release bumptip-claim-version
```

Expected: `Sent <amount> to GDDY…` and the link of the transaction. Before the end of the delay, it shows the time left and sends nothing.

Keep the three links: Stellar servers forget events after about 7 days.

## If something goes wrong

| What happens | What to do |
|---|---|
| `ENEEDAUTH`, or `E401` | The session is over: `npm login` again |
| `E403` about two-factor authentication | Turn it on for the account, then `npm login` again |
| `E403` or another refusal of the **name**, at step 2 | Nothing was published. Note the message. Another name needs a change in [`package.json`](../scripts/npm-spike/package/package.json), its README and this page |
| `npm view` still says `E404` after 15 minutes | npm may be holding the package for a manual review; it gives no maximum. Look for an email from npm. Do not publish again under another number. After a few hours, write to [npm support](https://www.npmjs.com/support) |
| npm refuses the **version**, at step 3 | This is the no-go. Copy the whole message here. A stays valid |
| npm blocks a version as malware | It may send a notification with a way to appeal |
| `latest` moved to the claim at step 3 | Write it here, then `npm dist-tag add bumptip-claim-version@1.0.0 latest` |
| `verify` says that the version is not published, while `npm view` shows it | Wait a minute and try again |
| `verify` fails on the signature of the claim | No-go too: the contract would refuse it. Do not run step 5 |
| `You cannot publish over the previously published versions`, or npm says the same for the claim | The number was used, even if it was removed. For another claim, raise `sequence` in [`npm-package.ts`](../scripts/npm-spike/npm-package.ts) |

To take a version back within 72 hours: `npm unpublish bumptip-claim-version@<version>`. It does not work while the scan is pending. Removing **every** version blocks the package for 24 hours, so do not do it before the end of the test.

## Decision rule

- **Go**: steps 2, 3 and 5 succeed.
- **No-go**: the registry refuses the claim version, or publishes it without a valid signature over `name@version:integrity`.

## What npm says

Read on 2026-12-26.

| Subject | What the source says |
|---|---|
| Name | Unique, descriptive, no uppercase letters, not spelled like another package ([guidelines](https://docs.npmjs.com/package-name-guidelines)). The registry answered 404 for `bumptip-claim-version`: nobody had it |
| Contents | The registry may not be used as "a general purpose database", nor may content exist only to reserve a name ([terms](https://docs.npmjs.com/policies/open-source-terms)). A name is squatted when the package "has no genuine function" ([disputes](https://docs.npmjs.com/policies/disputes)). This is why A has real code |
| Authentication | Creating and publishing a package needs two-factor authentication, or a granular access token that bypasses it ([docs](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification)). `npm login` gives a two-hour session in which publishing asks for the second factor ([changelog](https://github.blog/changelog/2025-12-09-npm-classic-tokens-revoked-session-based-auth-and-cli-token-management-now-available/)). No token is needed here |
| `latest` | Publishing sets `latest`, unless `--tag` is used ([`npm dist-tag`](https://docs.npmjs.com/cli/v11/commands/npm-dist-tag)). npm 11 refuses a prerelease without a tag ([`publish.js`](https://github.com/npm/cli/blob/v11.21.3/lib/commands/publish.js)) |
| `--access public` | Not needed: new packages are public by default, and an unscoped one cannot be anything else ([`npm publish`](https://docs.npmjs.com/cli/v11/commands/npm-publish)) |
| Scan | Each version is scanned before it can be installed: about 5 minutes, "up to 15 minutes or more", without guarantee. It is then published, held for a manual review or blocked ([changelog](https://github.blog/changelog/2026-07-28-npm-publish-time-malware-scanning-and-dual-use-metadata/)) |
| Removal | Within 72 hours if no other package depends on it; later, only with a single owner and under 300 downloads a week too. A number is never free again ([policy](https://docs.npmjs.com/policies/unpublish)) |
| Public data | The username and the email address ([docs](https://docs.npmjs.com/creating-a-new-npm-user-account)). npm 11 also sends the versions of Node and npm, and the current commit of a normal clone (`gitHead`, [`normalize.js`](https://github.com/npm/package-json/blob/main/lib/normalize.js)) |

One thing we measured, with npm 11.21.3 and a fake local registry: publishing a **tarball** also sends its full path on your computer (`_resolved`), which holds the name of your session. Publishing a **folder** does not, so the commands above name folders.

Still unknown, because we found nothing about it:

- whether npm will keep seeing a claim, which has a README and no code, as acceptable content. It published this one. This is a risk, not a ban: the [terms](https://docs.npmjs.com/policies/open-source-terms) refuse packages "not functionally compatible with the npm command-line client", such as "a text document uploaded directly to the registry". A claim is a valid package that npm installs, but this is the closest rule;
- how long a manual review lasts, and whether a new account is checked more;
- where `latest` goes when the **first** version of a package has another tag. Publishing A first avoids the question.

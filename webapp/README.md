# SimpleX names webapp

The store for SimpleX names on simplex.domains: search a name, pay by card, Bitcoin or Monero (or with a prepaid code), and register it on chain to a wallet made from the buyer's name code. It follows the design in simplex-chat `plans/names-codes/` (spec, sequence diagrams and mockups).

The page talks only to the names service under `/api`, at the origin its build names (Hosting). In development that service is `dev/mock.ts`, which drives the real contracts on a local chain and reads names from them directly, as the service does over its Ethereum RPC.

## Layout

- `src/crypto/`: owner and prepaid codes, the wallet, the request key and its binding, the commitment and the signed messages, the sealed order.
- `src/flow.ts`: building an order, revealing it, a name selected for an order whose name was taken first, finding a name code's order, link edits.
- `src/api.ts`, `src/store.ts`, `src/session.ts`: the service's API, what this browser keeps, and the tab's checkout and active prepaid code.
- `src/config.ts`: what differs between deployments, the service's mode, `open` or `codes` (`src/mode.ts`, see Codes only), and the payment methods whose provider is configured, read from `GET /api/config` before the page draws; `index.html` preloads it while the modules load.
- `src/site.ts`: the values a build holds: the card page's origin, its Stripe publishable keys and the names page's origins. `MAINNET` is in a production build, `LOCAL` in any other build, the dev servers and the unit tests.
- `src/screens/`: each view's state and the reducer that moves it, with no clock, DOM, storage or network.
- `src/views/`: `shell.ts`, the frame between `index.html`'s header and its invest note and footer (`draw` puts a screen in, `kept` keeps a node a reader types into across redraws, `screen` and `outcome` build the two kinds of screen, `asStep` gives a screen the steps' frame); `chrome.ts`, the phone's menu and the header's active code; and the views: `countdown.ts` (the Wefunder links with the source a link names), `search.ts` (the search, at `/register`), `checkout.ts` (the Links, name code, Community terms and Check your order steps), `order.ts` (payment, registration and every ending) and `names.ts` (Your names, Check your code, Edit links, and the cancellation form at `/cancel`, which no page links to). `chats.ts` draws the chats a name opens, as the app's default pictures, and their popup after the app's connection alert; `links.ts` holds the link field that the Links step and Edit links share; `codes.ts` the code field of Check your code and of Check your order.
- `card/` and `src/stripe.ts`: the card page, which shows Stripe's form on its own origin (Card form). `src/card-frame.ts`: its frame in the order's page.
- `src/scan.ts` and `src/views/scan.ts`: a phone's camera reading a link's QR code into the Link field, by the browser's `BarcodeDetector` where it reads QR codes, otherwise by jsQR (Apache-2.0), which is served from the page's own origin and runs only when it first reads a frame; the service worker caches it with the rest of the build, so a page opened before a deploy still reads codes after it. The scan button shows only on a phone with a camera; a camera refused or missing says so, and Paste stays.
- `dev/`: the local chain deployment, its dummy terms (`dev/fixtures/terms/`), the server of their texts, the mock service and `start.sh`.
- `test/`: unit tests (vitest). `e2e/`: browser tests (Playwright) against the dev backend.

## Screens

Layout and frames:

- The window holds the header, the screen and the invest note.
- The footer is below the fold, as on the badges store.
- The home holds the window alone, with its own links in place of the invest note and the footer.
- The purchase steps follow one another: search, Links, Community terms for a community name,
  Check your order, and payment.
- The name key, the owner code of `src/crypto/code.ts`, is made once the Links step is passed. An order's
  pages show it on Show name key from the point the order started: Confirming your payment once its
  payment is held, and Registering; and so do the endings after them, taken, Paid not registered and
  Not registered. A registered name's page shows it too. Card payment not confirmed shows it when a payment
  is held, as Paying by card does; a closed invoice's page shows no key.
  Every screen calls it
  "name key", and "code" only a prepaid code.
- Each step is a frame of one height, as the mockup draws it: 540 px on a laptop and 640 px on a phone.
- Each screen like a step has the same frame: an order's outcome, Check your code and Edit links.
- So Back, the heading, the main button and the link under it stand at the same place on every step,
  for a name of any length.
- A step without a main button keeps its link at the link's place.
- On a laptop, a step's last link stays at least 48 px above the invest note.
- The content runs down from under the heading, so nothing above a change moves.
- The search keeps its answer's room from the start, so its headline and field never move.

Check your order and the payment screens:

- Check your order centres its box between the order and the main button.
- A notice of changed terms takes the room above the box.
- When the box would overlap the main button, as with too many attempts, the step grows below its frame
  by the overlap.
- A crypto payment keeps its content at least 12 px above its link, or within its frame when it has no link.
- Otherwise the crypto payment grows below its frame, as a part-paid Monero payment does for a long name
  on a phone. What follows the content moves down with it.
- Pay with Bitcoin, Pay with Monero and Pay by card ask to keep the page open until the name is registered.
- The card page shows this request under Stripe's note under Pay; a crypto payment shows it under its details.

Terms:

- A plain name's order waits for its buyer to agree to the general terms on Check your order.
- The words of that agreement link the terms' page at the commit that the name policy links.
- A community name's order waits for its buyer to accept its community terms on their own step.
- The community terms include the general terms.
- That step shows their text as the service fetches it by the name policy's link.
- For a link to git.simplex.chat or GitHub, that step links the commit's page.
- While the terms of a name's kind cannot be read, its search answer says that names can't be registered
  right now.

Codes:

- A community name is registered for 2 years, the years the service gives community names, even with a code
  for more. Check your order then says so.
- Check your order shows a code field only in codes-only mode.
- A prepaid code entered in Check your code registers the names the tab finds for free, until it is taken
  off in the header.
- A name code entered in Check your code finds its orders and adds them to Your names.
- Reached from an order's page, Check your code opens that order when it is one of the name code's orders,
  else the order it found.

Payment, and signing over the dispute days:

- A pay page checks its name as it opens and every 5 minutes.
- When someone has registered the name meanwhile, the note turns red and the payment's details are turned off.
- The page signs each order's registration over the dispute days of its payment, by its own table:
  120 for a card, and 14 for Bitcoin, Monero or a prepaid code.
- An order is signed so when it is placed.
- A closed order's new invoice is signed over the days of that invoice's payment.
- A name selected for a taken order is signed over the days of the order's payment.
- A registration signed again later, by the order's page or by Continue, is signed over the days of the
  payment in this browser's record of the order.
- In a record made in this browser, the payment is kept when the order is reopened with its code.
- In a record of an order made in another browser, the payment is the one the service reported.
- A service that expects other days refuses the signature. The page then says so:
  - Check your order says, for an order or a selection, that the order could not be placed.
  - A closed order's page says so of its new invoice.
  - The order's page says, after three refusals, that the name could not be signed.
  - Continue says that it did not work.

Ended orders:

- The service ends an order at its hourly check of the chain.
- The service also ends an order at its check of a mined register, when the name was unregistered before
  the register was confirmed.
- While the order's page follows the registration, it says at once that the order is ended.
- Once the order's page has stopped reading a registered order, it says so when it is next opened.
- Your names marks the order's row Cancelled.
- Edit links says that the registration was cancelled.
- Until the service ends the order, Your names shows a name unregistered on chain with its expiry date and
  the Name code button alone.
- Until the service ends the order, Edit links says that the name could not be loaded now, and reads it again
  every 5 seconds.

Motion:

- Every screen replaces the whole page between the header and the invest note.
- A new screen rises into place in 220 ms.
- The old screen goes at once, so two screens never show together.
- What a step adds, such as a search's answer, a notice or a link's profile, fades in over 180 ms.
- A change of theme eases its colours over 200 ms.
- A reader who asks for reduced motion gets none of this motion.

Christmas, on the search, until the end of 7 January 2027 by the reader's clock:

- Snow falls slowly behind the header, the search and the invest note, at up to 30 frames a second; a reader who asks
  for reduced motion sees it still.
- A Santa hat is drawn on the logo.
- A line in the room above the heading says "Get your name for Christmas", so nothing moves.
- A search open at the end of 7 January loses all three then.

## Run everything with Docker

From this directory, with Docker Compose:

```
docker compose up --build
```

The first build compiles the contracts (a few minutes). Each start deploys them to a fresh local chain, which takes about 2 minutes; the page is then on http://localhost:5173. The mock's controls are on http://localhost:8099/control/… (see below), the chain's RPC on http://localhost:8545 and the terms' texts, which the page links, on http://localhost:8098. `docker compose --profile prod up --build preview` serves a build for the dev backend on http://localhost:4173.

Open the page on `localhost`: the browser gives its crypto API only to a secure context, which plain http on any other address is not.

With the stack up, the tests run from this directory as below, against the published ports.

## Setup

Node 24 runs the dev scripts' TypeScript directly.

```
npm install
npx playwright install chromium firefox webkit
```

The backend needs two things outside this repo:

1. The contracts: [ens-contracts](https://github.com/simplex-network/ens-contracts) at the commit `ENS_CONTRACTS_COMMIT` of `dev/Dockerfile`, compiled:

   ```
   git clone https://github.com/simplex-network/ens-contracts.git && cd ens-contracts
   git checkout <ENS_CONTRACTS_COMMIT of dev/Dockerfile>
   npx pnpm@9 install --frozen-lockfile --ignore-scripts
   npx hardhat compile
   ```

2. Foundry's `anvil`, from the [release tarball](https://github.com/foundry-rs/foundry/releases). The backend runs on anvil only: Hardhat's node returns no revert data, which the mock needs to tell a taken name from a failure, so on it the balance, taken and contract browser tests fail. `start.sh` stops when a chain it waits for is not anvil, as when another chain already holds the port.

## Run

```
ENS_CONTRACTS_DIR=<ens-contracts> ANVIL=<anvil> MIN_COMMITMENT_AGE=10 dev/start.sh
npm run dev
```

`start.sh` starts anvil (one block a second) and `dev/serve-terms.ts`, which serves the files of `dev/terms/` (gitignored) on http://127.0.0.1:8098/terms/, each named by the sha256 of its bytes, so a link set earlier keeps its text. It deploys the contracts with `dev/deploy.ts`, seeds the price oracle with the launch prices ($100, $200 and $400 for 2 years at 8 or more, 7 and 6 letters), wires the name policy, which reserves `support`, `simplex` and `official`, links the dummy terms `dev/fixtures/terms/general-terms.md` and `community-terms.md`, written to `dev/terms/`, as its general terms and community terms, and lists the community names `bakers` and `bakehouse`, registers `bakery` (with links) and `harbour` (without) under the general terms and `bakehouse` (with links) under the community terms, which their holder accepts, then starts the mock on 127.0.0.1:8099. The deployment file records both links and their hashes. It prints three prepaid codes. The mock follows the store API contract (simplex-chat `plans/names-codes/2026-10-21-store-api.md`): it quotes prices from the oracle, starts every term on 1 January 2027, checks each order's owner signature and that each order and each selection of a name signs the hash of the terms of its name's kind (after `community/` for a name on the name policy's community list), refusing it with `terms_unavailable` while their text cannot be fetched, that each reveal includes its owner's acceptance of those terms, which it relays to the name policy before the register, answers the text of either current terms, fetched by the name policy's link, at `/api/terms/<hash>`, which the page shows, and gives each invoice a Bitcoin regtest or Monero stagenet address. A link's data, in a name's answer and a link's preview, is the service's: its type and read state, and of a profile read its names and picture, an address's peer type and business flag, and a channel's group type and member count, from which the page tells the app's kinds (contact, channel, business or bot) and a channel's subscribers; the mock makes a contact link whose fragment starts with `Biz` a business, `Bot` a bot, `Pic` one with a picture, `Off` one whose host it does not fetch (no profile, `unavailable`), and a contact or channel link whose fragment starts with `Unr` one whose data could not be read now (no profile, `unread`). A link the chat core cannot parse, as one whose key does not decode as base64url and encode back to itself, or a `simplex:/` link without `h`, is refused with `invalid_link` and left out of a name's answer. Of the service's rate limits the mock keeps the code limit: 10 code checks and code orders a minute per client, a client being the last address in `X-Forwarded-For` (as the service with `trust_forwarded_for` takes it), else the connection's; the browser tests give each test an address of its own. Vite serves the page on http://127.0.0.1:5173 and proxies `/api` and `/control` to the mock.

`MIN_COMMITMENT_AGE` is the seconds a registration waits after its commit; the contracts' deploy scripts use 60.

The page sends every request about a name's orders to `POST /api/names`, with the command and all its parameters in the body beside a binding (simplex-chat `plans/2026-11-29-names-request-signing/`). An Ed25519 request key signs the request, over `"SimpleX names request"` and the encoding of the session that `POST /api/session` gave, the method, the path and the body. The name code's key binds the request key with an EIP-191 signature of `"SimpleX names binding"` and the encoding of the owner, the key, the commands it may sign and its expiry; the page binds a key for an hour by the service's clock, for every command, and binds it again when 5 minutes or less are left, or more than a day after a clock change. A session the service no longer knows is answered `session_expired`, and the page asks for a new one and sends the request again. An order's link opens the order only in a browser that holds it; any other browser says that the name code is not in this browser and offers to enter it. A name code added in Check your code adds every order it opens, each older invoice leading to the order made after it; entered from an order's link, it opens that order when it is one of the code's. The mock checks the session, the request's format, the command's rate limit, the binding and the request's signature in the service's order, takes each command's limit from its old route, has none of the service's route and session limits, and keeps the old routes, which pages opened before the change send.

Each order's view in the mock contains the dispute days of its payment, 120 for a card and 14 for Bitcoin, Monero or a prepaid code, over which the mock checks the order's signed registration; for a name selected for a taken order, they are those of the order's payment. Once the name is registered, the view's `registered` phase contains the registrar's dispute end.

### Card form

The card form is a separate page, `card/`, on its own origin. The order's page shows it in a frame, so Stripe.js never runs beside the name codes in `localStorage`.

| Build | Card page |
|---|---|
| production | `https://pay.simplex.domains` |
| any other | `http://127.0.0.1:5180`, served by `npm run dev:card`; Playwright and Docker Compose start it |

The pages talk by `postMessage`:

| Order's page sends | Card page answers |
|---|---|
| `mount`: client secret, theme | `mounted`, with `standIn: true` from the stand-in, or `failed` |
| `theme` | |
| | `height`, on each change of the form's size |
| `confirm`: the frame's place | `paid`, `invalid`, `declined` or `failed` |

- The order's page takes messages only from its own frame. The card page takes them only from the names page's origins in `src/site.ts`, on any port in its dev server.
- While a payment is confirmed, the frame covers the window, transparent, with the form in its place, so Stripe's 3-D Secure overlay has the whole window. The page's scrollbar is hidden then, and the page is padded by its width, so nothing under the frame moves. Then the frame shrinks back to the form.
- The card page tries its Stripe keys in order and mounts the form with the first key that reads the PaymentIntent. If none reads it, as for another account's intent, it answers `failed`, and the order's page shows that the card form did not load.
- Stripe's form and the stand-in are in the page's font, Manrope, whose files the card page serves itself from `card/public/fonts/`. Stripe refuses font URLs that do not start with https: or data:, so in development, on http, Stripe's form draws in the fallback font; production serves the fonts over https to any origin.
- Without a Stripe key, the dev server shows a stand-in form, labelled as a test; its Pay acts as a submitted card. No build has it. The order's page keeps room for Stripe's form only, so the stand-in takes its own height.
- `VITE_STRIPE_KEY=pk_test_…` shows Stripe's own form. The browser tests set `window.stripeTestKey = "pk_test_e2e"`, which no build reads. A card can be confirmed only against the service with `sk_test_…`: the mock's client secrets are not Stripe's.
- `npm run build:card` builds the card page into `dist-card/`; the `card` job pushes it to pay.simplex.domains (CI).

### Mock controls

Tests and manual checks advance orders with `POST` requests to the mock:

| Request | Effect |
|---|---|
| `/control/settle/<invoice>` `{"paid"}` | the money that reached the invoice is confirmed: its whole amount, or the coin given in `paid`. An open invoice is paid and registration starts, and coin past the amount is credited to the order's balance; while another paid order holds the name, the order is taken instead and its price credited, as the service does; less than the amount is refused (`/control/partial` sends part). On a closed invoice the payment is late, as BTCPay keeps it: the invoice stays expired, with `paidInFull` once all of the amount arrived, the order stays unpaid, and each confirmed figure is credited to its balance once. Credit is the price's share of the coin, at the lower of the invoice's rate and the current one |
| `/control/partial/<invoice>` | half the crypto amount arrives |
| `/control/confirming/<invoice>` | the full amount is seen, not yet confirmed |
| `/control/screening/<invoice>` | an open crypto invoice of an unpaid order is paid in full and settled, and its order is in phase `screening`, holding its name, as while the service screens its payers |
| `/control/expire/<invoice>` | the invoice expires |
| `/control/overdue/<invoice>` | the invoice's rate window ends now; the next request that meets it expires it, unless money reached it |
| `/control/fail/<registration>` | the next commit fails |
| `/control/lapse/<registration>` | a committed order not signed yet runs out of time for its reveal and fails |
| `/control/unregister/<registration>` | the contracts' owner unregisters a registered order's name in its dispute period, as the guardian or the admin does for a disputed, reversed or refunded payment: the name is available to anyone at once, and the order is `ended` from then on |
| `/control/take` `{"label"}` | a rival registers the name before the waiting order, whose name is then not selected: a paid order keeps its price as its balance, and a code order keeps its code reserved, until a name is selected for the order, with a new order's checks, and paid from the balance or registered with the code; the code is accepted past its expiry until a calendar month after the take, and refused once revoked |
| `/control/refund/<invoice or registration>` `{"cents"}` | support refunds the order's whole balance, the cents given or all of it, answering the refund, or why not: `no_balance` or `balance_changed` |
| `/control/credit/<registration>` `{"cents"}` | the order's balance grows by the cents, as a later credit (a late payment) grows it |
| `/control/late/<invoice>` `{"waiting"}` | a late payment's credit waits (`crediting`, `support`), as the view's `latePayment` then says; `null` lets it go, crediting what is confirmed |
| `/control/rate` `{"btc", "xmr"}` | the coin's current rate in whole dollars; a late payment is credited at the lower of it and its invoice's rate (`null` goes back to the invoice's) |
| `/control/search` `{"chainDown", "limitSeconds", "invoiceError", "findLimitSeconds", "unsentSeconds", "unreadSeconds", "writeDelayMs", "fetchDelays"}` | the chain cannot be read, search is rate limited, the next paid order is refused (`provider_unavailable`, `rate_limited` with a wait of `MOCK_RETRY_AFTER_SECONDS`, 30 s, `catalog_changed`, `internal`; `null` clears it), finding a code's orders is rate limited, no transaction goes out for that many seconds (each is tried again every `MOCK_RESEND_MS`, 5 s, until it goes out), the registration view's own chain reads fail for that many seconds (the view names them in `unread`), every write to a registration waits that long before its check (to race two requests), or each fetch of a link's data, in a search or a preview, takes the milliseconds given for that link (`{link: ms}`, `{}` clears them; a profile that was read is kept 10 minutes and answered at once, as the service caches it, while one not read is fetched again) |
| `/control/general-terms` `{"text"}` or `{"link"}` | the owner sets the name policy's general terms to the link of this text, written to `dev/terms/`, to this link as it is, or back to the deployed link with a `null` text; an order or a selection of a name signing the old terms is refused with `terms_changed`, and the buyer of an order signed under them is asked to agree again before its reveal |
| `/control/community` `{"label", "for"}` | the name goes on the name policy's community list with what it is for, or comes off it with `null`; a registered name cannot be listed |
| `/control/community-terms` `{"text"}` or `{"link"}` | as `/control/general-terms`, for the community terms |
| `/control/edits` `{"limit"}` or `{"label", "count", "at"}` | the link edits a name gets in any 365 days, 1 to 100, as a restart with a new `[names] record_edits_per_year` would (3 at the start); or the name's counted edits, `count` of them made at `at` (unix seconds, now when left out), in place of those it has. As the service, a name with none left is refused with `409 {"type": "edit_limit", "nextAt"}` and its search answer's `found.records.edits` says when the next one returns; an edit counts once it goes out, however it ends on chain: mined, reverted or expired |
| `/control/code` `{"minLength", "years", "state"}` | issues a prepaid code |
| `/control/code/state` `{"code", "state"}` | sets a prepaid code's state, as an order elsewhere taking it or letting it go |
| `/control/mode` `{"mode"}` | `codes` refuses every name invoice with `403 {"error": "codes_only"}`, as the service with `[names] codes_only` on; `open`, the mock's mode at its start, takes them again. `GET /control/mode` answers it, and `GET /api/config` carries it to the page, as the service's does |
| `/control/sale` `{"start", "presaleHours", "saleOn", "token"}` or `{"sale": null}` | the sale, as the service with `[names] sale_start`, `presale_hours` and `testing_token` (`token`, or `null`) and the owners' `/sale` switch: before `presaleHours` before `start` a paid order without the testing token is refused with `403 codes_only`; otherwise, unless it may have its invoice and no order waits, it waits without one and answers `{"registrationId"}`. Every 500 ms the earliest 4 waiting orders that may have invoices get them: all once the sale is open (`saleOn` and past `start`), test orders from their `testingOpensAt`, at once without one, while `token` is set; one whose name another order holds is closed as cancelled. A new order of the same owner and name changes the waiting order in place, its method included. `GET /api/config` carries `names.sale`. `null` ends the sale; waiting orders stay waiting, as in the service |
| `/control/waiting-closed` `{"closedBy": "cancelled" \| "unavailable"}` | closes every waiting order with that reason, as the service does at an order's turn when another order paid for its name, and on `/unavailable` |
| `/control/clock` `{"now"}` | the mock's clock is set to `now` (unix seconds), from where it runs on, and the chain is moved forward to it; a chain already past it is refused with `409 {"error": "chain_ahead"}`. The mock's answers carry its clock in their `Date` header |
| `/control/seed` `{"seed"}` | the mock's ids, references, addresses and codes are drawn from this text from now on, the same each time, or at random again with `null` |

`GET /control/state` dumps the mock's registrations, invoices and balances.

## Test

```
npm test          # unit tests
npm run build     # type check and production build into dist/
```

The browser tests run in parallel workers, each with a backend slot of its own: a chain, its deployment and a mock, as orders on one chain go one at a time. Start as many slots as workers, with a short commitment age, quick resends and a short injected rate limit; `start.sh` runs until stopped, so the tests run from another shell:

```
ulimit -c 0
SLOTS=3 MIN_COMMITMENT_AGE=5 MOCK_RESEND_MS=1000 MOCK_RETRY_AFTER_SECONDS=2 ENS_CONTRACTS_DIR=<ens-contracts> ANVIL=<anvil> dev/start.sh
SLOTS=3 npx playwright test
FIREFOX_158=<Firefox 158 executable> SLOTS=3 npx playwright test --project=firefox158
```

`ulimit -c 0`, in each shell, keeps a browser or chain that crashes from leaving a core file. Slot i has its chain on port 8545+i, its deployment in `dev/local-chain-i.json` and its mock on 8099+i; Playwright starts its page server on 5173+i, or uses one already there. `SLOTS` sets the workers too (4 by default; WebKit's at most 2, as its frames are drawn on the CPU); against a single backend, such as Docker Compose's, run with `SLOTS=1`. A slot takes about 1 GB of memory with its browser. A long run grows each chain's memory, so restart `start.sh` between full runs.

`npx playwright test` runs the `chromium`, `firefox` and `webkit` projects in one pool; `--project=chromium` (or `firefox`, `webkit`) runs one browser. Where memory is short, run the three one after another.

The tests run with reduced motion, so screens swap at once, except one test in `e2e/track.spec.ts`, which checks that each purchase step rises in, `e2e/frames.spec.ts`, which samples each frame of the swaps and fails on a near-empty one, and the tests in `e2e/motion.spec.ts` that check the motion itself: that it runs only for a reader who has not asked for less, that a swap never shows two screens at once, that a redraw replays nothing already shown, and that controls follow a switch of theme. `e2e/frames.spec.ts` runs in Chromium and, with `FIREFOX_158`, in Firefox 158: the `firefox158` project runs only this spec and exists only when `FIREFOX_158` names a Firefox 158 or later executable, launched through Playwright's `moz-firefox` channel with its own libraries. While `FIREFOX_158` is set, a plain `npx playwright test` runs `firefox158` too. The `firefox` and `webkit` projects skip it.

`e2e/screens.spec.ts` compares the page in each of its states with committed screenshots; it runs only in the `screens` project, which exists with `SCREENS=1`, in Playwright's Docker image, as `e2e/README.md` says.

`e2e/guide.spec.ts` writes the screens of the user guide to `screenshots/guide/`; it runs only in the `guide` project, which exists with `GUIDE=1`, as `e2e/README.md` says.

With `SHOTS=1` the tests write every screen they reach to `screenshots/` (or `SCREENSHOTS_DIR`), on a desktop and a phone, light and dark; Firefox's and WebKit's go to `screenshots/firefox/` and `screenshots/webkit/`, WebKit's in light only.

The service worker is in a build only, so `e2e/offline.spec.ts` runs only against one and is skipped otherwise. The build carries the Content-Security-Policy given under Hosting, and a test fails on any violation a page reports. With slot 0 of the backend up, serve a build for the dev backend, `--mode devchain`, which holds `LOCAL` and proxies `/api` to slot 0's mock, and point the tests at it from another shell; they then run in one worker:

```
npx vite build --mode devchain && npx vite preview --host 127.0.0.1
BASE_URL=http://127.0.0.1:4173 npx playwright test e2e/offline.spec.ts e2e/track.spec.ts e2e/mode-cache.spec.ts e2e/countdown.spec.ts e2e/pages.spec.ts e2e/card.spec.ts
```

A build that asks the mock across origins runs `e2e/pages.spec.ts` the same way, with `VITE_API_ORIGIN=http://127.0.0.1:8099` at build and `API_ORIGIN=http://127.0.0.1:8099` for the tests, as CI's step "API on its own origin" does.

`e2e/mode-cache.spec.ts` serves `dist/` itself, as the store service does, and switches its mode, slows it and stops it between loads: a reload shows the mode the service gives, however slowly it answers, and the page opens offline in the last mode it gave. Its other tests follow a page left open across the switch: back in view, restored by Back, holding a name typed and not searched, and against a service whose mode flips with every answer. In Chromium the Back test launches the full Chromium build (Playwright's `chromium` channel) with its back/forward cache on; Playwright keeps that cache off in Firefox and WebKit, where the test fires the restore's `pageshow` itself. Headless browsers keep every tab in view, so the tests fire `visibilitychange` themselves.

### CI

`.github/workflows/webapp.yml` runs on pull requests and on pushes to master that change the webapp, its fonts or images:

- `unit`: `npm test` and `npm run build`.
- `e2e`, one job per browser (Chromium, Firefox, WebKit): the dev image of `dev/Dockerfile` runs `dev/start.sh` with 3 slots, 2 for WebKit, and the browser tests run against it; then the build's tests run against `vite preview` of a build for the dev backend (`--mode devchain`), and "API on its own origin" runs `e2e/pages.spec.ts` against a build that asks the mock across origins.
- `card`, on a push or dispatch on master, after `unit`:
  1. builds the card page, `npm run build:card`;
  2. pushes it to master of simplex-chat/pay.simplex.domains, keeping `CNAME` and `README.md`; GitHub Pages serves it at pay.simplex.domains, as built, without Jekyll, as the build includes `card/public/.nojekyll`;
  3. "Wait for pay.simplex.domains to serve this card page": reads https://pay.simplex.domains/ every 10 seconds until it equals the pushed `index.html`; fails after 15 minutes.
- `pages`, on a push or dispatch on master, after `unit` and `card`: deploys the production build to GitHub Pages (Hosting).

If `card` fails, `pages` is skipped, so the names page never deploys before its card page is served.

`card` pushes with the deploy key in the secret `PAY_DEPLOY_KEY` of the environment "pay.simplex.domain release", which only master can use. An owner of both repositories sets it up once:
1. Make an SSH key pair.
2. In simplex-chat/pay.simplex.domains, add the public key as a deploy key with write access.
3. In simplex-chat/simplex.domains, add the private key as the secret `PAY_DEPLOY_KEY` of the environment "pay.simplex.domain release".
4. Delete any repository secret `PAY_DEPLOY_KEY` in simplex-chat/simplex.domains.

The image's layers are cached between runs, so the contracts compile only when the Dockerfile's commits change. A failed `e2e` job prints the backend's log and uploads `test-results/`.

## Codes only

Until the full launch, names are registered only with prepaid codes. The page is the same build in both modes: it reads the mode from `GET /api/config`, which the service answers `codes` while its `[names] codes_only` is on, and `open` otherwise. Every screen but the home draws nothing between its header and footer until it has the answer, which `index.html` preloads, so it never shows one mode and then the other; the home, the countdown, shows no mode and draws at once. Offline, the service worker answers with the service's last answer, and a page with neither draws in `open` mode. In `codes` mode:

- The search's field and its button are off, greyed with a not-allowed pointer, and take no focus or Enter, until the tab holds a prepaid code; one line says names can be registered only with a code right now, and the screen's one action, Register with code, opens Check your code (`/code`).
- With a code, the search answers a name shorter than the code covers at once, without asking the service, and Check your order has no payment choices and no Pay with ETH: the tab's code pays, or, once it is taken off, a code entered in the field that takes the choices' place.
- Nothing offers a payment: a closed invoice offers no new one; refunds, Your names, restoring, link edits and order pages work as in `open` mode.
- The service answers `403 {"type": "codes_only"}` to an order for a name, the command `order` of `POST /api/names` or the old `POST /api/invoice`. A page opened before the switch meets it: Check your order then says registration is by code only for now, and a closed invoice's page says so under its button, each with a way to enter a code. The screen after it is a fresh load of the page, in codes mode.
- A page follows the service's mode while it is open (`src/views/served-mode.ts`). A load reads the mode before it draws a screen that shows it, so the page checks it again, from `GET /api/config` past the HTTP cache, only each time the tab comes back into view, and when Back or Forward restores it from the browser's cache. When the mode differs, the page loads again at once if that loses nothing: no order or change on its way, no card form, no field typed into and not kept, no terms ticked on an order's page, a tick only the page holds, and storage holding everything the tab keeps. Otherwise it loads again at its next screen. The checkout, the tab's code and the orders are in storage, so a reload keeps them. A load checks nothing after it draws, so a service whose mode flips with every answer reloads the page at most once per return to the tab.

## Payment methods and waiting orders

`GET /api/config` answers `names.methods`, the payment methods whose provider is configured; the page reads it
at load (`loadConfig` in `src/config.ts`) and offers every method when it is absent. A method not listed is disabled
and never drawn chosen, and Pay uses the buyer's method or the next listed one; with none listed, Pay is off. A closed
invoice that offers a new one says when its method is not listed, with Get a new invoice off. A disabled method or
coin link shows a tooltip on hover, tap or keyboard focus, and a disabled Pay or Get a new invoice on hover or tap
(`withTip` and `tippedAction` in `src/dom.ts`, `pointerdown` in `src/main.ts`).

- The home is the search, drawn once `GET /api/config` is read.
- An order the service answers with `{"registrationId"}` waits for its invoice: its page, `/?registration=<id>`, shows the order and its payment methods as Check your order does, with a line to keep the page open in place of Pay, and follows it; the buyer can choose another method there, and the service changes the order in its place. Cancel this order takes it out of the queue, with the `cancelWaiting` command, and the page then says that the order is cancelled. Once the order's view gives `payment.invoiceId`, the page stores it and opens the invoice at `/?order=<invoice>`; Your names reads it the same way. The page of a waiting order closed at its turn shows that its name was reserved before its invoice was ready; for one closed by `/unavailable`, it shows, as at Pay, that the name is no longer available.

## Hosting

`npm run build` writes a static site to `dist/`. The workflow's `pages` job deploys it to GitHub Pages at simplex.domains on each push to master that changes the paths the workflow watches, and on a dispatch of the workflow on master, built with `VITE_API_ORIGIN=https://api.simplex.domains`, the origin whose `/api` the page asks; a build without `VITE_API_ORIGIN` asks its own origin, as the copy in the service's image does. A build with `VITE_MOVED_TO` set to the page's address shows a line under the header on every screen: the page has moved to that address, and the name codes from Your names are entered there in Check your code. The host it is served from needs:

- `Cache-Control: public, max-age=31536000, immutable` on `/assets/*` (file names carry a content hash), `no-cache` on `index.html` and `/sw.js`, and a day or so on `/fonts/*` and `/img/*`; `no-store` on the service's `/api/*`. GitHub Pages sends `max-age=600` on every file, so for up to 10 minutes after a deploy a browser without the worker can load a cached shell whose assets the deploy replaced; the worker checks the shell past the HTTP cache.
- `/sw.js` served from the site's root, as JavaScript. It is the service worker `sw/plugin.ts` writes into the build: it keeps this build's shell and files in one cache per build, so the page and Your names open offline. The shell is network first, with no deadline, as it decides the build: the cached shell is served only when the network fails or the server answers an error, and each fresh shell that names this build's entry module replaces it. A page load of `/register`, `/code`, `/names` or `/cancel` gets the same shell. `GET /api/config`, on the page's origin or on the API's (`VITE_API_ORIGIN`), is network first too, each answer kept, so the page opens offline in the last mode the service gave; the build's files are cache first; the rest of `/api/*`, a request for `/` that is not a page load, other origins and anything else go to the network untouched. The page registers it in the production build only, past the HTTP cache. To take it out, serve a `sw.js` whose install deletes every cache and calls `self.registration.unregister()`.
- Brotli or gzip for HTML, JS, CSS and `favicon.ico`.
- A 404 for unknown paths. `/register`, `/code`, `/names` and `/cancel` are `register.html`, `code.html`, `names.html` and `cancel.html`, copies of the shell that GitHub Pages serves at those paths, and Caddy with `try_files {path} {path}.html`; the app's other routes live in the hash and the query. `404.html` is a copy of the shell too, which GitHub Pages serves for an unknown path, so it opens the search.
- The page's policy, which the build writes into a production build as the first element of its head, `<meta http-equiv="Content-Security-Policy">`: `default-src 'self'; script-src 'self' 'sha256-i5ar+ITNdQiucbmin4/AN6DAY5LbAWeq3at+RiFoUoY=' 'sha256-lxURZtAGLIPkeIfIfFjl4UIJp4ElJWSbFqE1ktKB8hk=' 'sha256-JBoZYwUwSpbUWhdYRqgZX6lBfXYjCGbiFhbuNk+tMkU='; frame-src https://pay.simplex.domains; connect-src 'self' <VITE_API_ORIGIN> https://api.simplex.chat; img-src 'self' data:; style-src 'self'; base-uri 'none'; form-action 'none'` (the hashes are index.html's inline font preload, theme and first frame scripts, and change with them). The specs that CI runs with `BASE_URL` at `vite preview` (CI) report no violation in Chromium, Firefox and WebKit, with the card page framed. Stripe's real form and 3-D Secure in the card page were checked against a Stripe sandbox in Chromium, Firefox and WebKit on 2027-01-01; Stripe loads the form's font only over https, so Manrope in it shows on pay.simplex.domains. A meta policy cannot forbid framing, so a page loaded in another page's frame draws only a line to open it in its own tab. A host that sends headers adds `Content-Security-Policy: frame-ancestors 'none'`, `Strict-Transport-Security: max-age=63072000; includeSubDomains`, `X-Content-Type-Options: nosniff` and `Cross-Origin-Opener-Policy: same-origin-allow-popups`.
- The service's `/api` on another origin answers the page's origin with `Access-Control-Allow-Origin` and `Access-Control-Expose-Headers: Date, Retry-After`, which the page reads, and a preflight with `Access-Control-Allow-Methods: GET, POST` and `Access-Control-Allow-Headers: content-type, simplex-session, simplex-signature`. The mock answers so, and also allows `x-forwarded-for`, which the browser tests send to be clients of their own; the workflow's step "API on its own origin" runs `e2e/pages.spec.ts` against a build that asks the mock across origins.
- Stripe.js runs only in the card page, on its own origin. The names page's CSP admits no Stripe host and frames only the card page.
- The card page holds the Stripe publishable keys, in `src/site.ts`. To move to another Stripe account:
  1. release the card page with the new key added;
  2. switch the service to the new account;
  3. once the old account's open card invoices have closed, release the card page without the old key.
- The service creates each PaymentIntent with `allowed_payment_method_types: ["card"]`. The card page turns off Apple Pay, Google Pay and Link and mounts the form in the tabs layout, which for a card alone draws its fields at once, and the order's page keeps room for the card form alone, by the box's width: 172 px in a box of 599 px or more, and 261 px in a narrower one. These are the greater of the heights measured against a Stripe sandbox with the form in Manrope, in Chromium and Firefox: 167 and 172 px with the number, expiry and CVC in one row, which Chromium draws from a 599 px box and Firefox from a 592 px one, and 253 and 261 px with them in two rows, so in Firefox a box of 592 to 598 px holds 89 px more than its form. WebKit, measured in the fallback font only, draws 169 and 255 px, in one row from a 599 px box. A form with a postal code field, as for the United States, is taller, 338 to 350 px on phones, and grows the box. The card page never scrolls, so no scrollbar of its frame narrows the form. A form that fails to load, or has not loaded after 20 s, leads to the card-not-confirmed page.
- `/manifest.webmanifest` as `application/manifest+json`. With the service worker it makes the site installable as an app; its icons in `img/` are rendered from the SimpleX symbol by `node dev/app-icons.mjs ../img/simplex-symbol-light.svg ../img`.

## Not decided or not built

- The mock is a development fixture, not the service: it keeps everything in memory and moves no money.

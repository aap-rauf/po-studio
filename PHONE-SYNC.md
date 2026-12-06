# Phone sync on GitHub Pages

Open a PO and choose **Phone scans**. Scan the QR once for this desktop and store. Paired phones follow the active PO in that desktop tab while the store stays the same. Scanning the current QR on another phone replaces the linked phone across this desktop browser. Changing stores retires the old pairing, including when switching back. Pending edits stay with their original PO and resume when it is reopened and paired. Separate desktop browsers have separate pairings.

The desktop accepts changes while that PO is open. The phone keeps pending changes locally and retries when the desktop returns. The desktop records an operation ID alongside each applied change before sending confirmation. Adds increase the current quantity. Edits set it to the entered value, and deletes remove the row. For simultaneous edits, the desktop applies operations in arrival order. Save the PO as a draft so it can be reopened after the desktop tab closes.

The published pages under `docs/` use PeerJS signaling and WebRTC data channels. The public signaling service introduces peers. Network conditions determine whether they can communicate directly. Scan sync requires no Google Sheet or Apps Script deployment. The existing store-directory import is independent.

## Restricted networks

PO Studio includes an optional Cloudflare Worker in `relay/` for the owner's Metered account. The web app stays on GitHub Pages. One Worker serves both desktop and phone. Set an acceptable relay usage limit with Metered before enabling public access. This endpoint is designed for a public scanner: origin checks and rate limits reduce casual reuse, but do not authenticate staff or cap TURN bandwidth. For staff-only access, integrate your identity provider before rollout.

From `relay/`, sign into the owner's Cloudflare account with `npx wrangler@4 login`, deploy with `npx wrangler@4 deploy` (allow the RELAY KV namespace to be provisioned), then set `METERED_DOMAIN` and `METERED_SECRET` using `npx wrangler@4 secret put METERED_DOMAIN` and `npx wrangler@4 secret put METERED_SECRET`. Enter the Metered hostname without a scheme or path. The scheduled Worker creates a 48-hour credential, rotates it daily and allows three minutes for propagation. First startup can take about eight minutes after the schedule is active. Set `poIceEndpoint` to the deployed Worker's HTTPS URL ending in `/ice`, bump the peer-options asset version in both pages and the scanner cache, then publish. Verify the published site with two fresh browsers forced to use relay before announcing availability. Staff do not configure their browsers.

Provide a TURN relay for networks that block direct WebRTC connections. Set `poIceEndpoint` in `docs/scan/peer-options.js` to an HTTPS endpoint you control. Both browsers request an RTC configuration when starting their peer. Return JSON with an `iceServers` array containing STUN and TURN entries, with short-lived TURN usernames and credentials. Configure your credential issuer for the Pages origin and your intended users, and keep the provider's master key on the server. Verify relay-only connections from your store network before rollout.

## Existing phones

Open **Phone scans** and scan a new QR to switch an existing phone from the sheet-backed scanner. Finish any pending scans in the old workflow before switching. The direct scanner keeps its pairing and operation queue under separate browser storage keys.

## Legacy standalone Node service

This Node service hosts the desktop PO Studio page and a small phone scanner page. The phone submits only a barcode and quantity; the desktop browser resolves the barcode against its own catalog and adds the item to the currently selected store's open PO. The server keeps pairing tokens and pending scan events in memory and expires them automatically. It does not store the product catalog, store list, or saved drafts.

## Free hosted setup on Render

The repository includes a Render Blueprint in `render.yaml` configured for Render's Free web service.

1. Keep the GitHub repository private because the app HTML contains your store and product catalog.
2. In Render, choose **New → Blueprint**, connect `aap-rauf/po-studio`, and apply the Blueprint from `main`.
3. When prompted, set `APP_PASSWORD` to a private passphrase of at least 16 characters. Do not add `PUBLIC_BASE_URL`; Render provides its HTTPS URL automatically.
4. Wait until the service is live, then open its `onrender.com` URL on the desktop and sign in. Select a store, choose **Pair phone**, and scan the QR with your phone.

This costs $0/month while you stay within Render's Free allowances. Render Free web services sleep after 15 minutes without inbound traffic and take about a minute to start when the next request arrives. They can also restart at any time. The pairing session and in-flight scans are held in server memory, so a sleep or restart ends the current phone pairing; create a new QR code and reconnect. The phone's next request after sleep may be delayed while the service starts. Keep the Render dashboard open to monitor usage. Render provides 750 free instance hours per workspace per calendar month. If you do not add a payment method, exceeding included bandwidth or build limits suspends the relevant service/build instead of charging you. These limits make Free suitable for trying the workflow or intermittent, low-volume use, but not business-critical always-on service. Render itself says Free instances are not for production applications.

To deploy on another Node host, set the start command to `npm start`, set `APP_PASSWORD` to a private passphrase of at least 16 characters, and set `PUBLIC_BASE_URL` to the service's public HTTPS origin, for example `https://po-sync.example.com`. The host must support long-lived Server-Sent Events. Both devices connect out to the host, so the desktop does not need router port forwarding. No Google account or spreadsheet is used.

Open the hosted root URL on the desktop, choose a store, then select **Pair phone**. Scan the displayed QR with the phone's camera. The phone page requests camera permission and sends each barcode/quantity to the desktop PO. Keep the desktop PO Studio tab open while scanning.

The desktop PO page is password protected because its HTML contains the product and store catalog. The QR link is a separate temporary bearer link. Pairing is available for five minutes; an active phone session expires after inactivity or at the end of the workday. Closing pairing invalidates the link. The host relays temporary barcode/quantity events, so use a host you trust. The catalog, stores, and saved drafts stay in the desktop browser's local storage.

## Local development

Run `npm install`, set `APP_PASSWORD`, and run `npm start`. For hosting outside Render, also set `PUBLIC_BASE_URL`. Camera pairing requires an HTTPS origin. The local HTTP URL is suitable for checking that the desktop page and health route load; it is not sufficient for phone camera pairing.


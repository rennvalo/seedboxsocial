# SeedBoxSocial

A retro public-access TV channel and home-video sharing club. Members "drop a reel" straight from their browser, other members' browsers become **Live Boxes** that pass chunks along, and a three-tier connection waterfall keeps playback working from home Wi-Fi all the way down to a hotel captive portal.

Everything runs in Docker. Nothing needs to be installed on the host besides Docker itself.

```
seedboxsocial/
├── apps/web/                 React 19 + Tailwind v4 (Vite) frontend
│   ├── src/lib/p2p.js        SeedBox engine: P2P client, route detection, heartbeats
│   ├── src/lib/networkCheck.js  STUN / TURN-443 / WSS self-test + tier classifier
│   ├── src/lib/mp4Inspect.js In-browser MP4 (H.264/AAC) validator
│   ├── src/lib/demo.js       Demo / Simulated Signal Mode
│   ├── src/components/       CRT player, telemetry bar, SMPTE dead air, Drop a Reel…
│   └── src/pages/            Broadcast Guide, Deck, Profile, Signal Check
├── services/api/             Express 5 + SQLite (node:sqlite) metadata API
│   ├── src/schema.sql        Database schema
│   ├── src/turn.js           Time-limited HMAC TURN credentials
│   └── test/                 node:test suite
├── services/signal/          WebSocket signaling service (wss:// on 443)
├── deploy/
│   ├── caddy/                Caddyfile + production web image
│   ├── edge/                 nginx SNI router: one IP, one port 443, web + relay
│   └── coturn/               turnserver.conf
├── e2e/                      Playwright tests with real Chrome decks
├── scripts/check-naming.mjs  Network-safe naming check
├── docker-compose.yml        Default: production app + Cloudflare Tunnel
├── docker-compose.dev.yml    Development stack (+ "relay" and "e2e" profiles)
├── docker-compose.prod.yml   Alternative: own public IP, coturn on 443
└── .env.example
```

## Run it (Cloudflare Tunnel)

With `CLOUDFLARE_TUNNEL_TOKEN`, `APP_DOMAIN` and `SIGNAL_DOMAIN` set in `.env`, start everything, tunnel included, with:

```sh
docker compose up -d --build
```

Check that the tunnel connected with `docker compose logs -f cloudflared` (look for `Registered tunnel connection`), and stop it all with `docker compose down`. Each container restarts on its own after a reboot until you run `down`. More details are under [Option A](#option-a-cloudflare-tunnel-docker-composeyml) below.

## Quick start (local development)

```sh
docker compose -f docker-compose.dev.yml up --build
```

Open http://localhost:5173. The dev app starts in **Demo / Simulated Signal Mode** (toggle in the header), which simulates Live Boxes, telemetry and the four network scenarios (Home Wi-Fi, Cafe Wi-Fi, Airport Captive Portal, Nobody Home) with a generated test-card broadcast, so you can see every state without peers or a relay.

Turn Demo Signal off to use real decks: get a member card, drop an MP4, then open the watch link in a second browser (or a private window) to watch it stream between the two tabs.

Optional local TURN relay for testing the cafe tier:

```sh
DEV_TURN_URLS='turn:localhost:3478?transport=udp,turn:localhost:3478?transport=tcp' docker compose -f docker-compose.dev.yml --profile relay up -d
```

## Tests

All tests run in containers, against the dev stack.

```sh
docker compose -f docker-compose.dev.yml run --rm --no-deps api npm test      # API: credentials, reels, heartbeats, badges
docker compose -f docker-compose.dev.yml run --rm --no-deps signal npm test   # signaling: offer/answer relay, no stats page
docker compose -f docker-compose.dev.yml up -d && docker compose -f docker-compose.dev.yml --profile e2e run --rm e2e   # real Chrome
```

The e2e suite generates two H.264/AAC test reels with ffmpeg, then:

1. **Tier 1**: a creator deck drops a reel and a second deck streams it over a direct WebRTC connection (badge shows *Home Direct P2P*).
2. **Tier 2**: the browser gets a relay allocation from coturn with the API's time-limited credentials (runs when the relay profile is up).
3. **Tier 3**: the creator closes their tab and a viewer still plays the reel from an HTTP mirror (badge shows *Jukebox HTTPS Stream*).
4. **Dead Air**: a reel with no boxes and no Jukebox shows SMPTE bars and the *Ping Creator to Spin Up* button.

Network-safe naming check (titles, meta tags, routes, built asset names, hostnames):

```sh
docker compose -f docker-compose.dev.yml run --rm --no-deps -v "$PWD:/repo:ro" -w /repo api node scripts/check-naming.mjs /repo
```

## How streaming works

| Tier | When | How |
|------|------|-----|
| **1 · Home Direct P2P** | Open home or mobile networks | Browser-to-browser WebRTC data channels. STUN only, zero server bandwidth. Browser builds use WebRTC and HTTPS only, never desktop-style TCP/UDP ports. |
| **2 · Cafe TLS Relay (443)** | Symmetric NAT, UDP blocked | Same WebRTC session, but ICE falls back to `turns:relay.<domain>:443?transport=tcp`, which looks like ordinary HTTPS to the firewall. Credentials are HMAC-SHA1 and expire (default 6h). |
| **3 · Jukebox HTTPS Stream** | Captive portals, or nobody online | Reels with a 24/7 Jukebox Slot carry a `ws=` web seed. The player pulls byte ranges over plain HTTPS. |

A few details make the waterfall work in practice:

* **Signaling** happens over one `wss://signal.<domain>` socket on 443.
* **Tape labels.** When a creator drops a reel, the browser fingerprints it locally and the API stores only the small piece index (the "tape label", verified against the info hash). Viewers load it from `/api/reels/:slug/tape-label`, so they can start pulling from a Jukebox mirror right away, even with zero peers online. No video bytes ever touch the API.
* **Route badge.** Every second the deck reads `RTCPeerConnection.getStats()` for each connected peer (relay vs direct candidate pair) and checks for web-seed connections, then shows what is *actually* carrying chunks.
* **Network self-test.** On load the app calls `/api/network-check` (probe targets plus fresh relay credentials) and probes STUN (including a symmetric-NAT check), TURN on 443, and the WSS socket from the browser. The header badge and the **Signal Check** page show the verdict.
* **Live boxes.** Every deck heartbeats `/api/boxes/heartbeat` every 15s with its route and byte counters. A box drops out after 45s of silence, and the counters feed each member's Share Ratio.

### Jukebox mirrors

A mirror must serve the **byte-identical** file with HTTP range requests and CORS:

```
Access-Control-Allow-Origin: https://seedboxsocial.com   (or *)
Access-Control-Allow-Headers: Range, Cache-Control
Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges
```

The `Cache-Control` entry matters: the player's web-seed requests send that header, so a mirror that only allows `Range` fails its CORS preflight. The e2e tests caught this. S3, R2, B2 and most static hosts can be set up this way.

The "Simulated paid slot" option exists for demos. Nothing is charged, no file leaves the creator's machine, and it only broadcasts in Demo Signal mode.

## Production deployment

There are two ways to deploy: behind a **Cloudflare Tunnel** (no open ports, recommended for a home server) or on a server with its **own public IP**.

### Option A: Cloudflare Tunnel (`docker-compose.yml`)

1. In the Cloudflare dashboard (Zero Trust → Networks → Tunnels), create a tunnel and copy its token (the string after `--token`).
2. Under the tunnel's **Public hostnames**, point both `APP_DOMAIN` and `SIGNAL_DOMAIN` (e.g. `signal.seedboxsocial.com`) to `HTTP` → `web:80`.
3. Configure and start:

```sh
cp .env.example .env      # set APP_DOMAIN, SIGNAL_DOMAIN, CLOUDFLARE_TUNNEL_TOKEN
docker compose up -d --build
```

The `cloudflared` service runs the same thing as `docker run cloudflare/cloudflared:latest tunnel --no-autoupdate run --token …`. It reads the token from `TUNNEL_TOKEN`, so the token never shows up in the command line. Cloudflare serves HTTPS on 443 at its edge, Caddy (`deploy/caddy/Caddyfile.tunnel`) serves plain HTTP inside the tunnel and routes the signal hostname to the signal service, and WebSockets pass through the tunnel. Nothing is published to the internet. `http://localhost:8080` is a local-only check port.

**The relay in tunnel mode.** A Cloudflare Tunnel only carries web traffic (HTTP and WebSockets). It cannot carry TURN, which browsers speak as their own protocol over TCP/TLS or UDP. So in tunnel mode:

* **Tier 1** (direct P2P) and **Tier 3** (Jukebox HTTPS) work as normal, and signaling stays on `wss://signal.<domain>` on 443.
* **Tier 2** (Cafe TLS Relay) is off by default (`TURN_URLS` empty). Viewers on restrictive Wi-Fi fall back to a reel's Jukebox mirror, or to Dead Air.

To keep Tier 2, the relay has to run somewhere directly reachable. One option is a managed TURN service such as Cloudflare's TURN service, which offers TLS on 443. Another is coturn on a host with open ports, using the `coturn` service and `turnserver.conf` from Option B.

### Option B: Own public IP (`docker-compose.prod.yml`)

1. DNS: point `APP_DOMAIN`, `www.APP_DOMAIN`, `SIGNAL_DOMAIN` and `RELAY_DOMAIN` at the server.
2. Firewall: open `80/tcp`, `443/tcp`, `443/udp`, `3478/tcp+udp`, and the relay range (`49160-49400/udp` by default).
3. Configure and start:

```sh
cp .env.example .env      # set domains, PUBLIC_IP, a long random TURN_SECRET
docker compose -f docker-compose.prod.yml up -d --build
```

Everything public shares port 443:

```
 :443/tcp ─► edge (nginx stream, SNI peek, no decryption)
              ├─ relay.<domain> ──► coturn:5349   TURN over TLS  (turns:…:443)
              └─ everything else ─► caddy:443     (PROXY protocol keeps client IPs)
                                     ├─ <domain>          static app + /api → api:4000
                                     └─ signal.<domain>   wss:// → signal:4100
 :443/udp ─► caddy (HTTP/3)        :80 ─► caddy (ACME + redirect)
 :3478    ─► coturn (STUN / TURN udp+tcp)
```

Caddy obtains the certificate for `relay.<domain>` over HTTP-01 and coturn reads it from the shared `caddy_data` volume. coturn starts as root only to read the key, then drops to `nobody`. After the first boot, or after a renewal, restart coturn so it picks up the certificate: `docker compose -f docker-compose.prod.yml restart coturn`. A weekly cron of that command is enough.

### Operational notes

* **SNI.** Routing TURN-over-TLS on the shared 443 relies on browsers sending SNI for `turns:` hostnames, which current Chrome, Edge, Firefox and Safari do. If you would rather not depend on it, give the relay its own IP address and publish coturn's `5349` on that IP's 443 directly.
* **Pinning.** `coturn/coturn:latest`, `nginx:stable-alpine` and `caddy:2-alpine` are floating tags. Pin digests for reproducible deploys.
* **Relay safety.** `turnserver.conf` refuses to relay into private and link-local ranges and sets per-user and total quotas.
* **Signal origins.** `SIGNAL_ALLOWED_ORIGINS` restricts which web origins can open signaling sockets.
* **Large files.** Creators' browsers hold the reel in memory while spinning it, so very large tapes (several GB) are better served with a Jukebox mirror.

## Network-safe naming

The brand is SeedBoxSocial, but flagged words never appear in hostnames (`signal.`, `relay.`), URL paths (`/watch`, `/member`, `/api/reels`, `/api/boxes`), page titles, meta tags, or built asset names. The P2P engine chunk ships as `/assets/deck-engine-<hash>.js` and the stream worker as `/deck-worker.js`. `scripts/check-naming.mjs` enforces this.

Two caveats:

* In **dev mode**, Vite serves dependencies from `/node_modules/...` paths that include the library's package name. Production builds don't.
* The stream worker answers `<origin>/webtorrent/...` URLs (the library's fixed prefix) entirely inside the browser. Those requests never reach the network.

## API reference

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/network-check` | Probe targets + ICE servers with fresh relay credentials |
| GET | `/api/turn-credentials` | Time-limited TURN username/credential |
| POST | `/api/members` | Get a member card `{handle, displayName}` → `{member, token}` |
| GET | `/api/me` | Your card + pending "spin up" pings |
| POST | `/api/me/spin-requests/ack` | Dismiss pings |
| GET | `/api/members/:handle` | Profile, badge, share ratio, reels |
| GET | `/api/reels` | Broadcast Guide listing with live signal |
| GET | `/api/reels/:slug` | One reel |
| GET | `/api/reels/:slug/tape-label` | Piece index (binary) |
| POST | `/api/reels` | Publish reel metadata (auth) |
| DELETE | `/api/reels/:id` | Pull a reel off the air (creator) |
| POST | `/api/reels/:id/spin-requests` | Ping Creator to Spin Up |
| POST | `/api/boxes/heartbeat` | Live box heartbeat `{reelId, role, route, upBytes, downBytes}` |
| POST | `/api/boxes/sign-off` | Box leaving (sendBeacon) |

Auth is a bearer token from `POST /api/members`, kept in the browser's localStorage.

## Share Ratio badges

| Badge | Ratio (shared ÷ received) |
|---|---|
| Fresh Tape | under 1 MB moved |
| Signal Vampire | < 0.5 |
| Basement Broadcaster | 0.5 – 1.5 |
| Neighborhood Jukebox | 1.5 – 4 |
| Public Access Legend | 4+ |

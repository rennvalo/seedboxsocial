# SeedBoxSocial

A retro public-access TV channel and home-video sharing club. Members "drop a reel" straight from their browser, other members' browsers become **Live Boxes** that pass chunks along, and a three-tier connection waterfall keeps playback working from home Wi-Fi all the way down to a hotel captive portal.

Everything runs in Docker. Nothing needs to be installed on the host besides Docker itself: builds, databases, tests, even git and ffmpeg run in containers.

**Contents**

1. [Using the site](#1-using-the-site)
2. [Running the live site (Cloudflare Tunnel)](#2-running-the-live-site-cloudflare-tunnel)
3. [Day-to-day operations](#3-day-to-day-operations)
4. [Local development](#4-local-development)
5. [Tests](#5-tests)
6. [Troubleshooting](#6-troubleshooting)
7. [How streaming works](#7-how-streaming-works)
8. [Other deployment option: own public IP](#8-other-deployment-option-own-public-ip)
9. [Reference](#9-reference): project layout, configuration, API, badges, naming

---

## 1. Using the site

### The big idea

Videos are not uploaded to the server. When you drop a reel, your browser fingerprints the file and keeps it in the open tab. Viewers' browsers pull chunks straight from yours (and from each other), so **a reel plays only while at least one browser that has it is online**, unless the reel has a 24/7 Jukebox Slot.

| Term | Meaning |
|---|---|
| **Live Box / Active Deck** | A browser tab that has a reel loaded and is sharing it |
| **Spinning the Reel** | Sharing chunks of a reel with other members |
| **Dead Air / Box Offline** | Nobody who has the reel is online right now |
| **24/7 Jukebox Slot** | An always-on HTTPS copy of the file, so the reel plays even when no Live Box is online |

### Get a member card

Click **Get a Member Card** (top right), pick a handle (3 to 24 letters, numbers or underscores) and an optional display name. There are no passwords or emails: the card lives in that browser's storage.

> Your card is tied to that one browser. Clearing site data or using a different browser means getting a new card with a new handle, because handles cannot be reused. Your old reels stay listed under the old handle.

### Watch a reel

1. The **Broadcast Guide** (home page) lists every reel with its live signal: `4 Live Boxes · Strong Signal`, or `0 Boxes · Off-Air`.
2. Click a reel to open its **Deck**. The screen shows `TUNING_` while it finds Live Boxes, then plays.
3. The **telemetry bar** under the player shows how the video is reaching you:
   * **Home Direct P2P**: straight from another member's browser.
   * **Cafe TLS Relay (Port 443)**: through the encrypted relay, because your Wi-Fi blocks direct connections.
   * **Jukebox HTTPS Stream**: from the reel's 24/7 Jukebox copy.
   * It also shows connected boxes, download and upload speed, and progress.
4. **Keep Box Spinning**: turn it on to keep sharing the reel from your tab after you leave the Deck page. It stops when you close the tab.
5. Player controls: **Tracking** (the retro "auto-adjust" gag), **Scanlines**, **CRT** bezel on/off, and fullscreen. Keyboard: `space` play/pause, `t` tracking, `f` fullscreen.

If nobody has the reel loaded and it has no Jukebox, after about 9 seconds you get SMPTE color bars and *Technical Difficulties*. Click **Ping Creator to Spin Up**: the creator sees a ringing phone on their profile next time they visit.

### Share your own video (Drop a Reel)

1. Click **⏏ Drop a Reel** and drag in an MP4, or click to browse.
2. The browser checks the file. It must be **MP4 with H.264 video and AAC audio**; anything else is rejected with the reason. See [Converting a video](#converting-a-video-that-gets-rejected) if yours is rejected.
3. Fill in the title, the liner notes and a format tag (*VHS Rip*, *MiniDV*, *Camcorder*, *Home Movie*…).
4. Optional **24/7 Jukebox Slot**:
   * **My HTTPS mirror**: paste an `https://` link to the **byte-identical** file hosted somewhere (S3, R2, B2, any static host). It must allow range requests and CORS; see [Jukebox mirrors](#jukebox-mirrors).
   * **Simulated paid slot**: for demos only. Nothing is charged, and it only plays in Demo Signal mode.
5. Click **◎ Spin the Reel**. The browser fingerprints the file (big files take a minute), and only the title, tags and the small "tape label" go to the server.
6. The **On Air** panel shows connected viewer decks and upload speed. Use **Copy watch link** to share it.

**Keep that tab open.** It is the reel's first Live Box. Closing the panel is fine ("Close (keeps spinning)"), but closing the tab or the browser takes the reel off the air unless a viewer is still spinning it or it has a Jukebox mirror.

### Bring a reel back on the air

After a restart or a closed tab, open your profile (your handle, top right). Each of your reels has **Spin Up (load the tape)**: choose the **same original file, with the same file name** and the reel is live again. A renamed file, a re-exported copy or a different file will not match. **Pull off air** removes a reel from the guide.

### Profile and Share Ratio

Your profile shows your badge and your **Share Ratio**: bytes you shared divided by bytes you received. Creators' own uploads count as shared; the copy of their own file does not count as received.

| Badge | Share Ratio |
|---|---|
| Fresh Tape | less than 1 MB moved so far |
| Signal Vampire | below 0.5 |
| Basement Broadcaster | 0.5 to 1.5 |
| Neighborhood Jukebox | 1.5 to 4 |
| Public Access Legend | 4 or more |

### Signal Check and Demo Signal

* The chip in the header (**Open Wi-Fi**, **Restricted Wi-Fi**, **Locked-Down Wi-Fi**) is the result of the network self-test that runs when the page loads. Click it, or **Signal Check**, for the details of each probe.
* **Demo Signal** (header toggle) simulates Live Boxes, telemetry and four network scenarios (Home Wi-Fi, Cafe Wi-Fi, Airport Captive Portal, Nobody Home) with a generated test-card broadcast. It is for showing the UI without real peers. Turn it **off** to watch real reels.

### Browser support

Current Chrome, Edge, Firefox and Safari. On browsers that can't stream progressively, the deck downloads the whole reel first and then plays it. Very large files (several GB) are held in the creator's memory, so a Jukebox mirror is better for those.

---

## 2. Running the live site (Cloudflare Tunnel)

This is the default: a plain `docker compose up` starts the app **and** the Cloudflare Tunnel. No router ports need to be opened.

### What you need

* Docker with Compose v2. On this Windows machine Docker lives inside WSL, so **run every command in a WSL (Ubuntu) terminal** from the project folder:
  ```sh
  cd /mnt/c/Users/Renn/Projects/seedboxsocial
  ```
* A domain on Cloudflare, and a Cloudflare Tunnel.

### One-time setup

1. **Create the tunnel.** Cloudflare dashboard → Zero Trust → Networks → Tunnels → *Create a tunnel* (type Cloudflared). On the install page, copy the long token after `--token`. You do not need to run the command it shows.
2. **Add two public hostnames** to the tunnel, both pointing to the same service:

   | Public hostname | Service |
   |---|---|
   | `seedbox.example.com` (the app) | `HTTP` → `web:80` |
   | `seedbox-signal.example.com` (signaling) | `HTTP` → `web:80` |

   The service is `web:80`, not `localhost` and not `5173`. Inside Docker, `web` is the app container. Use one-level hostnames (`seedbox-signal.example.com`, not `signal.seedbox.example.com`), because Cloudflare's free certificate does not cover deeper subdomains. Keep the names free of words like *torrent* or *tracker* so public Wi-Fi filters don't block them.
3. **Create `.env`** from the template and fill it in:
   ```sh
   cp .env.example .env
   ```
   ```ini
   APP_DOMAIN=seedbox.example.com
   SIGNAL_DOMAIN=seedbox-signal.example.com
   CLOUDFLARE_TUNNEL_TOKEN=eyJh...your token...
   ```
   Leave `PUBLIC_SIGNAL_URL` and `SIGNAL_ALLOWED_ORIGINS` commented out: they follow the two domains. `.env` is git-ignored; never commit it or paste the token anywhere else.

### Build and start

```sh
docker compose up -d --build
```

The first build takes a few minutes. Then check:

```sh
docker compose ps                       # api, signal, web, cloudflared all "running"
docker compose logs cloudflared | grep -i "registered tunnel connection"
```

Open `https://seedbox.example.com`. You can also check the app without the tunnel at http://localhost:8080 (local only).

The containers restart automatically, including after a reboot once Docker is running, until you stop them with `docker compose down`.

### Try it from two devices

1. On device A, get a member card and drop a small MP4 (a 10 to 30 second clip is ideal).
2. Copy the watch link and open it on device B (a phone on the same Wi-Fi, or one on mobile data).
3. Device B should play within a few seconds, with the route badge showing **Home Direct P2P**.

---

## 3. Day-to-day operations

All commands run from the project folder in a WSL terminal.

| Task | Command |
|---|---|
| Start (or apply `.env` changes) | `docker compose up -d` |
| Rebuild after code changes | `docker compose up -d --build` |
| Stop everything | `docker compose down` |
| Status | `docker compose ps` |
| Follow all logs | `docker compose logs -f` |
| One service's logs | `docker compose logs -f api` (or `signal`, `web`, `cloudflared`) |
| Restart one service | `docker compose restart cloudflared` |
| Health check | open http://localhost:8080/api/health |
| Update base images | `docker compose pull && docker compose up -d --build` |

### Data and backups

Members, reel listings and heartbeats live in a SQLite database in the Docker volume `seedboxsocial_reel_data`. Video files are never stored on the server.

Back up the database:

```sh
docker run --rm -v seedboxsocial_reel_data:/data -v "$PWD":/backup alpine \
  tar czf /backup/reel-data-backup.tgz -C /data .
```

Restore it (stop the stack first):

```sh
docker compose down
docker run --rm -v seedboxsocial_reel_data:/data -v "$PWD":/backup alpine \
  sh -c "rm -rf /data/* && tar xzf /backup/reel-data-backup.tgz -C /data"
docker compose up -d
```

**Start over with an empty database** (deletes every member and reel; this cannot be undone):

```sh
docker compose down -v
```

The 8 demo listings come back on the next start while `SEED_DEMO=true`. Set `SEED_DEMO=false` in `.env` to start with an empty guide.

### Converting a video that gets rejected

Re-encode it to web-ready H.264/AAC MP4 with ffmpeg in a container. Put the file in a folder such as `samples/` (git-ignored):

```sh
docker run --rm -v "$PWD/samples":/work linuxserver/ffmpeg \
  -i /work/input.mov -c:v libx264 -preset medium -crf 22 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart /work/output.mp4
```

Make a small test clip (20 seconds of color bars with a tone):

```sh
docker run --rm -v "$PWD/samples":/work linuxserver/ffmpeg \
  -f lavfi -i smptebars=size=1280x720:rate=30 -f lavfi -i sine=frequency=440 \
  -t 20 -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart /work/test-reel.mp4
```

### Git

The project folder is a git repository (branch `main`, no remote). Git runs in a container too, for example:

```sh
docker run --rm -v "$PWD":/repo -w /repo --entrypoint sh alpine/git \
  -c 'git config --global --add safe.directory /repo && git log --oneline -10'
```

`.gitignore` keeps out `.env`, `node_modules`, builds, databases, `samples/`, `*.mp4` and test output.

---

## 4. Local development

The dev stack is separate from the live site (its own containers, database and fixed dev settings, so `.env` never leaks in):

```sh
docker compose -f docker-compose.dev.yml up --build
```

| URL | What |
|---|---|
| http://localhost:5173 | Web app with hot reload |
| http://localhost:4000/api/health | API |
| ws://localhost:4100 | Signal service |

Source folders are mounted into the containers, so edits to `apps/web/src`, `services/api/src` and `services/signal/src` reload automatically. Changes to a `package.json` need `--build`.

To see real P2P locally: turn Demo Signal off, get a member card, drop an MP4, then open the watch link in a second browser or a private window.

Optional local TURN relay, for testing the Cafe tier:

```sh
DEV_TURN_URLS='turn:localhost:3478?transport=udp,turn:localhost:3478?transport=tcp' \
  docker compose -f docker-compose.dev.yml --profile relay up -d
```

Stop the dev stack with `docker compose -f docker-compose.dev.yml down`.

**Adding an npm dependency** (lockfiles are generated in a container):

```sh
docker run --rm -v "$PWD/apps/web":/app -w /app node:24-slim npm install --package-lock-only some-package
docker compose -f docker-compose.dev.yml up -d --build web
```

---

## 5. Tests

All tests run in containers against the dev stack.

```sh
# API: credentials, reels, heartbeats, badges
docker compose -f docker-compose.dev.yml run --rm --no-deps api npm test

# Signal service: offer/answer relay, no stats page
docker compose -f docker-compose.dev.yml run --rm --no-deps signal npm test

# End-to-end with real Chrome (dev stack must be up)
docker compose -f docker-compose.dev.yml up -d
docker compose -f docker-compose.dev.yml --profile e2e run --rm e2e
```

The e2e suite generates two fresh H.264/AAC test reels with ffmpeg, then checks:

1. **Tier 1**: a creator deck drops a reel and a second deck streams it over a direct WebRTC connection (badge *Home Direct P2P*).
2. **Tier 2**: the browser gets a relay allocation with the API's time-limited credentials (runs when the `relay` profile is up).
3. **Tier 3**: the creator closes their tab and a viewer still plays the reel from an HTTP mirror (badge *Jukebox HTTPS Stream*).
4. **Dead Air**: a reel with no boxes and no Jukebox shows SMPTE bars and *Ping Creator to Spin Up*.

Network-safe naming check (titles, meta tags, routes, built asset names, hostnames):

```sh
docker compose -f docker-compose.dev.yml run --rm --no-deps -v "$PWD:/repo:ro" -w /repo api node scripts/check-naming.mjs /repo
```

---

## 6. Troubleshooting

Start with `docker compose ps` and `docker compose logs -f <service>`, and the **Signal Check** page in the browser.

### Starting up

| Symptom | Fix |
|---|---|
| `docker: command not found` in PowerShell | Docker is inside WSL. Open a WSL (Ubuntu) terminal and `cd /mnt/c/Users/Renn/Projects/seedboxsocial`. |
| `set CLOUDFLARE_TUNNEL_TOKEN in .env` (or `SIGNAL_DOMAIN`) | `.env` is missing or the value is empty. Run `cp .env.example .env` and fill it in. |
| `port is already allocated` (8080, 5173, 4000, 4100) | Something else uses that port, often the other stack. Stop it (`docker compose down`, or `docker compose -f docker-compose.dev.yml down`) and start again. |
| `network ... not found` when running tests | A stale container is left over. Run `docker compose -f docker-compose.dev.yml --profile e2e down`, then retry. |
| My code change doesn't show on the live site | The live site is a built image: run `docker compose up -d --build`, then hard-reload the browser (Ctrl+Shift+R). |

### The site doesn't load

| Symptom | Fix |
|---|---|
| Cloudflare error 1033 / "tunnel not found" | `cloudflared` isn't connected. Check `docker compose logs cloudflared`. A wrong or revoked token shows an auth error: copy the token again into `.env` and `docker compose up -d`. |
| Cloudflare 502 / Bad Gateway | The hostname's service is wrong. It must be `HTTP` → `web:80` (not `localhost`, not `5173`). Also check `docker compose ps` shows `web` running. |
| Works at localhost:8080 but not on the domain | Tunnel or hostname problem; see the two rows above. |
| `DNS_PROBE_FINISHED_NXDOMAIN` right after adding a hostname | DNS hasn't caught up, or your computer cached the "not found". Wait a minute, then flush DNS (Windows: `ipconfig /flushdns`) or try another device. |
| SSL error on the signal hostname | It is more than one level deep (`signal.seedbox.example.com`). Use `seedbox-signal.example.com` and update `SIGNAL_DOMAIN`. |

### Reels don't play

| Symptom | Fix |
|---|---|
| Stuck on `TUNING_` forever | Usually the signal hostname. Open Signal Check: if **WSS signal** fails, check the second tunnel hostname exists and points to `web:80`, and that `SIGNAL_DOMAIN` in `.env` matches it. Run `docker compose logs signal`. |
| Signal Check: WSS fails with origin errors | `SIGNAL_ALLOWED_ORIGINS` doesn't match the app URL. Leave it commented out (it defaults to `https://APP_DOMAIN`), or include the exact origin. |
| Dead Air on a reel you just dropped | The creator tab was closed or reloaded. Go to your profile → **Spin Up (load the tape)** with the same original file. |
| **Spin Up** says "That is a different tape" | It must be the exact same file with the same file name. A renamed file, a re-export or a copy from a phone's gallery (often re-encoded) won't match. Rename it back if you renamed it. |
| Dropping a file shows ✕ errors | Not H.264/AAC MP4. Convert it (see [Converting a video](#converting-a-video-that-gets-rejected)). |
| "That exact reel is already in the listings" | Someone already dropped that exact file. Find it in the guide and watch or spin that one. |
| Plays at home, but not on cafe, hotel or campus Wi-Fi | That Wi-Fi blocks direct connections. Without a relay (the default behind a Cloudflare Tunnel) only reels with a Jukebox mirror play there. See [The relay tier](#the-relay-tier-behind-a-tunnel). |
| Real reels show fake test-card video | Demo Signal is on. Turn it off in the header. |
| Jukebox reel won't play from the mirror | Check the mirror URL is `https://`, serves the identical file, supports range requests, and sends the CORS headers in [Jukebox mirrors](#jukebox-mirrors), including `Cache-Control` in the allowed headers. |
| Video plays, but the badge says "unknown" for a moment | Normal at the start; the route is detected within a few seconds of the first connection. |

### Members and profiles

| Symptom | Fix |
|---|---|
| "That handle is already on the dial" | The handle is taken. Pick another. |
| My member card is gone | Browser data was cleared, or you're in another browser or private window. Cards can't be recovered; get a new one. |
| Share Ratio didn't change | Byte counts update with each heartbeat (every 15 s) while a deck is open. |

---

## 7. How streaming works

| Tier | When | How |
|------|------|-----|
| **1 · Home Direct P2P** | Open home or mobile networks | Browser-to-browser WebRTC data channels. STUN only, zero server bandwidth. Browser builds use WebRTC and HTTPS only, never desktop-style TCP/UDP ports. |
| **2 · Cafe TLS Relay (443)** | Symmetric NAT, UDP blocked | Same WebRTC session, but ICE falls back to `turns:relay.<domain>:443?transport=tcp`, which looks like ordinary HTTPS to the firewall. Credentials are HMAC-SHA1 and expire (default 6h). |
| **3 · Jukebox HTTPS Stream** | Captive portals, or nobody online | Reels with a 24/7 Jukebox Slot carry a `ws=` web seed. The player pulls byte ranges over plain HTTPS. |

A few details make the waterfall work in practice:

* **Signaling** happens over one `wss://` socket on 443 (the signal hostname).
* **Tape labels.** When a creator drops a reel, the browser fingerprints it locally and the API stores only the small piece index (the "tape label", verified against the info hash). Viewers load it from `/api/reels/:slug/tape-label`, so they can start pulling from a Jukebox mirror right away, even with zero peers online. No video bytes ever touch the API.
* **Route badge.** The deck reads `RTCPeerConnection.getStats()` for each connected peer (relay vs direct candidate pair) and checks for web-seed connections, then shows what is *actually* carrying chunks. It re-checks a few seconds after each new connection, so even a fast transfer gets the right badge.
* **Network self-test.** On load the app calls `/api/network-check` (probe targets plus fresh relay credentials) and probes STUN (including a symmetric-NAT check), TURN on 443, and the WSS socket from the browser. The header chip and the **Signal Check** page show the verdict.
* **Live boxes.** Every deck heartbeats `/api/boxes/heartbeat` every 15s with its route and byte counters. A box drops out after 45s of silence, and the counters feed each member's Share Ratio.

### The relay tier behind a tunnel

A Cloudflare Tunnel only carries web traffic (HTTP and WebSockets). It cannot carry TURN, which browsers speak as their own protocol. So in tunnel mode:

* **Tier 1** (direct P2P) and **Tier 3** (Jukebox HTTPS) work as normal, and signaling stays on `wss://` on 443.
* **Tier 2** (Cafe TLS Relay) is off by default (`TURN_URLS` empty). Viewers on restrictive Wi-Fi fall back to a reel's Jukebox mirror, or to Dead Air.

To turn Tier 2 on, the relay has to run somewhere directly reachable: a managed TURN service (for example Cloudflare's TURN service, which offers TLS on 443), or coturn on a host with open ports, using the `coturn` service and `turnserver.conf` from [option 8](#8-other-deployment-option-own-public-ip). Then set `TURN_URLS` (and `TURN_SECRET` for coturn) in `.env`.

### Jukebox mirrors

A mirror must serve the **byte-identical** file with HTTP range requests and CORS:

```
Access-Control-Allow-Origin: https://seedbox.example.com   (or *)
Access-Control-Allow-Headers: Range, Cache-Control
Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges
```

The `Cache-Control` entry matters: the player's web-seed requests send that header, so a mirror that only allows `Range` fails its CORS preflight. S3, R2, B2 and most static hosts can be set up this way.

---

## 8. Other deployment option: own public IP

Use `docker-compose.prod.yml` on a server with its own public IP. It runs Caddy (automatic HTTPS) and coturn, so all three tiers work.

1. DNS: point `APP_DOMAIN`, `www.APP_DOMAIN`, `SIGNAL_DOMAIN` and `RELAY_DOMAIN` at the server.
2. Firewall: open `80/tcp`, `443/tcp`, `443/udp`, `3478/tcp+udp`, and the relay range (`49160-49400/udp` by default).
3. Configure and start:

```sh
cp .env.example .env      # set domains, PUBLIC_IP, ACME_EMAIL, a long random TURN_SECRET, and TURN_URLS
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

Caddy obtains the certificate for `relay.<domain>` over HTTP-01 and coturn reads it from the shared `caddy_data` volume. After the first boot, or after a renewal, restart coturn so it picks up the certificate: `docker compose -f docker-compose.prod.yml restart coturn`. A weekly cron of that command is enough.

Notes:

* **SNI.** Routing TURN-over-TLS on the shared 443 relies on browsers sending SNI for `turns:` hostnames, which current Chrome, Edge, Firefox and Safari do. Otherwise give the relay its own IP and publish coturn's `5349` on that IP's 443.
* **Pinning.** `coturn/coturn:latest`, `nginx:stable-alpine`, `caddy:2-alpine` and `cloudflare/cloudflared:latest` are floating tags. Pin digests for reproducible deploys.
* **Relay safety.** `turnserver.conf` refuses to relay into private and link-local ranges and sets per-user and total quotas.

---

## 9. Reference

### Project layout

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
├── services/signal/          WebSocket signaling service
├── deploy/
│   ├── caddy/                Caddyfile (own IP), Caddyfile.tunnel, production web image
│   ├── edge/                 nginx SNI router: one IP, one port 443, web + relay
│   └── coturn/               turnserver.conf
├── e2e/                      Playwright tests with real Chrome decks
├── scripts/check-naming.mjs  Network-safe naming check
├── docker-compose.yml        Default: production app + Cloudflare Tunnel
├── docker-compose.dev.yml    Development stack (+ "relay" and "e2e" profiles)
├── docker-compose.prod.yml   Alternative: own public IP, coturn on 443
└── .env.example              Configuration template
```

### Configuration (`.env`)

| Variable | Default | Purpose |
|---|---|---|
| `APP_DOMAIN` | | Public hostname of the app |
| `SIGNAL_DOMAIN` | | Public hostname of the signal service |
| `CLOUDFLARE_TUNNEL_TOKEN` | | Tunnel token (tunnel mode only) |
| `PUBLIC_SIGNAL_URL` | `wss://SIGNAL_DOMAIN` | Where browsers open the signaling socket |
| `SIGNAL_ALLOWED_ORIGINS` | `https://APP_DOMAIN` | Web origins allowed to open signaling sockets |
| `STUN_URLS` | Google STUN | STUN servers handed to browsers |
| `TURN_URLS` | empty (no relay) | TURN relay URLs, `turns:...:443?transport=tcp` first |
| `TURN_SECRET` | | Shared secret with coturn (`static-auth-secret`) |
| `TURN_TTL_SECONDS` | `21600` | Lifetime of relay credentials |
| `BOX_TTL_SECONDS` | `45` | A box missing heartbeats this long is offline |
| `SEED_DEMO` | `true` | Add the demo listings to an empty database |
| `VITE_DEFAULT_DEMO` | `false` | Start new visitors in Demo Signal mode (needs `--build`) |
| `RELAY_DOMAIN`, `ACME_EMAIL`, `PUBLIC_IP`, `TURN_MIN_PORT`, `TURN_MAX_PORT` | | Own-IP deployment only |

After changing `.env`, run `docker compose up -d` (add `--build` for `VITE_DEFAULT_DEMO`).

### API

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

### Network-safe naming

The brand is SeedBoxSocial, but flagged words never appear in hostnames, URL paths (`/watch`, `/member`, `/api/reels`, `/api/boxes`), page titles, meta tags, or built asset names. The P2P engine chunk ships as `/assets/deck-engine-<hash>.js` and the stream worker as `/deck-worker.js`. `scripts/check-naming.mjs` enforces this.

Two caveats:

* In **dev mode**, Vite serves dependencies from `/node_modules/...` paths that include the library's package name. Production builds don't.
* The stream worker answers `<origin>/webtorrent/...` URLs (the library's fixed prefix) entirely inside the browser. Those requests never reach the network.

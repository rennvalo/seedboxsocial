<p align="center">
  <img src="docs/banner.svg" alt="SeedBoxSocial: public access for your home videos" width="100%">
</p>

<p align="center">
  <b>A late-night public-access channel for your home videos.</b><br>
  Pick a video, send the link, and it plays straight from your computer to theirs.<br>
  No uploads. No accounts. No server in the middle.
</p>

<p align="center">
  <img alt="Runs in Docker" src="https://img.shields.io/badge/runs%20in-Docker-00E5FF?style=flat-square&labelColor=141821&logo=docker&logoColor=00E5FF">
  <img alt="Peer to peer over WebRTC" src="https://img.shields.io/badge/peer%20to%20peer-WebRTC-FFB000?style=flat-square&labelColor=141821&logo=webrtc&logoColor=FFB000">
  <img alt="React and Tailwind" src="https://img.shields.io/badge/React-Tailwind-00E5FF?style=flat-square&labelColor=141821&logo=react&logoColor=00E5FF">
  <img alt="Node and SQLite" src="https://img.shields.io/badge/Node-SQLite-FFB000?style=flat-square&labelColor=141821&logo=nodedotjs&logoColor=FFB000">
  <img alt="Cloudflare Tunnel ready" src="https://img.shields.io/badge/Cloudflare%20Tunnel-ready-F1F5F9?style=flat-square&labelColor=141821&logo=cloudflare&logoColor=F38020">
</p>

<p align="center">
  <img src="docs/screenshots/home.png" alt="The Broadcast Guide: a grid of home videos with live signal meters" width="100%">
</p>

## 📼 What it is

SeedBoxSocial is a retro home-video club that looks like late-night cable access and works like a group of VCRs passing tapes around. When you share a video, **your browser is the broadcaster**. Everyone watching helps pass it along while their tab is open, so popular videos get faster the more people tune in.

| | |
|---|---|
| 📡 **Browser to browser** | Videos stream between viewers over WebRTC. The server only keeps the listing, never the video. |
| 🎞️ **Any video format** | iPhone `.mov`, HEVC, WebM and more are converted on your own device before sharing. Nothing is uploaded. |
| ☕ **Works on café Wi-Fi** | A three-step fallback: direct at home, an encrypted relay on port 443 behind strict firewalls (when you run one), and an optional always-on HTTPS copy (the **24/7 Jukebox**). |
| 📺 **CRT everything** | A TV bezel with scanlines, a "Tracking" button, a power-on splash screen and a color-bar **Dead Air** card when nobody's broadcasting. |
| 🏅 **Share Ratio badges** | From *Signal Vampire* to *Public Access Legend*, depending on how much you pass along. |
| 🐳 **One `docker compose up`** | App, API, signaling and Cloudflare Tunnel in containers. Nothing installed on the host but Docker. |

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/watch.png" alt="The SeedBox Deck video player inside a CRT bezel"><br><sub><b>The SeedBox Deck.</b> The badge under the player shows how the video reaches you.</sub></td>
    <td width="50%"><img src="docs/screenshots/deadair.png" alt="The Dead Air color-bar test card"><br><sub><b>Dead Air.</b> Nobody has this reel loaded right now, so viewers can ping the sharer.</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/phone.png" alt="SeedBoxSocial on a phone" width="260"><br>
  <sub>Works on phones too, including sharing straight from an iPhone.</sub>
</p>

### 🚀 Quick start

```sh
git clone https://github.com/rennvalo/seedboxsocial.git
cd seedboxsocial
cp .env.example .env      # add your domains and Cloudflare Tunnel token
docker compose up -d --build
```

Then open your site and click **＋ Share a video**. Full setup, including the tunnel, is in [section 2](#2-running-the-live-site-cloudflare-tunnel). Just want to look around? Add `?demo=1` to the address for **Demo / Simulated Signal** mode.

---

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

The site is designed to need no instructions. This section is the user guide: everything a member can do, for whoever runs the site or wants to explain it to others.

### How it works, in one paragraph

Videos are never uploaded. When you share a video, it plays from **your computer** to everyone who opens the link, and every viewer's browser helps pass it on while their tab is open. So a video plays while at least one person who has it is online, unless it has an always-on copy (the 24/7 Jukebox).

### Share a video

1. Click **＋ Share a video** (top right, or the big button on the home page).
2. Choose a video, or drag it in. **Any video works**: MP4, an iPhone `.mov`, HEVC (H.265), WebM and so on. Nobody needs to export anything first (see [Any video format](#any-video-format)).
3. The title is filled in from the file name. The first time you share, type **your name**. That's your membership: there are no accounts, passwords or emails.
4. Click **Share it**. The link is copied to your clipboard automatically. Send it to anyone.
5. **Keep the site open in a tab.** Your computer is what plays the video for people. The top bar shows "Sharing N videos" while it's working.

**More options** (folded away in the share window, all optional):

* a description;
* **Let viewers save this video to their device** (on by default; untick it to hide the Save button for this video);
* the kind of tape (VHS Rip, MiniDV, Camcorder, Home Movie);
* an **always-on copy**: an `https://` link to the identical file hosted somewhere (S3, R2, any web host), so the video keeps playing when your computer is off. See [Jukebox mirrors](#jukebox-mirrors).

### Any video format

Every browser can play an MP4 with H.264 video and AAC sound, so that's what gets shared. Anything else is converted **on your own device** while you wait. Nothing is uploaded.

| What you pick | What happens | How long |
|---|---|---|
| MP4 (H.264 + AAC) | Shared as it is | Instant |
| iPhone `.mov` (iPhone set to "Most Compatible") | Repackaged as MP4, picture untouched | A second or two |
| HEVC / H.265 (iPhone "High Efficiency"), VP9, AV1, WebM… | Fully converted, with a progress bar | Roughly as long as the video runs, often less |

* Some phones refuse to convert at full size (4K or 60 frames a second). The site then steps down to 1080p, then 720p at 30 fps, then 480p, and a note under the title says it was resized. Only as a last resort does it drop the sound, and it says so.
* After sharing a converted video, the "On the Air" window offers **Save a copy**. Keep that file: it is the one you'll need to put the video back online later (the original won't match).
* If a device can't convert a format at all, it says so. On an iPhone, **Settings → Camera → Formats → Most Compatible** makes new videos share instantly. Sharing from a computer also works.

### Watch a video

Click any video on the home page, or open a link someone sent. It starts playing by itself (muted, as browsers require; tap **Tap for sound**). One line under the player says how it's reaching you, for example "Playing straight from 2 people's computers". **Connection details** underneath shows the technical numbers for the curious.

Buttons on the watch page:

* **⧉ Copy link** copies the video's link to send to someone.
* **⤓ Save video** saves the video to your device. It shows how much has loaded (for example "45% loaded") and becomes clickable once the whole video is in; it does not download it again. On an iPhone it opens the share sheet: tap **Save Video** to put it in Photos. Hidden if the person who shared it turned saving off.
* **Lines on / off** (in the player controls, bottom right) turns the old-TV scanlines over the picture on or off. Your choice is remembered on that device.
* **⛶** goes fullscreen.

If nobody who has the video is online, you get SMPTE color bars and *Technical Difficulties*. The person who shared it is notified automatically, and the video starts playing by itself if they come back while the page is open.

### Do I have to stay on the video's page?

No. You can browse, open profiles and watch other videos. What matters is that **the site stays open in at least one tab**, on any page:

* Your own shared videos keep playing for others while you move around the site. The top bar counts them ("Sharing N videos").
* You also help share the videos you watched (the last 3), which makes them faster for everyone.
* Other tabs, websites and apps don't matter.
* Closing or refreshing the tab stops sharing until you come back (see below).
* **Phones:** iPhones pause websites when Safari goes to the background or the screen locks, so a phone only shares while the site is on screen. To keep a video reliably available, share it from a computer and leave the tab open (or give it an always-on copy).

### When your videos go offline

Closing the tab (or restarting the computer) takes your videos off the air until you open the site again. **Then they come back by themselves**: when you share a video, the site keeps a private copy of it in that browser's own storage (it never leaves your device), and uses it to put the video back online as soon as you return. You don't have to do anything.

The copy is skipped if the browser doesn't have room for it (it uses part of your free disk space), and it's deleted when you **Remove** the video. Clearing the browser's site data, or a private window, also removes it. In those cases a yellow bar says which of your videos are offline:

* In **Chrome and Edge**, the site also remembers which files they were, so **Put them back online** just asks once for permission.
* In other browsers, **Put them back online** opens the file picker: choose the same video files and the site matches them up. A renamed copy is fine, but it must be the same video, not a re-export. For a video the site converted, choose the copy you saved with **Save a copy**.

**My videos** (top right) lists everything you've shared, with **Put back online** and **Remove** for each one, and your Share Ratio badge.

### Share Ratio badges

Your Share Ratio is what you shared divided by what you watched. Your own videos count as shared.

| Badge | Share Ratio |
|---|---|
| Fresh Tape | less than 1 MB moved so far |
| Signal Vampire | below 0.5 |
| Basement Broadcaster | 0.5 to 1.5 |
| Neighborhood Jukebox | 1.5 to 4 |
| Public Access Legend | 4 or more |

### Hidden extras

* **Signal check:** `/signal-check` (also linked under Connection details) tests STUN, the relay and the signal socket from your browser and says what kind of Wi-Fi you're on.
* **Demo mode:** open any page with `?demo=1` to show the site with simulated videos and connections (a bar at the top lets you pick Home Wi-Fi, Cafe Wi-Fi, Airport Captive Portal or Nobody Home). `?demo=0`, or **Exit demo** in that bar, turns it off.
* Press **T** while watching for the retro "tracking auto-adjust".

### Browser support

Current Chrome, Edge, Firefox and Safari, plus older iPhones (Safari on iOS 17 works: the site fills in the browser features it lacks). On browsers that can't play a video while it loads, the whole video loads first. Very large files (several GB) are held in the sharer's memory, so an always-on copy is better for those.

---

## 2. Running the live site (Cloudflare Tunnel)

This is the default: a plain `docker compose up` starts the app **and** the Cloudflare Tunnel. No router ports need to be opened.

### What you need

* Docker with Compose v2. Run every command from the project folder. On Windows with Docker inside WSL, use a WSL (Ubuntu) terminal, for example:
  ```sh
  cd /mnt/c/Users/<you>/Projects/seedboxsocial
  ```
* A domain on Cloudflare, and a Cloudflare Tunnel.

### One-time setup

1. **Create the tunnel.** Cloudflare dashboard → Zero Trust → Networks → Tunnels → *Create a tunnel* (type Cloudflared). On the install page, copy the long token after `--token`. You do not need to run the command it shows.
2. **Add two public hostnames** to the tunnel, both pointing to the same service:

   | Public hostname | Service |
   |---|---|
   | `seedbox.example.com` (the app) | `HTTP` → `seedbox:80` |
   | `seedbox-signal.example.com` (signaling) | `HTTP` → `seedbox:80` |

   The service is `seedbox:80`, not `localhost` and not `5173`. Inside Docker, `seedbox` is the app container (named that, not `web`, so it can't clash with other containers on a shared server). Use one-level hostnames (`seedbox-signal.example.com`, not `signal.seedbox.example.com`), because Cloudflare's free certificate does not cover deeper subdomains. Keep the names free of words like *torrent* or *tracker* so public Wi-Fi filters don't block them.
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
docker compose ps                       # api, signal, seedbox, cloudflared all "running"
docker compose logs cloudflared | grep -i "registered tunnel connection"
```

Open `https://seedbox.example.com`. You can also check the app without the tunnel at http://localhost:8080 (local only).

The containers restart automatically, including after a reboot once Docker is running, until you stop them with `docker compose down`.

### Try it from two devices

1. On device A, click **Share a video**, choose a small MP4 (a 10 to 30 second clip is ideal), type a name and click **Share it**. The link is copied for you.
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
| One service's logs | `docker compose logs -f api` (or `signal`, `seedbox`, `cloudflared`) |
| Restart one service | `docker compose restart cloudflared` |
| Health check | open http://localhost:8080/api/health |
| Update base images | `docker compose pull && docker compose up -d --build` |

### Data and backups

Members, reel listings and heartbeats live in a SQLite database in the Docker volume `seedboxsocial_reel_data`. The server's own copies of shared videos (the Station Shelf, see [How streaming works](#7-how-streaming-works)) live in `seedboxsocial_reel_shelf`. That volume is a cache: it doesn't need backing up.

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

**Delete all shared videos, but keep members.** There is no admin delete in the API (only the person who shared a video can remove it), so curl can't do this. Run this in the project folder instead, with the stack running (add `sudo` in front if your user isn't in the `docker` group):

```sh
docker compose exec -T api node -e '
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync("/data/seedboxsocial.db");
const bak = "/data/backup-" + Date.now() + ".db";
db.prepare("VACUUM INTO ?").run(bak);
db.exec("PRAGMA foreign_keys = ON");
const n = db.prepare("DELETE FROM reels WHERE is_demo = 0").run().changes;
console.log("backup saved:", bak, "| videos deleted:", n);
'
```

- It saves a copy of the database first (`/data/backup-<time>.db`, inside the volume).
- It deletes every video members shared, along with their sharing and ping records. Members keep their names, and the demo listings stay.
- To delete the demo listings too, change `WHERE is_demo = 0` to `WHERE 1 = 1`.
- To undo, stop the stack and copy the backup over `seedboxsocial.db`:

  ```sh
  docker compose down
  docker run --rm -v seedboxsocial_reel_data:/data alpine sh -c "cp /data/backup-<time>.db /data/seedboxsocial.db && rm -f /data/seedboxsocial.db-wal /data/seedboxsocial.db-shm"
  docker compose up -d
  ```

### Converting a video that gets rejected

The site converts most videos itself (see [Any video format](#any-video-format)). For a file it can't handle (over 2 GB, or a format the device can't read), re-encode it to web-ready H.264/AAC MP4 with ffmpeg in a container. Put the file in a folder such as `samples/` (git-ignored):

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

To see real P2P locally: share an MP4, then open the link in a second browser or a private window. (Demo mode is off unless you open a page with `?demo=1`.)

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
4. **Dead Air**: a reel with no boxes and no Jukebox shows SMPTE bars and pings the creator automatically.

Network-safe naming check (titles, meta tags, routes, built asset names, hostnames):

```sh
docker compose -f docker-compose.dev.yml run --rm --no-deps -v "$PWD:/repo:ro" -w /repo api node scripts/check-naming.mjs /repo
```

---

## 6. Troubleshooting

Start with `docker compose ps` and `docker compose logs -f <service>`, and the `/signal-check` page in the browser.

### Starting up

| Symptom | Fix |
|---|---|
| `docker: command not found` in PowerShell | Docker is inside WSL. Open a WSL (Ubuntu) terminal and `cd` to the project folder (for example `/mnt/c/Users/<you>/Projects/seedboxsocial`). |
| `set CLOUDFLARE_TUNNEL_TOKEN in .env` (or `SIGNAL_DOMAIN`) | `.env` is missing or the value is empty. Run `cp .env.example .env` and fill it in. |
| `port is already allocated` (8080, 5173, 4000, 4100) | Something else uses that port, often the other stack. Stop it (`docker compose down`, or `docker compose -f docker-compose.dev.yml down`) and start again. |
| `network ... not found` when running tests | A stale container is left over. Run `docker compose -f docker-compose.dev.yml --profile e2e down`, then retry. |
| My code change doesn't show on the live site | The live site is a built image: run `docker compose up -d --build`, then hard-reload the browser (Ctrl+Shift+R). |

### The site doesn't load

| Symptom | Fix |
|---|---|
| Cloudflare error 1033 / "tunnel not found" | `cloudflared` isn't connected. Check `docker compose logs cloudflared`. A wrong or revoked token shows an auth error: copy the token again into `.env` and `docker compose up -d`. |
| Cloudflare 502 / Bad Gateway | The hostname's service is wrong. It must be `HTTP` → `seedbox:80` (not `localhost`, not `5173`). Also check `docker compose ps` shows `seedbox` running. |
| Works at localhost:8080 but not on the domain | Tunnel or hostname problem; see the two rows above. |
| `DNS_PROBE_FINISHED_NXDOMAIN` right after adding a hostname | DNS hasn't caught up, or your computer cached the "not found". Wait a minute, then flush DNS (Windows: `ipconfig /flushdns`) or try another device. |
| SSL error on the signal hostname | It is more than one level deep (`signal.seedbox.example.com`). Use `seedbox-signal.example.com` and update `SIGNAL_DOMAIN`. |

### Reels don't play

| Symptom | Fix |
|---|---|
| Stuck on "Connecting…" / `TUNING IN_` forever | Usually the signal hostname. Open `/signal-check`: if **WSS signal** fails, check the second tunnel hostname exists and points to `seedbox:80`, and that `SIGNAL_DOMAIN` in `.env` matches it. Run `docker compose logs signal`. |
| `/signal-check`: WSS fails with origin errors | `SIGNAL_ALLOWED_ORIGINS` doesn't match the app URL. Leave it commented out (it defaults to `https://APP_DOMAIN`), or include the exact origin. |
| Dead Air on a video you just shared | The tab you shared it from was closed or reloaded. Open the site again: the yellow bar at the top puts it back online. |
| "That isn't the same video" when putting it back online | It must be the same file you shared. A renamed copy is fine, but a re-export or a copy from a phone's gallery (often re-encoded) won't match. |
| "This video can't be shared" | The device couldn't convert it. On an iPhone, set Camera → Formats → Most Compatible, or share from a computer, or convert it first (see [Converting a video](#converting-a-video-that-gets-rejected)). |
| "This specific encoder configuration is not supported" | Fixed: the site now steps down in size automatically. Reload the page and try again. |
| Video stays blank / "Connecting…" on an iPhone | Reload the page: older iPhones need the current version of the site. If it persists, check the request log (`docker compose logs seedbox`) for that device's heartbeats. |
| Thin horizontal lines over the picture | That's the old-TV scanline effect. Tap the video and press **Lines on** to turn it off. |
| No **Save video** button | The sharer turned saving off for that video, or demo mode is on. It is greyed out until the whole video has loaded. |
| A video is stuck offline and its sharer is gone | Share the same file again from the site. Instead of a duplicate, you become another source for the existing listing ("This video was already on the site. You're sharing it now…"), and the server takes its Station Shelf copy from you, so it keeps playing after you leave. It must be the identical file. To get rid of the listing altogether, see [Remove one video someone else shared](#remove-one-video-someone-else-shared). |
| Plays at home, but not on cafe, hotel or campus Wi-Fi | That Wi-Fi blocks direct connections. Without a relay (the default behind a Cloudflare Tunnel) only reels with a Jukebox mirror play there. See [The relay tier](#the-relay-tier-behind-a-tunnel). |
| Real videos show a fake test-card picture | Demo mode is on. Click **Exit demo** in the bar at the top, or open the site with `?demo=0`. |
| Jukebox reel won't play from the mirror | Check the mirror URL is `https://`, serves the identical file, supports range requests, and sends the CORS headers in [Jukebox mirrors](#jukebox-mirrors), including `Cache-Control` in the allowed headers. |
| Video plays, but the badge says "unknown" for a moment | Normal at the start; the route is detected within a few seconds of the first connection. |

### Remove one video someone else shared

Only the person who shared a video can remove it from the site. To bring a stuck video back, just share the same file again (see above). To get rid of the listing for good when its sharer is gone (or nobody knows who it was), remove it on the server instead. Run this in the project folder with the stack running, putting part of the video's title in place of `TITLE`:

```sh
docker compose exec -T api node -e '
const { DatabaseSync } = require("node:sqlite")
const db = new DatabaseSync("/data/seedboxsocial.db")
db.exec("PRAGMA foreign_keys = ON")
const rows = db.prepare("SELECT id, title FROM reels WHERE title LIKE ?").all("%TITLE%")
console.log(rows)
if (rows.length === 1) { db.prepare("DELETE FROM reels WHERE id = ?").run(rows[0].id); console.log("removed") }
else console.log("not removed: need exactly one match")'
```

It prints every title that matches and removes the video only when exactly one matches; with more, use more of the title. Its heartbeats, "put it back" pings and Station Shelf record go with it (the shelf file itself is cleared by the next tidy-up, within `SHELF_SWEEP_MINUTES` minutes). Then share the file again from the site.

### Station Shelf

| Symptom | Fix |
|---|---|
| Every page says "Technical difficulties (HTTP 502)" and `docker compose logs api` shows `EACCES: permission denied, mkdir '/shelf/.incoming'` | Fixed in the current version (the API now starts with the shelf off instead of crashing). Pull and `docker compose up -d --build`. |
| `docker compose logs api` shows `[shelf] cannot write to /shelf` | The `reel_shelf` volume was created owned by root. Run `docker compose run --rm --no-deps -u root --entrypoint chown api -R node:node /shelf`, then `docker compose up -d`. To get the site going in the meantime, set `SHELF_MAX_GB=0`. |
| `[shelf] SHELF_MAX_GB is ... but only ... GB is free on the disk` | Lower `SHELF_MAX_GB` or free up disk space (on Docker Desktop with WSL, that's drive C:). |
| How full is it? | `curl -s http://localhost:8080/api/shelf` |

### Members and profiles

| Symptom | Fix |
|---|---|
| "My videos" is gone / it asks for my name again | Your membership lives in that browser. Browser data was cleared, or you're in another browser or private window. It can't be recovered. Share again under your name; the old copies stay listed under the old membership. |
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
* **Tape labels.** When a creator drops a reel, the browser fingerprints it locally and the API stores only the small piece index (the "tape label", verified against the info hash). Viewers load it from `/api/reels/:slug/tape-label`, so they can start pulling from a Jukebox mirror right away, even with zero peers online. The only video bytes the API handles are the Station Shelf copies (below).
* **Route badge.** The deck reads `RTCPeerConnection.getStats()` for each connected peer (relay vs direct candidate pair) and checks for web-seed connections, then shows what is *actually* carrying chunks. It re-checks a few seconds after each new connection, so even a fast transfer gets the right badge.
* **Network self-test.** On load the app calls `/api/network-check` (probe targets plus fresh relay credentials) and probes STUN (including a symmetric-NAT check), TURN on 443, and the WSS socket from the browser. The `/signal-check` page shows the verdict.
* **Live boxes.** Every deck heartbeats `/api/boxes/heartbeat` every 15s with its route and byte counters. A box drops out after 45s of silence, and the counters feed each member's Share Ratio.

### The relay tier behind a tunnel

A Cloudflare Tunnel only carries web traffic (HTTP and WebSockets). It cannot carry TURN, which browsers speak as their own protocol. So in tunnel mode:

* **Tier 1** (direct P2P) and **Tier 3** (Jukebox HTTPS) work as normal, and signaling stays on `wss://` on 443.
* **Tier 2** (Cafe TLS Relay) is off by default (`TURN_URLS` empty). Viewers on restrictive Wi-Fi fall back to a reel's Jukebox mirror, or to Dead Air.

To turn Tier 2 on, the relay has to run somewhere directly reachable: a managed TURN service (for example Cloudflare's TURN service, which offers TLS on 443), or coturn on a host with open ports, using the `coturn` service and `turnserver.conf` from [option 8](#8-other-deployment-option-own-public-ip). Then set `TURN_URLS` (and `TURN_SECRET` for coturn) in `.env`.

### The Station Shelf (server copies)

So that videos keep playing after their sharer closes the tab, the server keeps its own copy of each shared video and serves it as an always-on web seed. Members don't see any of this: the sharer's browser uploads the copy quietly in the background after sharing, the API checks every piece against the video's tape label, and players treat the copy like a Jukebox mirror.

* **Turn it on or off** with `SHELF_MAX_GB` in `.env`. `0` turns it off and the site works exactly as before. Then `docker compose up -d`.
* **Space.** Below `SHELF_MAX_GB` nothing is removed. At the cap, room for a new video is made by dropping the video nobody has shared for the longest time. A video someone is sharing right now always counts as fresh. If every video is being shared, a video with at least `SHELF_SAFE_COPIES` full copies online may be dropped, since peers can carry it. If even that isn't enough, the new video simply isn't copied and stays peer-to-peer. A dropped video goes back to how it worked before: peers if any, otherwise Dead Air.
* **Bandwidth.** Players use peers first and only pull from the server copy when there are no peers or they're too slow. The server never sends more than `SHELF_MAX_MBPS` in total or `SHELF_VIEWER_MAX_MBPS` to one viewer, and optionally stops for the month after `SHELF_MONTHLY_GB`.
* **Disk.** Copies live in the `reel_shelf` Docker volume. On Docker Desktop with WSL that's on drive C:, so make sure it has room for `SHELF_MAX_GB`. The API log warns at start-up if it doesn't.
* **Check usage:** `curl -s http://localhost:8080/api/shelf`.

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
│   ├── src/components/       CRT player, telemetry bar, SMPTE dead air, Share a video…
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
| `SHELF_MAX_GB` | `100` | Space for the server's copies of shared videos; `0` turns the Station Shelf off |
| `SHELF_MAX_VIDEO_GB` | `10` | Largest single video copied |
| `SHELF_SAFE_COPIES` | `3` | Full copies online before a video that is being shared may be dropped |
| `SHELF_SWEEP_MINUTES` | `10` | How often stalled uploads and a lowered cap are tidied up |
| `SHELF_MAX_MBPS` | `100` | Total speed the server sends copies at (megabits/s, `0` = no limit) |
| `SHELF_VIEWER_MAX_MBPS` | `30` | Most any one viewer gets from the server (never less than 1.5x the video's own bitrate) |
| `SHELF_MONTHLY_GB` | `0` | Monthly data the server may send from copies (`0` = no limit) |
| `VITE_DEFAULT_DEMO` | `false` | `true` starts new visitors in demo mode (needs `--build`). Anyone can also use `?demo=1` / `?demo=0` |
| `RELAY_DOMAIN`, `ACME_EMAIL`, `PUBLIC_IP`, `TURN_MIN_PORT`, `TURN_MAX_PORT` | | Own-IP deployment only |

After changing `.env`, run `docker compose up -d` (add `--build` for `VITE_DEFAULT_DEMO`).

### API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/network-check` | Probe targets + ICE servers with fresh relay credentials |
| GET | `/api/turn-credentials` | Time-limited TURN username/credential |
| POST | `/api/members` | Create a membership `{handle, displayName}` → `{member, token}` (the site does this on first share) |
| GET | `/api/me` | Your membership + pending "please put it back" pings |
| POST | `/api/me/spin-requests/ack` | Dismiss pings |
| GET | `/api/members/:handle` | Profile, badge, share ratio, reels |
| GET | `/api/reels` | Broadcast Guide listing with live signal |
| GET | `/api/reels/:slug` | One reel |
| GET | `/api/reels/:slug/tape-label` | Piece index (binary) |
| POST | `/api/reels` | Publish reel metadata (auth). If the same video is already listed, returns that reel with `joined: true` instead of a duplicate |
| DELETE | `/api/reels/:id` | Pull a reel off the air (creator) |
| POST | `/api/reels/:id/spin-requests` | Tell the creator someone hit Dead Air (sent automatically) |
| POST | `/api/boxes/heartbeat` | Live box heartbeat `{reelId, role, route, upBytes, downBytes}` |
| POST | `/api/boxes/sign-off` | Box leaving (sendBeacon) |
| GET | `/api/shelf` | Station Shelf usage: bytes stored, reserved, cap, sent this month |
| POST/GET/DELETE | `/api/reels/:id/shelf` | Reserve room for / check (any member) / remove (creator) the server copy |
| PUT | `/api/reels/:id/shelf/part?offset=N` | Upload whole pieces of the copy, in order; each piece is checked against the tape label (any member) |
| GET | `/api/media/:infoHash` | The server copy, with byte ranges (web seed) |

Auth is a bearer token from `POST /api/members`, kept in the browser's localStorage.

### Network-safe naming

The brand is SeedBoxSocial, but flagged words never appear in hostnames, URL paths (`/watch`, `/member`, `/api/reels`, `/api/boxes`), page titles, meta tags, or built asset names. The P2P engine chunk ships as `/assets/deck-engine-<hash>.js` and the stream worker as `/deck-worker.js`. `scripts/check-naming.mjs` enforces this.

Two caveats:

* In **dev mode**, Vite serves dependencies from `/node_modules/...` paths that include the library's package name. Production builds don't.
* The stream worker answers `<origin>/webtorrent/...` URLs (the library's fixed prefix) entirely inside the browser. Those requests never reach the network.

# Deploying Hollowman

This runbook takes Forest Chihuahuas: Hollowman from "nothing in AWS" to "merging to `main` updates `https://hollowman.pumpkinpatchgames.com`". It is adapted from Heartpatch's `docs/DEPLOY.md` (same AWS account, same tools), without the database. Every step says **what** to do and **why**. Plan on about an hour the first time, most of it waiting.

The design is in [ADR 0011](adr/0011-hosting.md). The files are in `infra/` and `.github/workflows/deploy.yml`.

> **This is a separate server.** Hollowman gets its own Lightsail instance, static IP, deploy key and GitHub secrets. Never deploy it onto the Heartpatch instance, and never reuse Heartpatch's deploy key or secrets.

## Contents

- [How it fits together](#how-it-fits-together)
- [What this costs](#what-this-costs)
- [Pre-flight checklist](#pre-flight-checklist)
- [1. AWS account and budget alarm](#1-aws-account-and-budget-alarm)
- [2. Create the Lightsail server](#2-create-the-lightsail-server)
- [3. Log in and run the setup script](#3-log-in-and-run-the-setup-script)
- [4. Point `hollowman.pumpkinpatchgames.com` at the server (GoDaddy)](#4-point-hollowmanpumpkinpatchgamescom-at-the-server-godaddy)
- [5. Connect GitHub to the server](#5-connect-github-to-the-server)
- [6. First deploy](#6-first-deploy)
- [7. Playtest from two networks](#7-playtest-from-two-networks)
- [8. Day-to-day operations](#8-day-to-day-operations): status, logs, rollback, settings
- [9. Watching CPU burst credits](#9-watching-cpu-burst-credits)
- [Troubleshooting](#troubleshooting)
- [Testing the deploy setup locally](#testing-the-deploy-setup-locally)

## How it fits together

```
 Browser ──HTTPS / WSS──▶ Lightsail server (Ubuntu 24.04, one static IP, Ohio)
                           │  firewall: only 22 (SSH), 80, 443 in
                           │
                           ├─ caddy   ports 80/443. Gets the HTTPS certificate from Let's
                           │          Encrypt by itself, serves the game files, forwards
                           │          /health and /ws/* (host, join, WebSockets) to the server
                           └─ server  the Colyseus game server (private network only).
                                      Games live in its memory; there is no database.

 GitHub: merge to main ─▶ Actions builds two images ─▶ GitHub Container Registry (GHCR)
                          └─ SSH to the server ─▶ deploy.sh: pull, switch, health check,
                                                  roll back on failure
```

- **Docker** packages each part with everything it needs, so the server only needs Docker installed. **Docker Compose** starts both containers from one file (`/opt/hollowman/compose.yaml`).
- **Caddy** is the only thing reachable from the internet. The game server listens only on Docker's private network.
- **One origin.** The page, the API and the WebSockets are all `https://hollowman.pumpkinpatchgames.com` (`wss://…/ws/…` for the game). The server only accepts browsers from that origin.
- **Every deploy is a commit SHA.** Images are tagged with the commit they were built from, and `/health` reports it as `version`, so you can always tell what's running.
- **Deploys are safe to fail.** If the new version doesn't pass its health check, `deploy.sh` puts the previous version back.
- **A deploy ends the games in progress** (they live in the server's memory). Players see _Reconnecting…_, then the menu. Avoid merging during a playtest.

## What this costs

Check current prices on the [Lightsail pricing page](https://aws.amazon.com/lightsail/pricing/) before you start; they change.

| Item                                      | Expected cost                                                                                                                                             |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lightsail instance, Linux 2 GB plan, Ohio | **About $12 a month** (the price includes a public IPv4 address and a monthly data-transfer allowance far beyond a few playtests). This is the main cost. |
| Static IP                                 | Free while attached to a running instance. AWS charges for one left unattached, so release it if you ever delete the instance.                            |
| Automatic snapshots                       | Billed per GB stored per month (about $0.05/GB). Snapshots are incremental; expect **well under $3 a month** for a 7-day rotation of this server.         |
| GitHub Container Registry                 | Images are private; old versions are pruned automatically (newest 5 kept).                                                                                |
| Domain                                    | You already pay GoDaddy for `pumpkinpatchgames.com`; the new `hollowman` record is free.                                                                  |
| Let's Encrypt (HTTPS)                     | Free.                                                                                                                                                     |

So Hollowman adds roughly **$12–15 a month**. With Heartpatch on the same account, a **$35 a month budget alarm** covers both games with some headroom (step 1).

## Pre-flight checklist

- [ ] A computer with a terminal. Steps marked **💻 laptop** run there; **🖥️ server** steps run over SSH on the Lightsail server.
- [ ] A copy of this repo on the laptop (`git clone https://github.com/MattBaldwin/forest-chihuahuas-hollowman.git`), or `infra/scripts/server-setup.sh` downloaded from GitHub ("Download raw file").
- [ ] The AWS account Heartpatch uses (root MFA already on), or a new one (step 1).
- [ ] Your GoDaddy login.
- [ ] Admin access to the GitHub repo (the **Settings** tab is visible).

**Never paste a secret** (private key, tokens, passwords) into a chat, an issue, a PR or a commit. The steps below say exactly where each one goes.

## 1. AWS account and budget alarm

**Using Heartpatch's AWS account** (the plan): skip to the budget alarm below.

**New account only:** go to <https://aws.amazon.com/> → **Create an AWS Account**, choose **Basic support (free)**, then turn on **MFA for the root user** (account name, top right → **Security credentials** → **Assign MFA device** → **Authenticator app**). If you signed up through the newer "projects" experience and Lightsail refuses the 2 GB plan or says the instance limit is 0, request a quota increase in Lightsail → **Account** → **Service quotas** (Heartpatch hit this in 2026-10).

**Budget alarm** (AWS bills monthly in arrears; this emails you early):

1. Search the console's top bar for **Billing and Cost Management** → **Budgets**.
2. If Heartpatch already has a monthly budget, **edit it** and raise the amount to **$35**; its name can say it covers both games (for example `pumpkinpatchgames-monthly`). Otherwise **Create budget** → **Use a template** → **Monthly cost budget** → amount **$35** → your email → **Create budget**.
3. AWS emails you when actual or forecast spend crosses it. Expected spend with both games is about $24–30 a month.

## 2. Create the Lightsail server

**Why:** Lightsail is AWS's fixed-price virtual server product: one small Linux machine with predictable billing.

1. Open <https://lightsail.aws.amazon.com/>.
2. **Create instance**:
   - **Region:** **Ohio (us-east-2)**, zone A is fine. Click **Change AWS Region and Availability Zone** if it shows another region.
   - **Platform:** **Linux/Unix**. **Blueprint:** **OS Only** → **Ubuntu 24.04 LTS**. _Why:_ the setup script is written for it, and LTS gets security updates until 2029.
   - **SSH key pair:** keep the **default** key for the region (the same one Heartpatch uses is fine: it's your admin login, not the deploy key).
   - **Plan:** the **2 GB RAM** plan (about $12 a month). _Why:_ Node, Caddy and a few rooms fit with room to spare, and the setup adds 2 GB of swap as a safety net. See [step 9](#9-watching-cpu-burst-credits) for when to move up.
   - **Name:** `hollowman`. **Create instance**. It's ready in a minute or two.
3. **Attach a static IP.** Instance → **Networking** tab → **Attach static IP** → name it `hollowman-ip` → **Create**. Write the address down: it's `STATIC_IP` in the rest of this runbook. _Why:_ the default public IP changes if the instance stops; the static one never does, and DNS points at it. It must be a **new** static IP, not Heartpatch's.
4. **Firewall.** Same **Networking** tab → **IPv4 Firewall**: make sure there are exactly three rules, **SSH (TCP 22)**, **HTTP (TCP 80)** and **HTTPS (TCP 443)**; add HTTPS with **+ Add rule** if it's missing. Do the same under **IPv6 Firewall**. _Why:_ 443 serves the game and its WebSockets; 80 only redirects to HTTPS and answers Let's Encrypt's check; 22 is SSH.
   - Leave SSH open to all IPs: GitHub Actions deploys from a large, changing pool of addresses. SSH is protected instead by keys only, a separate deploy user, and fail2ban (step 3).
5. **Automatic snapshots.** Instance → **Snapshots** tab → turn on **Automatic snapshots** and pick a time, e.g. **10:00 UTC** (after the 09:00 UTC automatic-update reboot window). Lightsail keeps the last 7 daily snapshots. _Why:_ a whole-server backup you can restore in a few clicks. There's no database to back up separately.

## 3. Log in and run the setup script

**Why:** a fresh Ubuntu server has no Docker, allows password logins, and has no swap. `infra/scripts/server-setup.sh` fixes all of that in one go, and is safe to run again. It:

- installs updates and turns on **automatic security updates** (with a reboot at 09:00 UTC when a kernel update needs one; the game restarts by itself, but games in progress end),
- installs **Docker** with the compose plugin, and **rotates container logs** (10 MB × 5 per container),
- adds a **2 GB swap file**,
- creates a **`deploy` user** that only GitHub Actions uses, accepting **one SSH key**, with port forwarding and interactive terminals off. It can run Docker, which is as powerful as root; that's what deploying needs, so guard that key,
- makes SSH **key-only** (no passwords, no root login),
- turns on the **ufw firewall** (only 22, 80, 443 in; a second layer behind Lightsail's),
- turns on **fail2ban** (bans IPs that keep failing SSH logins),
- creates `/opt/hollowman` for the stack.

**💻 laptop**

1. If you don't have it yet: Lightsail → account menu → **Account** → **SSH keys** → download the **default key** for Ohio, then:
   ```sh
   mkdir -p ~/.ssh && mv ~/Downloads/LightsailDefaultKey-us-east-2.pem ~/.ssh/lightsail-admin.pem
   chmod 600 ~/.ssh/lightsail-admin.pem
   ```
   (If Heartpatch's runbook already saved it as `~/.ssh/heartpatch-admin.pem`, use that file wherever this says `lightsail-admin.pem`.)
2. **Create Hollowman's own deploy key** for GitHub Actions (no passphrase, because a robot uses it):
   ```sh
   ssh-keygen -t ed25519 -N "" -C "hollowman-github-actions-deploy" -f ~/.ssh/hollowman-deploy
   ```
   This makes `~/.ssh/hollowman-deploy` (**private**: it goes into GitHub in step 5, nowhere else) and `~/.ssh/hollowman-deploy.pub` (public: safe to copy to the server).
3. Copy the setup script and the public key to the server (from the repo folder):
   ```sh
   scp -i ~/.ssh/lightsail-admin.pem infra/scripts/server-setup.sh ~/.ssh/hollowman-deploy.pub ubuntu@STATIC_IP:
   ```
   The first time, SSH asks _"Are you sure you want to continue connecting?"_: type `yes`. (To be thorough, Lightsail's in-browser **Connect using SSH** gives you a terminal where `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` prints the fingerprint to compare.)
4. Log in:
   ```sh
   ssh -i ~/.ssh/lightsail-admin.pem ubuntu@STATIC_IP
   ```

**🖥️ server**

5. ```sh
   sudo bash server-setup.sh hollowman-deploy.pub
   ```
   It takes a few minutes. At the end it prints a line starting with your static IP and `ssh-ed25519 …`: **copy that whole line**; it's the `LIGHTSAIL_KNOWN_HOSTS` secret in step 5. (If it prints `<STATIC_IP>` instead of the address, replace that with your static IP.)
6. Check from a **new** laptop terminal that you can still log in (`ssh -i ~/.ssh/lightsail-admin.pem ubuntu@STATIC_IP`) before closing the old one. _Why:_ the script changed SSH settings; keeping one session open means you can't lock yourself out.

There's no settings file to fill in: the first deploy creates `/opt/hollowman/.env` itself (see [Changing a setting](#changing-a-setting)).

## 4. Point `hollowman.pumpkinpatchgames.com` at the server (GoDaddy)

**Why:** an **A record** maps one name to one IPv4 address. Only the `hollowman` subdomain is added; `pumpkinpatchgames.com`, `www` and Heartpatch's `play` keep working as before.

1. GoDaddy → **My Products** → next to `pumpkinpatchgames.com`, **DNS** (or **Manage DNS**).
2. **Add New Record**:
   - **Type:** `A`
   - **Name:** `hollowman`
   - **Value:** `STATIC_IP` (Hollowman's, not Heartpatch's)
   - **TTL:** `1/2 Hour` (or the lowest offered), so a mistake fixes quickly.
3. **Save**. Don't touch the existing records.
4. **💻 laptop:** check it (usually works within minutes, can take up to the TTL):
   ```sh
   dig +short hollowman.pumpkinpatchgames.com
   ```
   It should print exactly `STATIC_IP`. (Without `dig`: `nslookup hollowman.pumpkinpatchgames.com`.)

Do this **before the first deploy**: Caddy asks Let's Encrypt for the certificate when it starts, and Let's Encrypt checks that the name points at this server.

## 5. Connect GitHub to the server

**Why:** the deploy workflow needs to know where the server is, which user to log in as, the private deploy key, and the server's identity (so it can't be tricked into deploying to an impostor). Until all four secrets exist, the workflow builds and pushes the images and then **skips the deploy with a notice**; it doesn't fail.

GitHub → `forest-chihuahuas-hollowman` → **Settings** → **Secrets and variables** → **Actions** → **Repository secrets** → **New repository secret**, four times:

| Name                    | Value                            | How to get it                                                                                                                                                                                                                                     |
| ----------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LIGHTSAIL_HOST`        | `STATIC_IP`                      | The address from step 2.3 (the IP, not the domain name).                                                                                                                                                                                          |
| `LIGHTSAIL_USER`        | `deploy`                         | Literally `deploy`: the user `server-setup.sh` created.                                                                                                                                                                                           |
| `LIGHTSAIL_SSH_KEY`     | the whole **private** deploy key | Mac: `pbcopy < ~/.ssh/hollowman-deploy`, then paste. Linux: `cat ~/.ssh/hollowman-deploy` and copy everything, including the `-----BEGIN OPENSSH PRIVATE KEY-----` and `-----END …-----` lines.                                                   |
| `LIGHTSAIL_KNOWN_HOSTS` | `STATIC_IP ssh-ed25519 AAAA…`    | The line `server-setup.sh` printed at the end. Or, from the laptop: `ssh-keyscan -t ed25519 STATIC_IP 2>/dev/null`, and check it matches the fingerprint the server printed (`ssh-keyscan -t ed25519 STATIC_IP 2>/dev/null \| ssh-keygen -lf -`). |

Then delete the laptop copy of the private deploy key: `rm ~/.ssh/hollowman-deploy`. _Why:_ GitHub keeps it encrypted and you log in with your own admin key, so a second copy is only something to lose. If it's ever needed again, make a new key and re-run `server-setup.sh` with the new `.pub`.

**Image access (GHCR).** Nothing to set up. The workflow pushes `ghcr.io/mattbaldwin/hollowman-server` and `ghcr.io/mattbaldwin/hollowman-caddy`, and during each deploy logs the server in to GHCR with that run's short-lived token, then logs out. If a deploy ever fails with `denied` while pulling: GitHub → your profile → **Packages** → `hollowman-server` (and `-caddy`) → **Package settings** → **Manage Actions access** → make sure `forest-chihuahuas-hollowman` is listed.

## 6. First deploy

**What happens:** `.github/workflows/deploy.yml` runs on every push to `main`. It builds the server and Caddy images, pushes them to GHCR tagged with the commit SHA, copies the compose file and `deploy.sh` to `/opt/hollowman/incoming/` over SSH, and runs `deploy.sh`, which:

1. pulls the new images,
2. switches the containers to the new version and waits for their health checks,
3. checks that `/health` reports the new commit SHA as `version`,
4. on any failure in 2–3, **puts the previous version back** and fails the run so you see a red ❌,
5. checks the site through Caddy over HTTPS (a warning only: on the first deploy the certificate may still be arriving),
6. records the version in `/opt/hollowman/.env` and `releases.log`, and deletes images older than the previous release.

**Start it:** GitHub → **Actions** → **Deploy** → **Run workflow** → branch `main` → **Run workflow**. (Merging any PR to `main` does the same.)

**Watch it:** the run shows `preflight`, `images (server)`, `images (caddy)` and `deploy`. The `Deploy <sha>` step prints each stage. A green ✅ means the new version passed its health check.

**Check it:**

- **💻 laptop:**
  ```sh
  curl -s https://hollowman.pumpkinpatchgames.com/health
  ```
  shows `"status":"ok"` and `"version"` = the full commit SHA that was deployed (the run's title, or `git rev-parse origin/main`).
- **Browser:** open `https://hollowman.pumpkinpatchgames.com`. The address bar shows a secure connection with no warning, and the main menu loads.

If a step fails, see [Troubleshooting](#troubleshooting).

## 7. Playtest from two networks

This is the last acceptance check for #24: two people on **different networks** join one game.

1. Player A, on one network (for example home Wi-Fi), opens `https://hollowman.pumpkinpatchgames.com`, types a name and chooses **Host Game**. The lobby shows a 6-character game code.
2. Player A sends the code, or the **Copy link** link (`https://hollowman.pumpkinpatchgames.com/join/CODE`), to player B.
3. Player B, on a **different** network (for example a phone hotspot or another house; not the same Wi-Fi), opens the link, or the site → **Join Game** → enters the code.
4. Both lobbies show two players. B chooses **Ready**; A chooses **Start game**.
5. Both see each other's character in the world and see it move when the other player moves.

If it works, note it on issue #24 and close it. If joining fails, the menu says why (invalid code, full game, version mismatch or server unreachable); see Troubleshooting.

## 8. Day-to-day operations

All of these are **🖥️ server** commands. Log in as `ubuntu`, then become the deploy user and go to the stack folder:

```sh
ssh -i ~/.ssh/lightsail-admin.pem ubuntu@STATIC_IP
sudo -iu deploy
cd /opt/hollowman
```

(`docker compose` commands must run from `/opt/hollowman`: that's where `compose.yaml` and `.env` are.)

### Status and logs

```sh
docker compose ps                         # are caddy and server up and "healthy"?
docker compose logs --tail 100 server     # recent game-server logs
docker compose logs -f server             # follow live (Ctrl+C to stop)
docker compose logs --since 1h caddy      # web requests and certificate messages
cat releases.log                          # every successful deploy: time and commit
```

Server logs are JSON lines (pino); `level` 50 and above are errors. Logs are rotated at 10 MB × 5 files per container, so they can't fill the disk.

### Rolling back

A deploy that fails its health check rolls itself back. To go back from a release that **passed** the check but is broken for players:

- **The normal way:** on GitHub, revert the bad PR (the PR page has a **Revert** button) and merge the revert. It deploys like any other change.
- **Fastest (about a minute):** on the server, deploy the previous commit directly:
  ```sh
  cat releases.log                    # the line before the last is the previous release
  bin/deploy.sh <previous commit sha>
  ```
  The previous release's images are kept on the server, so this works without GitHub. The next merge to `main` deploys normally again.

### Backups

There's no database: games live in memory and end on restart. The **Lightsail automatic snapshots** (step 2.5) back up the whole server. To restore one: Lightsail → **Snapshots** → pick one → **Create new instance** (same plan) → move the static IP to the new instance (**Networking** → detach from old, attach to new). DNS and `LIGHTSAIL_KNOWN_HOSTS` stay valid, because the IP and the host key come with the snapshot. Delete the old instance once the new one works.

### Changing a setting

`/opt/hollowman/.env` holds optional settings (`LOG_LEVEL`, `SHUTDOWN_TIMEOUT_MS`) and the deployed tag (`FCH_TAG`, written by `deploy.sh`; don't edit it by hand). `infra/compose/.env.prod.example` lists them. Edit with `nano .env`, then recreate the server so it reads the change:

```sh
docker compose up -d server
```

`NODE_ENV`, `PORT`, `HOST`, `GIT_SHA` and `ALLOWED_ORIGINS` are fixed by the compose file, so they can't be wrong.

**The Hollowman's generated chat lines (#230, an owner step).** To let the Claude API write his
replies, add `ANTHROPIC_API_KEY=<key>` to `/opt/hollowman/.env` on the server (type it there; never
paste it into a chat, an issue, a PR or a commit), then `docker compose up -d server`. The server
log's `hollowman voice` line then says `"voice":"MODEL"`. Without the key he uses his scripted
fallback lines. The `HOLLOWMAN_*` settings (model, call cap per game) are optional; see
`infra/compose/.env.prod.example`.

## 9. Watching CPU burst credits

Lightsail instances have **burstable** CPUs: each plan can run at a baseline level indefinitely and bank credits while below it, then spend them to go above it. When the credits run out, the CPU is held to the baseline, and the game server's 20 Hz tick can start to stutter (rubber-banding, late snapshots) during busy games.

**Where to look:** Lightsail → `hollowman` → **Metrics** tab:

- **CPU utilization**: the graph shades a **sustainable zone** (at or below the baseline: free to run forever) and a **burstable zone** above it (spends credits).
- **Burst capacity (percentage)** and **Burst capacity (minutes)**: how many credits are left. Full is 100 %.

**Set an alarm** (once): on the **Burst capacity (percentage)** graph → **Add alarm** → when it is **less than or equal to 20 %** for **2 of 2** five-minute periods → notify by email. Do the same with **CPU utilization greater than or equal to** the top of the sustainable zone for 30 minutes if you want an earlier warning.

**When to move up a plan:**

- burst capacity reaches **0 %** during playtests, or keeps sliding down day after day instead of refilling between sessions; or
- CPU utilization sits in the burstable zone for most of a playtest; or
- players report stutter that lines up with a CPU spike in the graph; or
- memory pressure: `free -h` on the server shows swap in steady use (more than a few hundred MB).

**How to move up:** Lightsail can't resize a running instance in place. Take a manual snapshot (**Snapshots** → **Create snapshot**), then **Create new instance** from it and pick the next plan up (4 GB, about $24 a month), move the static IP to the new instance, check `https://hollowman.pumpkinpatchgames.com/health`, and delete the old instance. DNS and the GitHub secrets stay as they are. Raise the budget alarm by the price difference.

## Troubleshooting

| Symptom                                                               | Likely cause and fix                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deploy run says **"Deploy skipped: repository secrets not set yet"**  | Expected until step 5 is done. The notice lists the missing secrets. They must be **repository** secrets (not environment secrets).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `Permission denied (publickey)` in the deploy job                     | `LIGHTSAIL_SSH_KEY` isn't the whole private key, or `server-setup.sh` was run with a different `.pub`. Re-run setup with the matching `.pub`. `LIGHTSAIL_USER` must be `deploy`.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `Host key verification failed` in the deploy job                      | `LIGHTSAIL_KNOWN_HOSTS` doesn't match. On the server, `cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub` prints the key; the secret is `STATIC_IP` + a space + that. (If you rebuilt the server from scratch, it changes; that's what it's for.)                                                                                                                                                                                                                                                                                                                                                                      |
| `Connection timed out` in the deploy job                              | The Lightsail firewall is missing SSH 22, or `LIGHTSAIL_HOST` isn't the static IP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `denied` / `unauthorized` when pulling images                         | See "Image access (GHCR)" in step 5.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `rolled back to <sha>, which is healthy`                              | The new version didn't start or `/health` didn't report its SHA. Players are on the previous version. The job log shows the last 60 lines of server and Caddy logs.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `port 443 was still in use when Caddy started` (or 80)                | Docker refused to publish Caddy's port because something still held it: usually the old Caddy's port proxy being torn down during the switch, otherwise another program on the server. `deploy.sh` logs who held it, waits up to 30 s for it to be released and starts again (up to 4 tries), so a passing deploy needs nothing. If the port is still held after the wait and no container publishes it, the deploy stops at once with `still held after 30 s by a process outside Docker` and the listener (ADR 0026). Run `sudo ss -ltnp 'sport = :443'` and stop that program; only Caddy may listen on 80 and 443. |
| Smoke `browser check` fails waiting for `game-hud` or the first frame | The log prints, for each browser, every load phase (`worldgen`, `scenery`, `assets`, `first-frame` …) and the main-thread tasks over 250 ms since the start. A phase that grew points at the change that slowed it. A long task after `first-frame` is shader compilation in software rendering. Don't raise the timeout without these numbers.                                                                                                                                                                                                                                                                        |
| `first deploy failed, so there is no previous release`                | The very first deploy didn't become healthy. Read the logs in the job output, fix in a PR, merge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Warning** `…failed through Caddy`                                   | Usually the certificate on the very first deploy, or DNS. Check `dig +short hollowman.pumpkinpatchgames.com` shows `STATIC_IP`, then `docker compose logs caddy` for `certificate obtained` or an error. Caddy keeps retrying by itself.                                                                                                                                                                                                                                                                                                                                                                               |
| Browser says **"Your connection is not private"**                     | The certificate isn't issued yet. Same checks as above. Port 80 must be open in Lightsail (Let's Encrypt checks over it).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| The menu says **server unreachable** when hosting                     | `curl https://hollowman.pumpkinpatchgames.com/health`. If that works, check the browser's console for a refused `wss://` connection, and `docker compose logs server` for `rejected websocket from disallowed origin` (the page must be opened at exactly `https://hollowman.pumpkinpatchgames.com`).                                                                                                                                                                                                                                                                                                                  |
| Site doesn't load at all                                              | `docker compose ps` on the server. Lightsail firewall has 80 and 443? `dig` shows the right IP?                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Server keeps restarting                                               | `docker compose logs --tail 100 server`. `Invalid server configuration:` lists the bad `.env` setting.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Stutter or rubber-banding in busy games                               | See [step 9](#9-watching-cpu-burst-credits).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Disk filling up                                                       | `df -h /`, then `docker system df`. Old images are removed by each deploy; `docker image prune` clears dangling ones.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| A deploy run was cancelled or lost its connection mid-deploy          | The containers may be on the new version while `.env` still names the old one. Re-run the same deploy so they agree: `bin/deploy.sh <sha>` with the commit from the run's title (or Actions → Deploy → **Re-run jobs**).                                                                                                                                                                                                                                                                                                                                                                                               |
| A whole-server problem                                                | Restore a Lightsail snapshot (see "Backups").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Testing the deploy setup locally

You don't need AWS to test changes to `infra/`. From the repo root, with Docker running:

```sh
infra/scripts/local-smoke.sh
```

It builds both images, pushes them to a throwaway local registry, and runs the real `deploy.sh` against a temporary stack on your machine, using `localhost` with a certificate from Caddy's own internal CA (the TLS-less local mode: no Let's Encrypt). It then checks: `/health` and its version through Caddy; the client, its cache and security headers; HTTP → HTTPS; that the server port isn't reachable from outside; CORS and WebSocket origin checks; two players hosting and joining one game over `wss`; that a release failing its health check rolls back; that a deploy stops at once, naming the process, when something outside Docker keeps 443 held; that a switch waits when port 443 is still held as Caddy starts (it holds the port from another process for 15 s on purpose, so the log shows `port 443 was still in use` once); that only the current and previous images are kept; and a manual rollback with the registry offline. Unlike the server, it publishes Caddy on `127.0.0.1` only (a `compose.override.yaml` in the temporary stack folder), and holds `127.0.0.2:443` for the whole run, as some CI runners do (ADR 0026). It needs `ss` (iproute2) as well as Docker and curl. Everything is removed afterwards (`KEEP=1` leaves it running to poke at).

With `SMOKE_BROWSER=1` (after `pnpm install` and `pnpm exec playwright install chromium`), two Chromium players also host, join and start a game under the site's real headers, and any page error, CSP violation or failed request fails the run. It waits until each browser has drawn its first game frame (the `fch:game:first-frame` User Timing mark), then prints how long each load phase took and the long main-thread tasks since the start, so a slow run shows where its time went. Ready (non-draft) pull requests that touch the deploy files run the script this way in GitHub Actions (drafts run it once marked ready, ADR 0051).

To click around the production build by hand instead:

```sh
touch infra/compose/.env
FCH_TAG=local docker compose -f infra/compose/docker-compose.prod.yml \
  -f infra/compose/docker-compose.local.yml up -d --build --wait
open https://localhost:8443    # accept the certificate warning (local CA)
```

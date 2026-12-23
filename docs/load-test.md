# Load test

Many simulated editors typing into one document at the same time, against one or two API
instances synced through Redis. All numbers below come from the JSON files the runs wrote to
`loadtest/results/` (git-ignored) on 2026-12-23. Nothing is estimated.

## Setup

|                  |                                                                                                                     |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| Machine          | One laptop: 12th Gen Intel Core i5-1235U (12 threads), 16 GB RAM, Windows 11                                        |
| Everything on it | Both API instances, nginx, MongoDB 7.0, Redis (Memurai), and the load generator                                     |
| API              | The production build (`server/dist`), `COLLAB_REDIS=true`, `LOG_LEVEL=warn`, debounce 2 s / max 10 s                |
| nginx            | 1.30.9, the repo's `deploy/nginx.conf` with the upstream pointed at 127.0.0.1:4001 and :4002, round robin, 1 worker |
| Load generator   | `loadtest/run.ts`: one Node process running every editor                                                            |

**Why native and not Docker.** `docker-compose.yml` (profile `scale`) runs the same topology in
containers, but Docker Desktop's data didn't fit on this machine's system drive, so I ran the
same binaries natively with `scripts/scale-local.mjs`. The compose file and Dockerfile were not
built or run here (a shortcut).

**What each editor does.** Each editor is a real Hocuspocus client (the browser's provider, over
Node's `ws`) with its own user and access token. Editor _i_ connects to URL _i_ mod _k_, so for
the two-instance runs half the editors are on each instance. Each editor types one character into
its own paragraph every 250–750 ms (500 ms on average), so 60 editors aim for about 120 keystrokes
a second and 100 editors for about 200.

**What is measured.**

- **Latency.** Each keystroke also writes the sender's timestamp into a shared Yjs map, in the
  same transaction. Every other editor records how long that update took to arrive. All processes
  share one clock. "Other instance" means the receiver is connected to a different instance from
  the sender, so the update went through Redis.
- **Convergence.** After typing stops, every editor's Yjs state vector and text are compared until
  all match. The time is from the last keystroke.
- **Saved.** The run then polls MongoDB until the stored state matches the editors' text.
- **Server CPU and memory.** Sampled once a second per instance with `pidusage`. 100% is one
  core.

```bash
npm run build -w shared && npm run build -w server
node scripts/scale-local.mjs --instances 2 --nginx-port 8088   # 8080 was taken on this machine
npm run run -w loadtest -- --editors 60 --seconds 60 --label two-instances-60
npm run run -w loadtest -- --editors 100 --seconds 60 --label two-instances-100
npm run run -w loadtest -- --editors 100 --seconds 60 --urls ws://127.0.0.1:4001/collab --label one-instance-100
npm run run -w loadtest -- --editors 60 --seconds 60 --urls ws://127.0.0.1:8088/collab --label nginx-60
```

The seed step refuses any `MONGO_URI` that isn't a database on this machine.

## Results

Every run: all editors connected, no connection failures, no disconnects, all editors converged,
and the saved state matched.

| Run               | Editors | Instances        | Keystrokes | Per second | Converged after | Connect all |
| ----------------- | ------- | ---------------- | ---------- | ---------- | --------------- | ----------- |
| two-instances-60  | 60      | 2, direct        | 6,712      | 112        | 451 ms          | 836 ms      |
| nginx-60          | 60      | 2, through nginx | 6,715      | 112        | 514 ms          | 635 ms      |
| two-instances-100 | 100     | 2, direct        | 8,584      | 143        | 1,197 ms        | 1,176 ms    |
| one-instance-100  | 100     | 1                | 9,138      | 152        | 858 ms          | 1,488 ms    |

**Latency from keystroke to arrival at every other editor, in milliseconds**

| Run                              | Deliveries | p50 | p95 | p99 | max |
| -------------------------------- | ---------- | --- | --- | --- | --- |
| two-instances-60, all            | 395,771    | 65  | 168 | 269 | 886 |
| — same instance                  | 194,561    | 51  | 138 | 215 | 557 |
| — other instance (through Redis) | 201,210    | 80  | 187 | 307 | 886 |
| nginx-60, all                    | 396,155    | 65  | 151 | 226 | 707 |
| two-instances-100, all           | 849,816    | 208 | 410 | 497 | 769 |
| — same instance                  | 420,616    | 195 | 387 | 470 | 628 |
| — other instance (through Redis) | 429,200    | 220 | 428 | 517 | 769 |
| one-instance-100, all            | 904,662    | 144 | 314 | 395 | 602 |

In the nginx run every editor used the same URL, so the script can't tell which instance each
one landed on; only the combined figure is meaningful. Both instances' CPU shows nginx spread
them.

**Server CPU (average / peak) and peak memory**

| Run               | Instance 1         | Instance 2             |
| ----------------- | ------------------ | ---------------------- |
| two-instances-60  | 71% / 101%, 148 MB | 71% / 122%, 148 MB     |
| nginx-60          | 68% / 106%, 159 MB | 64% / 92%, 158 MB      |
| two-instances-100 | 42% / 69%, 152 MB  | 40% / 86%, 158 MB      |
| one-instance-100  | 24% / 50%, 157 MB  | idle (0% / 3%), 152 MB |

## What this shows

- **60 editors, two instances: works with room to spare.** Median delivery 65 ms, p99 269 ms.
  Going through Redis to the other instance adds about 29 ms at the median (80 vs 51 ms) and
  92 ms at p99 (307 vs 215 ms). The editors typed 112 keystrokes a second out of about 120
  intended, so the generator kept up.
- **nginx costs nothing measurable** at this size: its figures match the direct run.
- **At 100 editors the load generator is the bottleneck, not the servers.** The editors managed
  143–152 keystrokes a second out of about 200 intended, while the servers sat at 24–42% of a
  core on average. One Node process applying every update for 100 Yjs documents (about 14,000
  merges a second) falls behind, and its own event-loop delay is part of the measured latency. So
  the 100-editor latencies are upper bounds, and they don't say two instances are slower than
  one. A fair 100+ test needs the editors split across several generator processes or machines.
- **I can't explain why server CPU was lower at 100 editors than at 60**, with more keystrokes a
  second. I didn't investigate further. A plausible cause is that a slower generator sends
  updates in bigger bursts that Hocuspocus handles more cheaply, but that is unverified.
- **Correctness held every time:** every run converged and saved exactly what the editors had.

## Limits of this test

- One machine runs everything, so the servers, Redis, MongoDB and the generator compete for the
  same CPU, and no real network sits between them. Production latency adds the network: Render
  in one region, MongoDB Atlas and Upstash elsewhere.
- One document. Many documents across instances would spread the load differently; with a single
  document every instance relays every update.
- Editors only type single characters. No pastes, formatting, comments, or presence-heavy
  scrolling.
- Windows: the instances were stopped with SIGINT, which on Windows ends them without the
  graceful flush. That doesn't affect these numbers, since each run checks MongoDB before it ends.

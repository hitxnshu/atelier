/**
 * Load test: N simulated editors type into one document at the same time.
 *
 *   node --env-file=../server/.env --import tsx run.ts --editors 100 --seconds 60 \
 *     --urls ws://127.0.0.1:4001/collab,ws://127.0.0.1:4002/collab --label two-instances
 *
 * Each editor is a real Hocuspocus client (the browser's provider, over Node's ws), with its own
 * user and access token. Editor i connects to urls[i % urls.length], so we know which instance
 * holds it. Every keystroke also stamps the editor's send time in a shared Y.Map in the same Yjs
 * transaction; every other editor records how long that update took to arrive. All processes run
 * on one machine, so they share one clock.
 *
 * Seeds its own users, workspace and document in the LOCAL database only (refuses anything else).
 * Prints a summary and writes it to results/<label>.json.
 */
import { isLocalMongo } from './localMongo';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { resolve } from 'node:path';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import mongoose from 'mongoose';
import pidusage from 'pidusage';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { signAccess } from '../server/src/auth/tokens';
import { DocumentModel } from '../server/src/models/Document';
import { User } from '../server/src/models/User';
import { Workspace } from '../server/src/models/Workspace';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const EDITORS = Number(arg('editors', '60'));
const SECONDS = Number(arg('seconds', '60'));
const URLS = arg('urls', 'ws://127.0.0.1:4001/collab,ws://127.0.0.1:4002/collab').split(',');
const LABEL = arg('label', `${EDITORS}-editors`);
/** Average typing speed per editor: one keystroke every 500ms, with jitter. */
const KEYSTROKE_MS = Number(arg('keystroke-ms', '500'));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const percentile = (sorted: number[], p: number) =>
  sorted.length
    ? (sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0)
    : 0;
const stats = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return {
    samples: s.length,
    p50: percentile(s, 50),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
    max: s.at(-1) ?? 0,
  };
};

async function seed() {
  const uri = process.env.MONGO_URI ?? '';
  // WHY: this creates users and documents directly. It must never touch a real database.
  if (!isLocalMongo(uri)) throw new Error('Refusing to run: MONGO_URI is not a local database.');
  await mongoose.connect(uri);
  const tag = Date.now().toString(36);
  const users = await User.insertMany(
    Array.from({ length: EDITORS }, (_, i) => ({
      name: `Load ${i + 1}`,
      email: `load-${tag}-${i}@loadtest.invalid`,
      // Not a real hash: these accounts can never sign in, they only get tokens minted below.
      passwordHash: 'loadtest-no-login',
    })),
  );
  const owner = users[0];
  if (!owner) throw new Error('need at least one editor');
  const workspace = await Workspace.create({
    name: `Load test ${tag}`,
    members: users.map((u, i) => ({ userId: u._id, role: i === 0 ? 'owner' : 'editor' })),
  });
  const doc = await DocumentModel.create({
    workspaceId: workspace._id,
    title: `Load test ${tag}`,
    createdBy: owner._id,
  });
  return { documentId: String(doc._id), userIds: users.map((u) => String(u._id)) };
}

interface Editor {
  index: number;
  instance: number;
  doc: Y.Doc;
  provider: HocuspocusProvider;
  socket: HocuspocusProviderWebsocket;
  synced: boolean;
  disconnects: number;
  /** The paragraph this editor types into. */
  text: Y.XmlText;
}

function sampleServers() {
  let pids: { name: string; pid: number }[] = [];
  try {
    pids = JSON.parse(readFileSync(resolve('.pids.json'), 'utf8')) as typeof pids;
  } catch {
    // No process list (servers started another way): skip CPU and memory.
  }
  const samples = new Map<string, { cpu: number[]; rssMb: number[] }>();
  const timer = setInterval(() => {
    for (const { name, pid } of pids)
      pidusage(pid)
        .then((s) => {
          const entry = samples.get(name) ?? { cpu: [], rssMb: [] };
          entry.cpu.push(s.cpu);
          entry.rssMb.push(s.memory / 1024 / 1024);
          samples.set(name, entry);
        })
        .catch(() => undefined);
  }, 1000);
  return () => {
    clearInterval(timer);
    return [...samples].map(([name, s]) => ({
      name,
      cpuAvg: Math.round(s.cpu.reduce((a, b) => a + b, 0) / Math.max(1, s.cpu.length)),
      cpuMax: Math.round(Math.max(0, ...s.cpu)),
      rssMaxMb: Math.round(Math.max(0, ...s.rssMb)),
    }));
  };
}

async function main() {
  const { documentId, userIds } = await seed();
  console.log(`document ${documentId}, ${EDITORS} editors, ${SECONDS}s, ${URLS.length} url(s)`);

  // latency[observerInstance === senderInstance ? 'same' : 'cross']
  const latency = { same: [] as number[], cross: [] as number[] };
  const editors: Editor[] = [];
  const connectStarted = Date.now();
  let connectFailures = 0;

  for (let i = 0; i < EDITORS; i++) {
    const instance = i % URLS.length;
    const doc = new Y.Doc();
    const socket = new HocuspocusProviderWebsocket({
      url: URLS[instance] as string,
      WebSocketPolyfill: WebSocket,
    });
    const editor: Editor = {
      index: i,
      instance,
      doc,
      socket,
      synced: false,
      disconnects: 0,
      text: new Y.XmlText(''),
      provider: new HocuspocusProvider({
        websocketProvider: socket,
        name: documentId,
        document: doc,
        token: signAccess(userIds[i] as string),
        onSynced: () => {
          editor.synced = true;
        },
        onAuthenticationFailed: () => {
          connectFailures++;
        },
        onDisconnect: () => {
          editor.disconnects++;
        },
      }),
    };
    editor.provider.attach();
    // Each stamp: { at: send time, from: sender's instance }. Our own are skipped.
    doc.getMap<{ at: number; from: number }>('stamps').observe((event, tx) => {
      if (tx.local) return;
      const now = Date.now();
      for (const key of event.keysChanged) {
        const stamp = doc.getMap<{ at: number; from: number }>('stamps').get(key);
        if (!stamp) continue;
        (stamp.from === instance ? latency.same : latency.cross).push(now - stamp.at);
      }
    });
    editors.push(editor);
  }
  const connectDeadline = Date.now() + 60_000;
  while (editors.some((e) => !e.synced) && Date.now() < connectDeadline) await sleep(100);
  const connected = editors.filter((e) => e.synced).length;
  const connectMs = Date.now() - connectStarted;
  console.log(`${connected}/${EDITORS} synced in ${connectMs}ms`);

  // Each editor types into its own paragraph, like people working in different sections.
  for (const e of editors) {
    const p = new Y.XmlElement('paragraph');
    p.insert(0, [e.text]);
    e.doc.getXmlFragment('default').push([p]);
  }
  await sleep(2000);

  const stopSampling = sampleServers();
  const typingEnds = Date.now() + SECONDS * 1000;
  let keystrokes = 0;
  const typists = editors.map(async (e) => {
    const text = e.text;
    while (Date.now() < typingEnds) {
      await sleep(KEYSTROKE_MS * (0.5 + Math.random()));
      e.doc.transact(() => {
        text.insert(text.length, String.fromCharCode(97 + Math.floor(Math.random() * 26)));
        e.doc.getMap('stamps').set(`e${e.index}`, { at: Date.now(), from: e.instance });
      });
      keystrokes++;
    }
  });
  await Promise.all(typists);
  const servers = stopSampling();

  // Convergence: every editor ends with exactly the same document.
  const snapshot = (e: Editor) =>
    Y.encodeStateVector(e.doc).join(',') + '|' + e.doc.getXmlFragment('default').toString();
  const convergeStart = Date.now();
  let converged = false;
  while (Date.now() - convergeStart < 30_000) {
    const first = snapshot(editors[0] as Editor);
    if (editors.every((e) => snapshot(e) === first)) {
      converged = true;
      break;
    }
    await sleep(200);
  }
  const convergeMs = Date.now() - convergeStart;

  // Saved state: MongoDB ends with the same text (debounced saves: up to ~10s later).
  const expected = (editors[0] as Editor).doc.getXmlFragment('default').toString();
  let savedMatches = false;
  const saveStart = Date.now();
  while (Date.now() - saveStart < 30_000) {
    const saved = await DocumentModel.findById(documentId).select('+ydocState');
    if (saved?.ydocState) {
      const d = new Y.Doc();
      Y.applyUpdate(d, new Uint8Array(saved.ydocState));
      if (d.getXmlFragment('default').toString() === expected) {
        savedMatches = true;
        break;
      }
    }
    await sleep(500);
  }

  const result = {
    label: LABEL,
    when: new Date().toISOString(),
    machine: {
      cpus: cpus().length,
      cpuModel: cpus()[0]?.model,
      memoryGb: Math.round(totalmem() / 2 ** 30),
    },
    editors: EDITORS,
    seconds: SECONDS,
    urls: URLS,
    connected,
    connectFailures,
    connectMs,
    disconnects: editors.reduce((n, e) => n + e.disconnects, 0),
    keystrokes,
    keystrokesPerSecond: Math.round(keystrokes / SECONDS),
    latencyMs: {
      all: stats([...latency.same, ...latency.cross]),
      sameInstance: stats(latency.same),
      otherInstance: stats(latency.cross),
    },
    converged,
    convergeMs,
    savedMatches,
    servers,
  };
  console.log(JSON.stringify(result, null, 2));
  mkdirSync(resolve('results'), { recursive: true });
  writeFileSync(resolve(`results/${LABEL}.json`), JSON.stringify(result, null, 2));

  for (const e of editors) {
    e.provider.destroy();
    e.socket.destroy();
  }
  await mongoose.disconnect();
  process.exit(converged && savedMatches && connected === EDITORS ? 0 : 1);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

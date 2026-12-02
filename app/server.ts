import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fixtureEvidence, type DemoEvidence, type Scenario } from './evidence.ts';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/console.js', ['console.js', 'text/javascript']],
]);

async function getEvidence(scenario: Scenario): Promise<DemoEvidence> {
  try {
    const file = await readFile(new URL('../.data/chain-evidence.json', import.meta.url), 'utf8');
    const data = JSON.parse(file) as Partial<Record<Scenario, DemoEvidence>>;
    const candidate = data[scenario];
    if (candidate?.mode === 'anvil' && candidate.scenario === scenario && candidate.chainId === 31337 && candidate.input) {
      return candidate;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return fixtureEvidence(scenario);
}

const port = Number(process.env.PORT ?? '4173');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid server port');

createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'");
  response.setHeader('Cache-Control', 'no-store');
  try {
    if (request.method !== 'GET') {
      response.writeHead(405, { Allow: 'GET' }).end();
      return;
    }
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname === '/api/evidence') {
      const scenario = url.searchParams.get('scenario') ?? 'accepted';
      if (scenario !== 'accepted' && scenario !== 'rejected') {
        response.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"Unknown scenario"}');
        return;
      }
      const result = await getEvidence(scenario);
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(result));
      return;
    }
    const asset = assets.get(url.pathname);
    if (!asset) {
      response.writeHead(404).end();
      return;
    }
    const [file, type] = asset;
    const body = await readFile(new URL(`./web/${file}`, import.meta.url));
    response.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` }).end(body);
  } catch (error) {
    console.error(error);
    response.writeHead(500, { 'Content-Type': 'application/json' }).end('{"error":"Evidence unavailable"}');
  }
}).listen(port, '127.0.0.1', () => console.log(`ProofThenPay: http://127.0.0.1:${port}`));

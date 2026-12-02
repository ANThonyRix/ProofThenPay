import { readFile } from 'node:fs/promises';
import { createPublicClient, http } from 'viem';
import { hashJson, hashReport, normalizeInput, rpcTransferReader, verifyReport, type JobInput, type Transfer } from '../app/evidence.ts';

const [command, file, rpc] = process.argv.slice(2);
if (!file || !rpc || (command !== 'collect' && command !== 'verify')) {
  console.error('Usage: npm run report -- collect|verify <input.json> <rpc-url>');
  process.exit(2);
}
const source = JSON.parse(await readFile(file, 'utf8')) as { input: JobInput; report?: Transfer[] };
const input = normalizeInput(source.input);
const readTransfers = rpcTransferReader(createPublicClient({ transport: http(rpc) }));
if (command === 'collect') {
  const report = await readTransfers(input);
  console.log(JSON.stringify({ input, report, inputHash: hashJson(input), reportHash: hashReport(input, report) }, null, 2));
} else {
  if (!source.report) throw new Error('Report is missing');
  const result = await verifyReport(input, source.report, readTransfers);
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
}

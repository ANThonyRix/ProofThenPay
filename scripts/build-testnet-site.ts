import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const artifact = async (name: string) => JSON.parse(await readFile(new URL(`../out/${name}.sol/${name}.json`, import.meta.url), 'utf8'));
const [escrow, registry] = await Promise.all([artifact('JobEscrow'), artifact('JobRegistry')]);
await build({
  entryPoints: [fileURLToPath(new URL('../app/web-testnet/testnet.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('../proofthenpay-site/assets/testnet.js', import.meta.url)),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  define: {
    __TESTNET_CONTRACTS__: JSON.stringify({
      escrowAbi: escrow.abi,
      registryAbi: registry.abi,
      escrowBytecode: escrow.bytecode.object,
      escrowRuntime: escrow.deployedBytecode.object,
      immutables: Object.values(escrow.deployedBytecode.immutableReferences).flat(),
    }),
  },
});

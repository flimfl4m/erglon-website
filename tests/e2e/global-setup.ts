// Every e2e test needs the preview running: say how to start it instead of failing 60 times.
export default async function globalSetup(): Promise<void> {
  const base = `http://127.0.0.1:${Number(process.env.PORT || 4530)}`;
  const r = await fetch(`${base}/api/health.php`).catch(() => null);
  await r?.arrayBuffer().catch(() => undefined); // always drain (see tests/api/lib.mjs fetchDrained)
  if (!r || r.status !== 200) {
    throw new Error(`test:e2e needs the local site on ${base}: run \`npm run preview\` first (health: ${r ? r.status : 'no answer'}).`);
  }
}

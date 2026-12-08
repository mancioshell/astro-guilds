function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}. See README.md for deployment setup.`);
  return value;
}

try {
  const projectId = requiredEnv("VERCEL_PROJECT_ID");
  const orgId = requiredEnv("VERCEL_ORG_ID");
  const token = requiredEnv("VERCEL_TOKEN");
  const url = new URL(`https://api.vercel.com/v10/projects/${encodeURIComponent(projectId)}/env`);
  if (orgId.startsWith("team_")) url.searchParams.set("teamId", orgId);

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Could not read the Vercel project environment (HTTP ${response.status}).`);
  const { envs } = await response.json();
  if (!Array.isArray(envs)) throw new Error("Vercel returned an unexpected environment variable list.");

  const keys = new Set(envs.filter(({ target }) => target?.includes("production")).map(({ key }) => key));
  const upstash = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"];
  const kv = ["KV_REST_API_URL", "KV_REST_API_TOKEN"];
  const required = upstash.some((key) => keys.has(key)) ? upstash : kv;
  if (!required.every((key) => keys.has(key))) {
    throw new Error("Connect Upstash Redis to the Vercel Production environment before deploying.");
  }
  console.log("Found the linked Redis credentials in Vercel Production.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not verify the linked Redis.");
  process.exitCode = 1;
}

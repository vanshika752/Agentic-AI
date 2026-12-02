import { config as loadEnv } from "dotenv";
import path from "node:path";
import { TRUSTED_SOURCES } from "../config/sources";
import { tinyFetchBatch } from "../lib/tinyfish";

loadEnv({ path: path.resolve(process.cwd(), ".env.local") });

async function main() {
  if (!process.env.TINYFISH_API_KEY?.trim()) {
    console.error("Error: TINYFISH_API_KEY is missing in .env.local");
    process.exit(1);
  }

  console.log(`Testing ${TRUSTED_SOURCES.length} trusted sources with TinyFish Fetch...\n`);

  const urls = TRUSTED_SOURCES.map((s) => s.url);
  const results = await tinyFetchBatch(urls);

  const rows = TRUSTED_SOURCES.map((src) => {
    const res = results.get(src.url);
    const status = res?.status ?? "failed";
    const chars = res?.text.length ?? 0;
    const preview = (res?.text ?? res?.error ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);

    return {
      name: src.name,
      status,
      chars,
      preview,
    };
  });

  console.table(rows);

  const ok = rows.filter((r) => r.status === "ok").length;
  const thin = rows.filter((r) => r.status === "thin").length;
  const failed = rows.filter((r) => r.status === "failed").length;
  console.log(`\nSummary: ${ok} ok, ${thin} thin, ${failed} failed (out of ${rows.length}).`);
}

main().catch((err) => {
  console.error("test-sources failed:", err);
  process.exit(1);
});

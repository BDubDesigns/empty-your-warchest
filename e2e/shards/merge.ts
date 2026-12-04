/**
 * Folds what each CI machine measured into the timings file (plan.ts mergeTimings).
 * Run by CI after the e2e shards, with Node's own TypeScript support:
 *
 *   node e2e/shards/merge.ts <timings out> <previous timings, may be missing> <shard times...>
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mergeTimings, parseTimings, type ShardTimes } from './plan.ts';

const [out, previousFile, ...shardFiles] = process.argv.slice(2);
if (!out || !previousFile) throw new Error('Usage: merge.ts <out> <previous> <shard times...>');
const previous = existsSync(previousFile) ? parseTimings(readFileSync(previousFile, 'utf8')) : null;
const shards = shardFiles.map((file) => JSON.parse(readFileSync(file, 'utf8')) as ShardTimes);
const timings = mergeTimings(previous, shards, new Date());
writeFileSync(out, JSON.stringify(timings, null, 1));
const measured = shards.reduce((sum, shard) => sum + Object.keys(shard.times).length, 0);
console.log(
  `Timings: ${Object.keys(timings.tests).length} tests (${measured} measured this run, from ` +
    `${shards.length} shards), averaged over ${timings.runs} runs.`,
);

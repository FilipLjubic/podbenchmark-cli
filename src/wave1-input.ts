import { Effect, FileSystem } from "effect";
import { TARGET_DESTINATIONS, type Destination } from "shared/kernel/enums";
import { z } from "zod";
import { usageFailure, type CliFailure } from "./failure";

const destinationSet: ReadonlySet<string> = new Set(TARGET_DESTINATIONS);

function isDestination(value: string): value is Destination {
  return destinationSet.has(value);
}

export function parseDestinations(
  raw: string | undefined,
  fallback: Destination
): Effect.Effect<Destination[], CliFailure> {
  if (raw === undefined || raw.trim() === "") return Effect.succeed([fallback]);
  const seen = new Set<string>();
  const result: Destination[] = [];
  for (const part of raw.split(",")) {
    const code = part.trim().toUpperCase();
    if (!code) continue;
    if (!isDestination(code)) {
      return Effect.fail(
        usageFailure(
          `--to ${JSON.stringify(part.trim())} is not one of ${TARGET_DESTINATIONS.join(", ")}.`
        )
      );
    }
    if (!seen.has(code)) {
      seen.add(code);
      result.push(code);
    }
  }
  if (result.length === 0) {
    return Effect.fail(
      usageFailure(
        `--to must include at least one of ${TARGET_DESTINATIONS.join(", ")}.`
      )
    );
  }
  return Effect.succeed(result);
}

export function parseKeyValuePairs(
  entries: readonly string[],
  flagName: string
): Effect.Effect<Record<string, string>, CliFailure> {
  const result: Record<string, string> = {};
  for (const entry of entries) {
    const index = entry.indexOf("=");
    if (index <= 0) {
      return Effect.fail(
        usageFailure(
          `${flagName} ${JSON.stringify(entry)} must be formatted as key=value.`
        )
      );
    }
    const key = entry.slice(0, index).trim();
    const val = entry.slice(index + 1).trim();
    if (!key || !val) {
      return Effect.fail(
        usageFailure(
          `${flagName} ${JSON.stringify(entry)} must have a non-empty key and value.`
        )
      );
    }
    result[key] = val;
  }
  return Effect.succeed(result);
}

const readStdin = (): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    process.stdin.on("data", chunk => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });

export function readJsonInput(
  file: string | undefined,
  allowImplicitStdin: boolean
): Effect.Effect<unknown | undefined, CliFailure, FileSystem.FileSystem> {
  return Effect.gen(function* () {
    let raw: string | undefined;
    if (file === "-") {
      raw = yield* Effect.tryPromise({
        try: readStdin,
        catch: () => usageFailure("Could not read JSON from stdin."),
      });
    } else if (file !== undefined) {
      const fs = yield* FileSystem.FileSystem;
      raw = yield* fs.readFileString(file).pipe(
        Effect.mapError(() => usageFailure(`Could not read JSON file ${file}.`))
      );
    } else if (allowImplicitStdin && !process.stdin.isTTY) {
      const text = yield* Effect.tryPromise({
        try: readStdin,
        catch: () => usageFailure("Could not read JSON from stdin."),
      });
      if (text.trim() !== "") raw = text;
    }
    if (raw === undefined) return undefined;
    if (raw.trim() === "") {
      return yield* Effect.fail(usageFailure("JSON input is empty."));
    }
    return yield* Effect.try({
      try: (): unknown => JSON.parse(raw),
      catch: () => usageFailure("Input is not valid JSON."),
    });
  });
}

export const looseRecordSchema = z.record(z.string(), z.unknown());

export function formatDayRange(
  min: number | null,
  max: number | null
): string {
  if (min === null && max === null) return "-";
  const low = min ?? max;
  const high = max ?? min;
  return low === high ? `${low}d` : `${low}-${high}d`;
}

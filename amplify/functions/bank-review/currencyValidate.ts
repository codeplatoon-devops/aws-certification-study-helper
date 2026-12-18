/**
 * On-draw Bedrock currency check for bank items. Writes are done by the
 * handler. Converse uses Standard tier (Flex is not available on Converse
 * for this Grok profile).
 *
 * Does not import officialDocsSearch (JSON import attributes break Amplify
 * Lambda typecheck). Excerpts come from the item's existing notes/cite.
 */
import { FOXTROT_GROK_PROFILE_ARN } from "../xai-study/chatProfile.ts";
import {
  bankItemSourceUrl,
  correctAnswerTexts,
  notesWithSource,
  sampleItems,
  type StoredBankItem,
} from "../../../shared/bankReview.ts";
import { isAllowedOfficialDocUrl } from "../../../shared/officialDocUrl.ts";
import {
  canonicalDocUrl,
  sourceUrlsFromNotes,
} from "../../../shared/docSnapshots.ts";

export type CurrencyVerdict = {
  ok: boolean;
  /**
   * True only when the model answered ok=false. Timeouts, throttling, bad
   * JSON, and pass-without-cite are inconclusive: no stamp, no demotion.
   */
  rejected: boolean;
  sourceUrl?: string;
  reason: string;
  model: string;
};

/**
 * Demotion is opt-in (CURRENCY_DEMOTE=1). The low-cost model has rejected
 * correct keys (Dedicated Hosts for BYOL; Storage Gateway + Direct Connect),
 * so by default a rejection is logged for staff and the item stays valid.
 * When enabled, only an explicit model rejection demotes.
 */
export function shouldDemoteForCurrency(
  verdict: CurrencyVerdict,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = (env.CURRENCY_DEMOTE ?? "0").trim().toLowerCase();
  const enabled = raw === "1" || raw === "true" || raw === "yes";
  return enabled && !verdict.ok && verdict.rejected;
}

export type CurrencyChatFn = (
  system: string,
  user: string,
  timeoutMs: number,
) => Promise<string>;

const SYSTEM = `You validate AWS certification practice questions against official AWS documentation.
Return JSON only: {"ok":true|false,"sourceUrl":"https://...","reason":"short"}.
Rules:
- ok=true only when the keyed correct answer(s) still match current AWS practice.
- sourceUrl must be an https://docs.aws.amazon.com or https://aws.amazon.com URL that supports the answer. Prefer a Source URL from the prompt. Never invent a URL.
- ok=false when the key is outdated, wrong, or you cannot cite an official page.
- Do not invent AWS facts.`;

function parseJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced?.[1]?.trim() ?? trimmed;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start)
    throw new Error("Currency check returned no JSON object");
  return JSON.parse(body.slice(start, end + 1)) as Record<string, unknown>;
}

export function currencyValidateEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = (env.CURRENCY_VALIDATE ?? "0").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

/** Prefer Nova Micro for currency; fall back to chat model / Grok profile. */
export function resolveCurrencyModel(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return (
    env.CURRENCY_MODEL?.trim() ||
    env.CHAT_MODEL?.trim() ||
    FOXTROT_GROK_PROFILE_ARN
  );
}

let bedrockClient:
  import("@aws-sdk/client-bedrock-runtime").BedrockRuntimeClient | null = null;
let bedrockClientRegion = "";

export async function defaultCurrencyChat(
  system: string,
  user: string,
  timeoutMs: number,
): Promise<string> {
  const model = resolveCurrencyModel();
  const region =
    process.env.BEDROCK_REGION || process.env.AWS_REGION || "us-east-1";
  const { BedrockRuntimeClient, ConverseCommand } =
    await import("@aws-sdk/client-bedrock-runtime");
  if (!bedrockClient || bedrockClientRegion !== region) {
    bedrockClient = new BedrockRuntimeClient({ region });
    bedrockClientRegion = region;
  }
  const client = bedrockClient;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  try {
    const invoke = client.send(
      new ConverseCommand({
        modelId: model,
        system: [{ text: `${system}\n\nRespond with valid JSON only.` }],
        messages: [{ role: "user", content: [{ text: user }] }],
        inferenceConfig: { maxTokens: 512 },
      }),
      { abortSignal: controller.signal },
    );
    const result = await Promise.race([
      invoke,
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener(
          "abort",
          () => reject(new Error("bedrock currency check timed out")),
          { once: true },
        );
      }),
    ]);
    const parts = result.output?.message?.content ?? [];
    const text = parts
      .map((p) => ("text" in p && p.text ? p.text : ""))
      .join("")
      .trim();
    if (!text) throw new Error("bedrock currency check returned empty");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/** Prefer existing review notes / cites as grounding for the model. */
export function excerptsFromBankItem(
  item: StoredBankItem,
): Array<{ fact: string; sourceUrl: string }> {
  const urls = [
    ...sourceUrlsFromNotes(
      typeof item.notes === "string" && item.notes.trim() ? [item.notes] : [],
    ),
    ...(item.sourceUrl?.trim() ? [item.sourceUrl.trim()] : []),
  ];
  const seen = new Set<string>();
  const out: Array<{ fact: string; sourceUrl: string }> = [];
  for (const raw of urls) {
    if (!isAllowedOfficialDocUrl(raw)) continue;
    const sourceUrl = canonicalDocUrl(raw);
    if (seen.has(sourceUrl)) continue;
    seen.add(sourceUrl);
    const fact =
      (item.notes ?? "").trim().slice(0, 400) ||
      `Official AWS documentation: ${sourceUrl}`;
    out.push({ fact, sourceUrl });
    if (out.length >= 3) break;
  }
  return out;
}

export function buildCurrencyUserPrompt(
  item: StoredBankItem,
  excerpts: Array<{ fact: string; sourceUrl: string }>,
): string {
  const keyed = correctAnswerTexts(item);
  const catalog = excerpts
    .map((row, i) => `[ex-${i + 1}] ${row.fact}\nSource: ${row.sourceUrl}`)
    .join("\n\n");
  return [
    `Cert: ${item.cert.toUpperCase()}`,
    `Stem: ${item.stem}`,
    `Options: ${JSON.stringify(item.options)}`,
    `Keyed correct: ${JSON.stringify(keyed)}`,
    `Existing cite: ${bankItemSourceUrl(item) ?? "(none)"}`,
    "",
    "Official excerpts:",
    catalog || "(none — cite docs.aws.amazon.com or aws.amazon.com only)",
  ].join("\n");
}

export function parseCurrencyVerdict(
  text: string,
  model: string,
  allowedUrls: Set<string>,
): CurrencyVerdict {
  let parsed: Record<string, unknown>;
  try {
    parsed = parseJsonObject(text);
  } catch (err) {
    return {
      ok: false,
      rejected: false,
      reason: err instanceof Error ? err.message : "invalid JSON",
      model,
    };
  }
  const ok = parsed.ok === true;
  const reason =
    typeof parsed.reason === "string" && parsed.reason.trim()
      ? parsed.reason.trim().slice(0, 240)
      : ok
        ? "passed"
        : "rejected";
  const rawUrl =
    typeof parsed.sourceUrl === "string" ? parsed.sourceUrl.trim() : "";
  if (!ok) {
    return { ok: false, rejected: parsed.ok === false, reason, model };
  }
  if (!rawUrl || !isAllowedOfficialDocUrl(rawUrl)) {
    return {
      ok: false,
      rejected: false,
      reason: "missing or disallowed sourceUrl",
      model,
    };
  }
  const sourceUrl = canonicalDocUrl(rawUrl);
  const preferred = [...allowedUrls].some(
    (url) => canonicalDocUrl(url) === sourceUrl,
  );
  // When the item already has reviewer cites, the model may only pick one of
  // them. Items with no cite at all may take any allowlisted official URL.
  if (allowedUrls.size > 0 && !preferred) {
    return {
      ok: false,
      rejected: false,
      reason: "sourceUrl is not one of the reviewer cites",
      model,
    };
  }
  return { ok: true, rejected: false, sourceUrl, reason, model };
}

export async function checkBankItemCurrency(
  item: StoredBankItem,
  options: {
    chat?: CurrencyChatFn;
    timeoutMs?: number;
  } = {},
): Promise<CurrencyVerdict> {
  const model = resolveCurrencyModel();
  const excerpts = excerptsFromBankItem(item);
  const allowedUrls = new Set(excerpts.map((row) => row.sourceUrl));
  const existing = bankItemSourceUrl(item);
  if (existing) allowedUrls.add(existing);
  const chat = options.chat ?? defaultCurrencyChat;
  const timeoutMs = options.timeoutMs ?? 6_000;
  try {
    const text = await chat(
      SYSTEM,
      buildCurrencyUserPrompt(item, excerpts),
      timeoutMs,
    );
    return parseCurrencyVerdict(text, model, allowedUrls);
  } catch (err) {
    return {
      ok: false,
      rejected: false,
      reason: err instanceof Error ? err.message : "currency check failed",
      model,
    };
  }
}

export type CurrencyPersistPass = {
  sourceUrl: string;
  currencyValidatedAt: string;
  currencyModel: string;
  notes: string;
};

export function currencyPassFields(
  item: StoredBankItem,
  verdict: CurrencyVerdict,
  nowIso: string,
): CurrencyPersistPass | null {
  if (!verdict.ok || !verdict.sourceUrl) return null;
  return {
    sourceUrl: verdict.sourceUrl,
    currencyValidatedAt: nowIso,
    currencyModel: verdict.model,
    // Keep the reviewer's notes (and their citations) untouched; the model's
    // URL is stored in sourceUrl only.
    notes: item.notes ?? "",
  };
}

/**
 * Fill a short draw with status=valid rows not yet re-checked this cycle.
 * Rows already picked or demoted during this draw are excluded.
 */
export function uncheckedTopUp(
  valid: readonly StoredBankItem[],
  exclude: ReadonlySet<string>,
  need: number,
  random: () => number = Math.random,
): StoredBankItem[] {
  if (need <= 0) return [];
  return sampleItems(
    valid.filter((item) => item.status === "valid" && !exclude.has(item.id)),
    need,
    random,
  );
}

/** Run async work with a fixed concurrency limit. */
export async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, concurrency);
  const results: R[] = new Array(items.length);
  let next = 0;
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]!);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => run()),
  );
  return results;
}

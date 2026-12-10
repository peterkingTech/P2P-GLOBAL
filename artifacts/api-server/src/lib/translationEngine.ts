import Anthropic from "@anthropic-ai/sdk";
import { governedSystemPrompt } from "./aiGovernance";
import { azureTranslate } from "./azureTranslator";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL =
  process.env.SUPABASE_DB_URL?.startsWith("https://")
    ? process.env.SUPABASE_DB_URL
    : (process.env.SUPABASE_URL ?? "https://omkqkasniakcnmfcwrvs.supabase.co");

const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ta3FrYXNuaWFrY25tZmN3cnZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI4ODM5MzYsImV4cCI6MjA5ODQ1OTkzNn0.093jpH0sX9gAcCBirXunIL0i1qNm6jzIZm8JqwVnIxM";

// Both trusted, server-side clients: everything here runs behind the
// requireAdmin middleware already. supabaseRead used to sit on the bare
// anon key with no user session — p2p_curriculums' only SELECT policies
// require the `authenticated` role, so an anon-only client could read
// zero rows, published or draft. Every batch-translate call failed with
// "Curriculum not found" for every curriculum, not just drafts.
const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY || ANON_KEY);
const supabaseRead  = createClient(SUPABASE_URL, SERVICE_ROLE_KEY || ANON_KEY);

const TRANSLATION_MODEL = "claude-haiku-4-5-20251001";
// Which service translates (owner 2026-11-19): "azure" = Azure AI Translator free tier (no credit needed), "anthropic"
// = Claude (needs Anthropic credit). Results are published as approved (owner 2026-12-10); the Review Queue can revise them.
const translationProvider = () => ((process.env.TRANSLATION_PROVIDER ?? "anthropic").toLowerCase() === "azure" ? "azure" : "anthropic");
const providerLabel = () => (translationProvider() === "azure" ? "azure-translator-f0" : TRANSLATION_MODEL);

// COPYRIGHT (owner rule 2026-11-19: "everything we do must follow the copyright license"). A translation is a new
// version of someone's work: content P2P credits to ANOTHER author or ministry (a module's attribution_text) is not
// translated unless the owner has confirmed the right to translate it — listed by module id in
// TRANSLATION_LICENSED_MODULES (comma-separated). P2P's own content is translated as before.
export class TranslationLicenceError extends Error { readonly code = "licence_unconfirmed"; }
async function moduleIdFor(contentType: ContentType, contentId: string): Promise<string | null> {
  if (contentType === "module") return contentId;
  if (contentType === "lesson") {
    const { data } = await supabaseRead.from("p2p_lessons").select("module_id").eq("id", contentId).maybeSingle();
    return (data as { module_id: string | null } | null)?.module_id ?? null;
  }
  return null;
}
export async function assertTranslationLicensed(contentType: ContentType, contentId: string): Promise<void> {
  const moduleId = await moduleIdFor(contentType, contentId);
  if (!moduleId) return;
  const { data } = await supabaseRead.from("p2p_modules").select("attribution_text").eq("id", moduleId).maybeSingle();
  const credit = String((data as { attribution_text: string | null } | null)?.attribution_text ?? "").trim();
  if (!credit) return;
  const allowed = String(process.env.TRANSLATION_LICENSED_MODULES ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (allowed.includes(moduleId)) return;
  throw new TranslationLicenceError(`Not translated: this content is credited to another author ("${credit.split("\n")[0].slice(0, 80)}"). Confirm the right to translate it first (TRANSLATION_LICENSED_MODULES).`);
}

function getAnthropic(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY secret is not set");
  return new Anthropic({ apiKey });
}

// claude-haiku-4-5 pricing (USD per token)
const COST_PER_INPUT_TOKEN  = 1.00 / 1_000_000;
const COST_PER_OUTPUT_TOKEN = 5.00 / 1_000_000;

function calcCost(usage: { input_tokens: number; output_tokens: number }): number {
  return Math.round(
    (usage.input_tokens * COST_PER_INPUT_TOKEN +
     usage.output_tokens * COST_PER_OUTPUT_TOKEN) * 10_000
  ) / 10_000;
}

// AI translation must never make a caller wait indefinitely — on-demand
// routes (curriculum.ts's GET /lessons/:id, translations.ts's GET /plan/:id
// and /plan-module/:id) all fall back to English if this fires.
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Translation timed out")), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

// ── Language names ─────────────────────────────────────────────────────────────

const LANGUAGE_NAMES: Record<string, string> = {
  de: "German", es: "Spanish", fr: "French", pt: "Portuguese",
  zh: "Chinese (Simplified)", ar: "Arabic", he: "Hebrew", ru: "Russian",
  ja: "Japanese", ko: "Korean", hi: "Hindi", sw: "Swahili", am: "Amharic",
  yo: "Yoruba", ig: "Igbo", ha: "Hausa", zu: "Zulu", id: "Indonesian",
  ms: "Malay", tl: "Filipino", vi: "Vietnamese", th: "Thai", tr: "Turkish",
  fa: "Persian", ur: "Urdu", it: "Italian", nl: "Dutch", pl: "Polish",
  ro: "Romanian", uk: "Ukrainian", bn: "Bengali", ta: "Tamil",
};

// ── Types ──────────────────────────────────────────────────────────────────────

export type ContentType =
  | "curriculum" | "module" | "lesson"
  | "section" | "scripture" | "question"
  | "assignment" | "quiz" | "devotional" | "journal"
  | "plan" | "plan_module";

export interface SourceFields {
  title?: string | null;
  subtitle?: string | null;
  description?: string | null;
  body?: string | null;
  /** Only translatable fields go here — never scripture verse text */
  metadata?: Record<string, unknown>;
}

/** True if a source has anything actually worth sending to the AI. */
export function hasTranslatableContent(source: SourceFields | null): boolean {
  if (!source) return false;
  if (source.title?.trim() || source.subtitle?.trim() || source.description?.trim() || source.body?.trim()) return true;
  return Object.values(source.metadata ?? {}).some((v) => {
    if (typeof v === "string") return v.trim().length > 0;
    if (Array.isArray(v)) return v.length > 0;
    return false;
  });
}

// ── Source content fetchers ────────────────────────────────────────────────────
// ⚠️  Scripture rule: verse_text is NEVER sent to AI.
//     Only verse_ref (book/chapter/verse citation) is included as metadata.
//     Translated verse text is sourced from p2p_bible_verses_cache (Phase 5).

interface LessonBlockRow {
  id: string;
  block_type: string;
  content: Record<string, any>;
  order_index: number;
}

// Maps the block-editor content model (p2p_lesson_blocks) onto the same flat
// translatable field names the old flat-content model used, so downstream
// storage/consumption doesn't need to know which model produced them.
//
// memory_verse is deliberately treated like scripture (skipped) rather than
// translated: it holds the same licensed Bible verse text as a scripture
// block, just under a different block_type — the same rule that already
// applies to p2p_scriptures.verse_text below applies here.
function buildTranslatableFromBlocks(blocks: LessonBlockRow[]): Record<string, unknown> {
  const textParts: string[] = [];
  const discussionQuestions: string[] = [];
  const lifeAssignmentParts: string[] = [];
  let checkpoint = "";

  for (const b of blocks) {
    const c = b.content ?? {};
    switch (b.block_type) {
      case "heading":
      case "paragraph":
      case "key_point":
      case "callout":
      case "quote":
        if (c.text) textParts.push(String(c.text));
        break;
      case "reflection_question":
        if (c.question) discussionQuestions.push(String(c.question));
        break;
      case "assignment":
        if (c.title) lifeAssignmentParts.push(String(c.title));
        if (c.instructions) lifeAssignmentParts.push(String(c.instructions));
        break;
      case "checkpoint":
        if (c.text) checkpoint = String(c.text);
        break;
      // scripture, memory_verse: skipped — licensed verse text is never sent to the AI.
      // image, video_link, audio_link, divider: skipped — nothing translatable.
      default:
        break;
    }
  }

  return {
    content: textParts.join("\n\n"),
    discussion_questions: discussionQuestions.join("\n"),
    life_assignment: lifeAssignmentParts.join("\n\n"),
    checkpoint,
  };
}

// p2p_plans: title/tagline/overview — same field-name mapping already used
// by the mobile app's existing (pre-this-feature) cache overlay in
// plan/[id].tsx: tagline->subtitle, overview->description.
export async function fetchPlanEnglishSource(planId: string): Promise<SourceFields | null> {
  const { data } = await supabaseRead
    .from("p2p_plans")
    .select("title,tagline,overview")
    .eq("id", planId)
    .maybeSingle();
  if (!data) return null;
  return { title: data.title, subtitle: data.tagline, description: data.overview };
}

// p2p_plan_modules only has a module_title column (see migration
// 018_plans_schema.sql) — no description field exists on this table, so
// there is nothing to translate for that part of the shape.
export async function fetchPlanModuleEnglishSource(moduleId: string): Promise<SourceFields | null> {
  const { data } = await supabaseRead
    .from("p2p_plan_modules")
    .select("module_title")
    .eq("id", moduleId)
    .maybeSingle();
  if (!data) return null;
  return { title: data.module_title, description: null };
}

export async function fetchEnglishSource(
  contentType: ContentType,
  contentId: string
): Promise<SourceFields | null> {
  switch (contentType) {
    case "plan":
      return fetchPlanEnglishSource(contentId);

    case "plan_module":
      return fetchPlanModuleEnglishSource(contentId);

    case "curriculum": {
      const { data } = await supabaseRead
        .from("p2p_curriculums")
        .select("title,description,subtitle")
        .eq("id", contentId)
        .maybeSingle();
      if (!data) return null;
      return { title: data.title, description: data.description, subtitle: data.subtitle };
    }

    case "module": {
      const { data } = await supabaseRead
        .from("p2p_modules")
        .select("title,description")
        .eq("id", contentId)
        .maybeSingle();
      if (!data) return null;
      return { title: data.title, description: data.description };
    }

    case "lesson": {
      const { data: lesson } = await supabaseRead
        .from("p2p_lessons")
        .select("title,subtitle")
        .eq("id", contentId)
        .maybeSingle();
      if (!lesson) return null;

      const { data: blocks } = await supabaseRead
        .from("p2p_lesson_blocks")
        .select("id,block_type,content,order_index")
        .eq("lesson_id", contentId)
        .order("order_index");

      if (blocks && blocks.length > 0) {
        return { title: lesson.title, subtitle: lesson.subtitle, metadata: buildTranslatableFromBlocks(blocks) };
      }

      // Fallback for lessons with no blocks yet (pre-block-editor content).
      const [{ data: sections }, { data: scriptures }, { data: questions }] =
        await Promise.all([
          supabaseRead
            .from("p2p_lesson_sections")
            .select("id,title,content")
            .eq("lesson_id", contentId)
            .order("sort_order"),
          supabaseRead
            // Only fetch verse_ref — verse_text is excluded from AI payload
            .from("p2p_scriptures")
            .select("id,verse_ref")
            .eq("lesson_id", contentId)
            .order("sort_order"),
          supabaseRead
            .from("p2p_reflection_questions")
            .select("id,question")
            .eq("lesson_id", contentId)
            .order("sort_order"),
        ]);

      return {
        title: lesson.title,
        subtitle: lesson.subtitle,
        metadata: {
          sections: sections ?? [],
          // scriptureRefs stores citation-only metadata — language-agnostic,
          // not translated. Verse text comes from p2p_bible_verses_cache.
          scriptureRefs: scriptures ?? [],
          questions: questions ?? [],
        },
      };
    }

    default:
      return null;
  }
}

// ── AI translation ─────────────────────────────────────────────────────────────

interface TranslationResult extends SourceFields {
  metadata?: Record<string, unknown>;
}

// Fixed schema for curriculum/module translations and for lessons that went
// through buildTranslatableFromBlocks() above (flat string fields only).
// Constraining the response to this schema makes the API guarantee
// syntactically valid JSON (grammar-constrained decoding) — Claude Haiku 4.5
// supports structured outputs. The legacy fallback lesson shape (arrays of
// raw p2p_lesson_sections/p2p_scriptures/p2p_reflection_questions rows, keyed
// by DB id) is too heterogeneous for a fixed schema, so it returns null here
// and falls back to sanitizeJsonText() below instead.
function buildOutputSchema(contentType: ContentType, source: SourceFields): Record<string, unknown> | null {
  if (contentType === "curriculum") {
    return {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
        subtitle: { type: "string" },
      },
      additionalProperties: false,
    };
  }

  if (contentType === "module") {
    return {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
      },
      additionalProperties: false,
    };
  }

  if (contentType === "plan") {
    return {
      type: "object",
      properties: {
        title: { type: "string" },
        subtitle: { type: "string" },
        description: { type: "string" },
      },
      additionalProperties: false,
    };
  }

  if (contentType === "plan_module") {
    return {
      type: "object",
      properties: {
        title: { type: "string" },
      },
      additionalProperties: false,
    };
  }

  if (contentType === "lesson") {
    const metaKeys = Object.keys(source.metadata ?? {});
    const isBlockShape = ["content", "discussion_questions", "life_assignment", "checkpoint"]
      .some((k) => metaKeys.includes(k));
    if (isBlockShape) {
      return {
        type: "object",
        properties: {
          title: { type: "string" },
          subtitle: { type: "string" },
          metadata: {
            type: "object",
            properties: {
              content: { type: "string" },
              discussion_questions: { type: "string" },
              life_assignment: { type: "string" },
              checkpoint: { type: "string" },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      };
    }
  }

  return null;
}

// Repairs the most common ways Claude's JSON output breaks strict JSON.parse:
// a literal (unescaped) newline/tab inside a string value, or a backslash
// followed by a character that isn't a valid JSON escape (seen with
// non-Latin scripts, e.g. a bare "\র" or "\누"). Only used as a fallback when
// output_config.format isn't available (see buildOutputSchema) or when
// JSON.parse on the raw text already failed.
function sanitizeJsonText(raw: string): string {
  const validEscapes = new Set(['"', "\\", "/", "b", "f", "n", "r", "t", "u"]);
  let out = "";
  let inString = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (ch === "\\") {
        const next = raw[i + 1];
        if (next !== undefined && validEscapes.has(next)) {
          out += ch + next;
          i++;
        } else {
          out += "\\\\"; // stray backslash — escape it so it's treated literally
        }
        continue;
      }
      if (ch === '"') { inString = false; out += ch; continue; }
      if (ch === "\n") { out += "\\n"; continue; }
      if (ch === "\r") { out += "\\r"; continue; }
      if (ch === "\t") { out += "\\t"; continue; }
      out += ch;
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

async function callAI(
  contentType: ContentType,
  source: SourceFields,
  targetLang: string
): Promise<{ result: TranslationResult; cost_usd: number }> {
  // Free provider: Azure AI Translator (machine translation of the same fields; references protected).
  if (translationProvider() === "azure") {
    const { result } = await azureTranslate(source as Record<string, unknown>, targetLang);
    return { result: result as TranslationResult, cost_usd: 0 };
  }
  const langName = LANGUAGE_NAMES[targetLang] ?? targetLang;
  const anthropic = getAnthropic();

  // P2P AI governance (lib/aiGovernance): the shared framework comes first, then this task's own rules.
  const systemPrompt = governedSystemPrompt("content_translation", `You are translating content for a peer-to-peer Bible discipleship platform. All theological terms must be translated accurately and with cultural sensitivity. Preserve the meaning, tone, and spiritual weight of the original text. Do not paraphrase — translate faithfully.

Translate the following Christian discipleship content from English to ${langName}.

Rules:
- Preserve scripture references (e.g. "John 3:16") exactly as-is — they are language-agnostic identifiers
- Do NOT translate or include verse text — scripture passages are handled by a separate Bible translation system
- Translate study questions, section headings, and descriptive content faithfully
- Keep the same tone: warm, encouraging, and biblically grounded
- Return ONLY a valid JSON object with the same keys as the input — no markdown, no explanation, no code fences
- Every string value must itself be valid JSON: escape newlines as \\n and backslashes as \\\\`);

  const userPrompt = `Translate this ${contentType} content to ${langName}:\n\n${JSON.stringify(source, null, 2)}`;

  const schema = buildOutputSchema(contentType, source);

  const response = await anthropic.messages.create({
    model: TRANSLATION_MODEL,
    max_tokens: 4096,
    system: systemPrompt,
    messages: [{ role: "user", content: userPrompt }],
    ...(schema ? { output_config: { format: { type: "json_schema" as const, schema } } } : {}),
  });

  const textBlock = response.content.find((b): b is Anthropic.TextBlock => b.type === "text");
  const raw = (textBlock?.text ?? "{}").trim().replace(/^```(?:json)?\n?|\n?```$/g, "");
  const cost_usd = response.usage ? calcCost(response.usage) : 0;

  let result: TranslationResult;
  try {
    result = JSON.parse(raw) as TranslationResult;
  } catch {
    result = JSON.parse(sanitizeJsonText(raw)) as TranslationResult;
  }

  return { result, cost_usd };
}

// ── Job tracking ───────────────────────────────────────────────────────────────

async function createJob(
  contentType: ContentType,
  contentId: string,
  languageCode: string,
  triggeredBy: string
): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from("p2p_translation_jobs")
    .insert({
      content_type: contentType,
      content_id: contentId,
      language: languageCode,
      status: "processing",
      attempts: 1,
      triggered_by: triggeredBy,
      ai_provider: providerLabel(),
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) {
    console.warn("Failed to create translation job:", error.message);
    return null;
  }
  return data.id as string;
}

async function completeJob(
  jobId: string | null,
  costUsd: number
): Promise<void> {
  if (!jobId) return;
  await supabaseAdmin
    .from("p2p_translation_jobs")
    .update({ status: "completed", ai_cost_usd: costUsd, completed_at: new Date().toISOString() })
    .eq("id", jobId);
}

async function failJob(jobId: string | null, error: string): Promise<void> {
  if (!jobId) return;
  await supabaseAdmin
    .from("p2p_translation_jobs")
    .update({ status: "failed", last_error: error, completed_at: new Date().toISOString() })
    .eq("id", jobId);
}

// ── Public types ───────────────────────────────────────────────────────────────

export interface StoredTranslation {
  id: string;
  content_type: string;
  content_id: string;
  language_code: string;
  title: string | null;
  subtitle: string | null;
  description: string | null;
  body: string | null;
  metadata: Record<string, unknown>;
  version: number;
  status: string;
  translated_at: string;
}

// ── Public reads (approved only for end-user paths) ───────────────────────────

/** Fetch an approved translation. Pass adminMode=true to include drafts. */
export async function getTranslation(
  contentType: ContentType,
  contentId: string,
  languageCode: string,
  adminMode = false
): Promise<StoredTranslation | null> {
  let q = supabaseRead
    .from("p2p_content_translations")
    .select("*")
    .eq("content_type", contentType)
    .eq("content_id", contentId)
    .eq("language_code", languageCode);
  if (!adminMode) q = q.eq("status", "approved");
  const { data } = await q.maybeSingle();
  return data as StoredTranslation | null;
}

/** Internal cache check — any status (used to skip re-translation) */
async function getExistingTranslation(
  contentType: ContentType,
  contentId: string,
  languageCode: string
): Promise<StoredTranslation | null> {
  const { data } = await supabaseRead
    .from("p2p_content_translations")
    .select("*")
    .eq("content_type", contentType)
    .eq("content_id", contentId)
    .eq("language_code", languageCode)
    .maybeSingle();
  return data as StoredTranslation | null;
}

/** Batch fetch approved translations for multiple IDs */
export async function getBatchTranslations(
  contentType: ContentType,
  contentIds: string[],
  languageCode: string,
  adminMode = false
): Promise<Map<string, StoredTranslation>> {
  if (!contentIds.length) return new Map();
  let q = supabaseRead
    .from("p2p_content_translations")
    .select("*")
    .eq("content_type", contentType)
    .in("content_id", contentIds)
    .eq("language_code", languageCode);
  if (!adminMode) q = q.eq("status", "approved");
  const { data } = await q;
  const map = new Map<string, StoredTranslation>();
  for (const row of (data ?? []) as StoredTranslation[]) {
    map.set(row.content_id, row);
  }
  return map;
}

/** Translate and cache a single item. Skips if already cached (any status). */
export async function translateAndStore(
  contentType: ContentType,
  contentId: string,
  languageCode: string,
  options: { triggeredBy?: string; force?: boolean; jobId?: string } = {}
): Promise<StoredTranslation> {
  const { triggeredBy = "admin", force = false } = options;

  if (!force) {
    const existing = await getExistingTranslation(contentType, contentId, languageCode);
    if (existing) return existing;
  }

  // Copyright first: content credited to another author is never translated without confirmed rights.
  await assertTranslationLicensed(contentType, contentId);

  const source = await fetchEnglishSource(contentType, contentId);
  if (!source) throw new Error(`Content not found: ${contentType}/${contentId}`);

  // A retry reuses its own job row, so a retried job always ends as completed or failed (never left "retrying").
  const jobId = options.jobId ?? await createJob(contentType, contentId, languageCode, triggeredBy);

  try {
    const { result: translated, cost_usd } = await callAI(contentType, source, languageCode);

    const row = {
      content_type: contentType,
      content_id: contentId,
      language_code: languageCode,
      title: translated.title ?? null,
      subtitle: translated.subtitle ?? null,
      description: translated.description ?? null,
      body: translated.body ?? null,
      metadata: translated.metadata ?? {},
      // Published straight away (owner 2026-12-10: "approve new translations automatically too"). approved_by stays
      // empty so automatic approvals are told apart from a reviewer's; the Review Queue can still edit or reject them.
      status: "approved",
      approved_at: new Date().toISOString(),
      approved_by: null,
      translated_at: new Date().toISOString(),
    };

    const { data, error } = await supabaseAdmin
      .from("p2p_content_translations")
      .upsert(row, { onConflict: "content_type,content_id,language_code" })
      .select()
      .single();

    if (error) throw new Error(`Failed to store translation: ${error.message}`);
    await completeJob(jobId, cost_usd);
    return data as StoredTranslation;
  } catch (err: any) {
    await failJob(jobId, err.message ?? "Unknown error");
    throw err;
  }
}

/** Translate and cache a plan's title/tagline/overview. Thin wrapper over
 * translateAndStore for API-discoverability — identical cache-check /
 * translate-if-missing / store / return behavior as the lesson path. */
export async function translatePlan(planId: string, languageCode: string): Promise<StoredTranslation> {
  return translateAndStore("plan", planId, languageCode, { triggeredBy: "on-demand" });
}

/** Translate and cache a plan module's title. */
export async function translatePlanModule(moduleId: string, languageCode: string): Promise<StoredTranslation> {
  return translateAndStore("plan_module", moduleId, languageCode, { triggeredBy: "on-demand" });
}

/** Retry a failed job by re-running translation */
export async function retryJob(jobId: string): Promise<StoredTranslation> {
  const { data: job, error } = await supabaseAdmin
    .from("p2p_translation_jobs")
    .select("*")
    .eq("id", jobId)
    .single();

  if (error || !job) throw new Error("Job not found");
  if (job.attempts >= job.max_attempts) throw new Error("Max attempts reached");

  await supabaseAdmin
    .from("p2p_translation_jobs")
    .update({ status: "retrying", attempts: job.attempts + 1, started_at: new Date().toISOString(), ai_provider: providerLabel() })
    .eq("id", jobId);

  try {
    return await translateAndStore(
      job.content_type as ContentType,
      job.content_id,
      job.language,
      { triggeredBy: job.triggered_by, force: true, jobId }
    );
  } catch (err) {
    // Busy or out of this month's free allowance: not the content's fault — don't use up an attempt.
    if (isProviderPause(err)) await supabaseAdmin.from("p2p_translation_jobs").update({ attempts: job.attempts }).eq("id", jobId);
    throw err;
  }
}

/** Errors that mean "try later" (speed limit, monthly allowance, provider not configured or key refused), not "this content fails". */
function isProviderPause(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === "rate_limited" || code === "quota" || code === "not_configured" || code === "auth";
}
const isLicenceProblem = (e: string | null) => /licen|copyright|rights/i.test(e ?? "");

/**
 * Automatic retry of failed translations (owner 2026-12-10: "use Azure" for failed translations; until now retry was
 * manual only). Each run takes a few items — the newest open failed job per item — whose wait has passed
 * (30 min, then 2 h, then 8 h), skips items already translated and licence refusals, and stops the whole run as soon
 * as the provider is busy or the monthly allowance is used up (those don't count as attempts). Results are published straight away (owner 2026-12-10).
 */
export async function retryFailedTranslations(limit = 8): Promise<{ tried: number; done: number; failed: number; paused: string | null; closed: number }> {
  const out = { tried: 0, done: 0, failed: 0, paused: null as string | null, closed: 0 };
  if (translationProvider() === "azure" && !(process.env.AZURE_TRANSLATOR_KEY || process.env.AZURE_TRANSLATION_KEY)) { out.paused = "not_configured"; return out; }
  const { data, error } = await supabaseAdmin.from("p2p_translation_jobs")
    .select("id,content_type,content_id,language,attempts,max_attempts,completed_at,last_error")
    .eq("status", "failed").order("completed_at", { ascending: false }).limit(300);
  if (error) throw error;
  const now = Date.now();
  const seen = new Set<string>();
  for (const j of (data ?? []) as { id: string; content_type: string; content_id: string; language: string; attempts: number; max_attempts: number; completed_at: string | null; last_error: string | null }[]) {
    if (out.tried >= limit) break;
    const item = `${j.content_type}|${j.content_id}|${j.language}`;
    if (seen.has(item)) continue;
    seen.add(item);
    if (j.attempts >= j.max_attempts || isLicenceProblem(j.last_error)) continue;
    const waitMs = 30 * 60_000 * Math.pow(4, Math.max(0, j.attempts - 1));
    if (j.completed_at && now - new Date(j.completed_at).getTime() < waitMs) continue;
    // Already translated meanwhile (e.g. by another job): close this one instead of translating again.
    const { data: have } = await supabaseAdmin.from("p2p_content_translations").select("id").eq("content_type", j.content_type).eq("content_id", j.content_id).eq("language_code", j.language).maybeSingle();
    if (have) { await supabaseAdmin.from("p2p_translation_jobs").update({ attempts: j.max_attempts }).eq("id", j.id); out.closed++; continue; }
    out.tried++;
    try { await retryJob(j.id); out.done++; }
    catch (err) {
      if (isProviderPause(err)) { out.paused = (err as { code?: string }).code ?? "paused"; break; }
      out.failed++;
    }
  }
  return out;
}

/** Batch translate all modules/lessons in a curriculum */
export async function batchTranslateCurriculum(
  curriculumId: string,
  languageCode: string,
  triggeredBy = "batch",
  onProgress?: (done: number, total: number) => void
): Promise<{ done: number; skipped: number; failed: number }> {
  const [{ data: modules }, { data: curriculum }] = await Promise.all([
    supabaseRead.from("p2p_modules").select("id").eq("curriculum_id", curriculumId),
    supabaseRead.from("p2p_curriculums").select("id").eq("id", curriculumId).maybeSingle(),
  ]);

  if (!curriculum) throw new Error("Curriculum not found");

  const moduleIds = (modules ?? []).map((m: any) => m.id as string);
  const { data: lessons } = moduleIds.length
    ? await supabaseRead.from("p2p_lessons").select("id").in("module_id", moduleIds)
    : { data: [] };

  const items: Array<{ type: ContentType; id: string }> = [
    { type: "curriculum", id: curriculumId },
    ...moduleIds.map((id) => ({ type: "module" as ContentType, id })),
    ...(lessons ?? []).map((l: any) => ({ type: "lesson" as ContentType, id: l.id as string })),
  ];

  let done = 0, skipped = 0, failed = 0;

  for (const item of items) {
    try {
      const existing = await getExistingTranslation(item.type, item.id, languageCode);
      if (existing) { skipped++; }
      else {
        await translateAndStore(item.type, item.id, languageCode, { triggeredBy });
        done++;
      }
    } catch {
      failed++;
    }
    onProgress?.(done + skipped + failed, items.length);
  }

  return { done, skipped, failed };
}

/** Coverage per language, broken down by content type with draft/approved counts */
export async function getCoverage(languageCode?: string): Promise<{
  languages?: Array<{
    code: string;
    name: string;
    curricula: { total: number; approved: number; draft: number };
    modules: { total: number; approved: number; draft: number };
    lessons: { total: number; approved: number; draft: number };
  }>;
  curricula?: { total: number; approved: number; draft: number };
  modules?: { total: number; approved: number; draft: number };
  lessons?: { total: number; approved: number; draft: number };
}> {
  const [
    { count: totalCurricula },
    { count: totalModules },
    { count: totalLessons },
  ] = await Promise.all([
    supabaseRead.from("p2p_curriculums").select("*", { count: "exact", head: true }).eq("status", "published"),
    supabaseRead.from("p2p_modules").select("*", { count: "exact", head: true }),
    supabaseRead.from("p2p_lessons").select("*", { count: "exact", head: true }),
  ]);

  if (languageCode) {
    // Single language breakdown
    const [
      { count: appCurricula }, { count: draftCurricula },
      { count: appModules },  { count: draftModules },
      { count: appLessons },  { count: draftLessons },
    ] = await Promise.all([
      supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "curriculum").eq("language_code", languageCode).eq("status", "approved"),
      supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "curriculum").eq("language_code", languageCode).eq("status", "draft"),
      supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "module").eq("language_code", languageCode).eq("status", "approved"),
      supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "module").eq("language_code", languageCode).eq("status", "draft"),
      supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "lesson").eq("language_code", languageCode).eq("status", "approved"),
      supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "lesson").eq("language_code", languageCode).eq("status", "draft"),
    ]);

    return {
      curricula: { total: totalCurricula ?? 0, approved: appCurricula ?? 0, draft: draftCurricula ?? 0 },
      modules:   { total: totalModules ?? 0,   approved: appModules ?? 0,   draft: draftModules ?? 0   },
      lessons:   { total: totalLessons ?? 0,   approved: appLessons ?? 0,   draft: draftLessons ?? 0   },
    };
  }

  // All languages overview
  const { data: langs } = await supabaseRead
    .from("p2p_languages")
    .select("code,name_en")
    .neq("code", "en");

  const results = await Promise.all(
    (langs ?? []).map(async (lang: any) => {
      const code = lang.code as string;
      const [
        { count: appM },  { count: draftM },
        { count: appL },  { count: draftL },
      ] = await Promise.all([
        supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "module").eq("language_code", code).eq("status", "approved"),
        supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "module").eq("language_code", code).eq("status", "draft"),
        supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "lesson").eq("language_code", code).eq("status", "approved"),
        supabaseRead.from("p2p_content_translations").select("*", { count: "exact", head: true }).eq("content_type", "lesson").eq("language_code", code).eq("status", "draft"),
      ]);
      return {
        code,
        name: lang.name_en ?? code,
        curricula: { total: totalCurricula ?? 0, approved: 0, draft: 0 },
        modules:   { total: totalModules ?? 0,   approved: appM ?? 0, draft: draftM ?? 0 },
        lessons:   { total: totalLessons ?? 0,   approved: appL ?? 0, draft: draftL ?? 0 },
      };
    })
  );

  return { languages: results };
}

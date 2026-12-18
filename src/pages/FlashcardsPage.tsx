import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { dataClient } from "@/lib/amplifyData";
import { listAttempts } from "@/lib/attempts";
import { rowsForPersonalMaterials } from "@/lib/classLibrary";
import {
  CUSTOM_TOPIC_VALUE,
  defaultDomainForTrack,
  flashcardAttemptLabel,
  flashcardMaterialLabel,
  topicHintFromDomain,
  usableMaterialsForFlashcards,
  type FlashcardMaterialOption,
} from "@/lib/flashcardGenerate";
import { listAllMaterials, listClassMaterials } from "@/lib/listAll";
import {
  draftsFromGradedBankQuestions,
  isVerifiedBankAttemptPayload,
} from "../../shared/bankFlashcards.ts";
import {
  CERT_TRACKS,
  domainsForTrack,
  findDomain,
  type CertTrackId,
} from "../../shared/domains.ts";
import { selectMaterialContext } from "@/lib/materialContext";
import { applySm2, initialSm2, type Sm2Rating } from "@/lib/sm2";
import { reportCaught } from "@/lib/errorLog";
import { track } from "@/lib/telemetry";
import type { Schema } from "../../amplify/data/resource";

type Attempt = Schema["Attempt"]["type"];
type Flashcard = Schema["Flashcard"]["type"];

type DraftCard = {
  front: string;
  back: string;
  topic: string;
  /** Bank item id when drawn from the validated corpus. */
  sourceId?: string;
};

async function listFlashcards(): Promise<Flashcard[]> {
  const rows: Flashcard[] = [];
  let nextToken: string | null | undefined;
  do {
    const result = await dataClient.models.Flashcard.list({
      limit: 100,
      nextToken: nextToken ?? undefined,
    });
    if (result.errors?.length) {
      throw new Error(result.errors.map((e) => e.message).join("; "));
    }
    rows.push(...(result.data ?? []));
    nextToken = result.nextToken;
  } while (nextToken);
  return rows;
}

function draftsForBankAttempt(
  attempt: Attempt,
  missesOnly: boolean,
): DraftCard[] {
  let raw: {
    retrieval?: unknown;
    questionSource?: unknown;
    answers?: Record<string, string>;
    questions?: unknown;
  } = {};
  try {
    raw = JSON.parse(attempt.payloadJson || "{}") as typeof raw;
  } catch {
    raw = {};
  }
  if (!isVerifiedBankAttemptPayload(raw)) {
    throw new Error(
      "Cards from an attempt use only questions drawn from the verified bank. This attempt is AI practice.",
    );
  }
  const questions = Array.isArray(raw.questions)
    ? raw.questions.flatMap((row) =>
        row && typeof row === "object" ? [row as Record<string, unknown>] : [],
      )
    : [];
  const drafts = draftsFromGradedBankQuestions(
    questions.map((question) => ({
      id: typeof question.id === "string" ? question.id : undefined,
      stem: typeof question.stem === "string" ? question.stem : undefined,
      type: typeof question.type === "string" ? question.type : undefined,
      options: Array.isArray(question.options)
        ? question.options.map((option) => String(option))
        : undefined,
      correctAnswers: Array.isArray(question.correctAnswers)
        ? question.correctAnswers.map((option) => String(option))
        : undefined,
      correctAnswer:
        typeof question.correctAnswer === "string"
          ? question.correctAnswer
          : undefined,
      correctIndex:
        typeof question.correctIndex === "number"
          ? question.correctIndex
          : undefined,
      correctIndexes: Array.isArray(question.correctIndexes)
        ? question.correctIndexes.map((index) => Number(index))
        : undefined,
      explanation:
        typeof question.explanation === "string"
          ? question.explanation
          : undefined,
      domainNumber:
        typeof question.domainNumber === "number"
          ? question.domainNumber
          : undefined,
      tags: Array.isArray(question.tags)
        ? question.tags.map((tag) => String(tag))
        : undefined,
    })),
    {
      missesOnly,
      answers: raw.answers,
      topicHint: attempt.scope,
    },
  );
  if (drafts.length === 0) {
    throw new Error(
      missesOnly
        ? "No missed verified-bank questions on that attempt."
        : "No verified-bank questions with an answer key on that attempt.",
    );
  }
  return drafts.map((card) => ({
    front: card.front,
    back: card.back,
    topic: card.topic,
    sourceId: card.sourceId,
  }));
}

/**
 * Random bank draws hand out answer keys for questions the student has not
 * been graded on, so they are off for release (decision 2026-12-17). Cards
 * from a graded attempt stay on. Set VITE_BANK_FLASHCARD_DRAW=1 and the
 * server's BANK_FLASHCARD_DRAW=1 together to re-enable.
 */
const BANK_DRAW_ENABLED = import.meta.env.VITE_BANK_FLASHCARD_DRAW === "1";

export function FlashcardsPage() {
  const [searchParams] = useSearchParams();
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [materials, setMaterials] = useState<FlashcardMaterialOption[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [mode, setMode] = useState<"list" | "review" | "drafts">("list");
  const [reviewIndex, setReviewIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sourceMaterialId, setSourceMaterialId] = useState("");
  const [sourceAttemptId, setSourceAttemptId] = useState("");
  const [certTrack, setCertTrack] = useState<CertTrackId>("clf");
  const [domainNumber, setDomainNumber] = useState(1);
  const tutorTopic = searchParams.get("topic")?.trim() || "";
  const [topicMode, setTopicMode] = useState<"domain" | "custom">(() =>
    tutorTopic ? "custom" : "domain",
  );
  const [topicHint, setTopicHint] = useState(() => {
    if (tutorTopic) return tutorTopic;
    return topicHintFromDomain(defaultDomainForTrack("clf"));
  });
  const [drafts, setDrafts] = useState<DraftCard[]>([]);
  const [pendingSource, setPendingSource] = useState<{
    sourceType: "material" | "attempt" | "bank";
    sourceId?: string;
  } | null>(null);
  const [bankCount, setBankCount] = useState(8);
  const [showAiNotes, setShowAiNotes] = useState(false);

  const dueCards = useMemo(() => {
    const now = Date.now();
    return [...cards]
      .filter((c) => new Date(c.dueAt).getTime() <= now)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  }, [cards]);

  const current = mode === "review" ? dueCards[reviewIndex] : undefined;
  const domainOptions = domainsForTrack(certTrack);

  async function reload() {
    const [c, personalRaw, shared, a] = await Promise.all([
      listFlashcards(),
      listAllMaterials(),
      listClassMaterials(),
      listAttempts(0),
    ]);
    const personal = rowsForPersonalMaterials(personalRaw);
    const usable = usableMaterialsForFlashcards(personal, shared);
    setCards(c);
    setMaterials(usable);
    setAttempts(a);
    setSourceMaterialId((prev) => {
      if (prev && usable.some((m) => m.id === prev)) return prev;
      return usable[0]?.id ?? "";
    });
    setSourceAttemptId((prev) => {
      if (prev && a.some((row) => row.id === prev)) return prev;
      return a[0]?.id ?? "";
    });
  }

  useEffect(() => {
    void (async () => {
      try {
        await reload();
      } catch (err) {
        reportCaught("flashcards.load", err);
        setError(
          err instanceof Error ? err.message : "Failed to load flashcards",
        );
      }
    })();
  }, []);

  useEffect(() => {
    const fromTutor = searchParams.get("topic")?.trim();
    if (!fromTutor) return;
    setTopicMode("custom");
    setTopicHint(fromTutor);
  }, [searchParams]);

  function applyDomainTopic(nextTrack: CertTrackId, nextNumber: number) {
    const domain =
      findDomain(nextTrack, nextNumber) ?? defaultDomainForTrack(nextTrack);
    setCertTrack(nextTrack);
    setDomainNumber(domain.number);
    setTopicMode("domain");
    setTopicHint(topicHintFromDomain(domain));
  }

  async function generateFromBank() {
    setBusy(true);
    setError(null);
    try {
      const domainArg =
        topicMode === "domain" && Number.isInteger(domainNumber)
          ? domainNumber
          : undefined;
      const { data, errors } =
        await dataClient.mutations.drawFlashcardsFromBank({
          cert: certTrack,
          count: bankCount,
          domainNumber: domainArg,
          topicHint: topicHint.trim() || undefined,
        });
      if (errors?.length)
        throw new Error(errors.map((e) => e.message).join("; "));
      type BankCardsPayload = {
        domainApplied?: boolean;
        cards?: Array<{
          front: string;
          back: string;
          topic: string;
          sourceId?: string;
        }>;
      };
      const payload =
        typeof data === "string"
          ? (JSON.parse(data) as BankCardsPayload)
          : ((data ?? {}) as BankCardsPayload);
      setNotice(
        domainArg != null && payload.domainApplied === false
          ? "The question bank is not tagged by domain yet, so these cards come from the whole validated bank for this track."
          : null,
      );
      const generated = Array.isArray(payload.cards) ? payload.cards : [];
      if (generated.length === 0) {
        throw new Error(
          "No validated bank questions returned for that selection",
        );
      }
      setDrafts(
        generated.map((c) => ({
          front: c.front,
          back: c.back,
          topic: c.topic || topicHint,
          sourceId: c.sourceId,
        })),
      );
      setPendingSource({ sourceType: "bank" });
      setMode("drafts");
    } catch (err) {
      reportCaught("flashcards.bank", err);
      setError(
        err instanceof Error ? err.message : "Bank flashcard draw failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function generateFromMaterial() {
    setBusy(true);
    setError(null);
    try {
      const material = materials.find((m) => m.id === sourceMaterialId);
      if (!material?.extractedText.trim()) {
        throw new Error("Select a material with extracted text");
      }
      // Picker already requires extractStatus=ready + text (same as Practice).
      // Shape a Material row for selectMaterialContext's type/filter.
      const asReady = {
        id: material.id,
        filename: material.filename,
        extractedText: material.extractedText,
        extractStatus: "ready" as const,
        contentType: "text/plain",
        sizeBytes: material.extractedText.length,
        s3Key: `flashcard/${material.id}`,
        uploadedAt: new Date(0).toISOString(),
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
      };
      const selected = selectMaterialContext(
        [asReady as Schema["Material"]["type"]],
        topicHint || material.filename,
        16000,
      );
      if (!selected.context.trim()) {
        throw new Error(
          "Could not build context from that file. Try another upload or a broader topic.",
        );
      }
      await draftFromContext(selected.context, "material", material.id);
    } catch (err) {
      reportCaught("flashcards.generate", err);
      setError(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setBusy(false);
    }
  }

  async function generateFromAttempt(missesOnly: boolean) {
    setBusy(true);
    setError(null);
    try {
      const attempt = attempts.find((a) => a.id === sourceAttemptId);
      if (!attempt) throw new Error("Select an attempt");
      setDrafts(draftsForBankAttempt(attempt, missesOnly));
      setPendingSource({
        sourceType: "attempt",
        sourceId: attempt.id ?? undefined,
      });
      setMode("drafts");
    } catch (err) {
      reportCaught("flashcards.attempt", err);
      setError(err instanceof Error ? err.message : "Could not build cards");
    } finally {
      setBusy(false);
    }
  }

  async function draftFromContext(
    context: string,
    sourceType: "material" | "attempt" | "bank",
    sourceId?: string,
  ) {
    const { data, errors } = await dataClient.mutations.generateFlashcards({
      context,
      count: 8,
      topicHint,
    });
    if (errors?.length)
      throw new Error(errors.map((e) => e.message).join("; "));
    const payload =
      typeof data === "string"
        ? (JSON.parse(data) as {
            cards?: Array<{ front: string; back: string; topic: string }>;
          })
        : ((data ?? {}) as {
            cards?: Array<{ front: string; back: string; topic: string }>;
          });
    const generated = Array.isArray(payload.cards) ? payload.cards : [];
    if (generated.length === 0) throw new Error("No flashcards returned");

    setDrafts(
      generated.map((c) => ({
        front: c.front,
        back: c.back,
        topic: c.topic || topicHint,
      })),
    );
    setPendingSource({ sourceType, sourceId });
    setMode("drafts");
  }

  function updateDraft(index: number, patch: Partial<DraftCard>) {
    setDrafts((prev) =>
      prev.map((d, i) => (i === index ? { ...d, ...patch } : d)),
    );
  }

  function removeDraft(index: number) {
    setDrafts((prev) => prev.filter((_, i) => i !== index));
  }

  async function saveDrafts() {
    if (!pendingSource) return;
    const usable = drafts.filter((d) => d.front.trim() && d.back.trim());
    if (usable.length === 0) {
      setError("Add at least one card with front and back text");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const sm = initialSm2();
      const createdAt = new Date().toISOString();
      for (const card of usable) {
        const { errors: createErrors } =
          await dataClient.models.Flashcard.create({
            front: card.front.trim(),
            back: card.back.trim(),
            topic: card.topic.trim() || topicHint,
            sourceType: pendingSource.sourceType,
            sourceId: card.sourceId ?? pendingSource.sourceId,
            ease: sm.ease,
            intervalDays: sm.intervalDays,
            repetitions: sm.repetitions,
            dueAt: sm.dueAt,
            createdAt,
          });
        if (createErrors?.length) {
          throw new Error(createErrors.map((e) => e.message).join("; "));
        }
      }
      setDrafts([]);
      setPendingSource(null);
      setMode("list");
      await reload();
    } catch (err) {
      reportCaught("flashcards.save", err);
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  function startReview() {
    if (dueCards.length === 0) {
      setError(
        "No cards due. Generate some or wait for the next review interval.",
      );
      return;
    }
    setError(null);
    setMode("review");
    setReviewIndex(0);
    setFlipped(false);
  }

  async function rate(rating: Sm2Rating) {
    if (!current?.id) return;
    setBusy(true);
    try {
      const next = applySm2(
        {
          ease: current.ease,
          intervalDays: current.intervalDays,
          repetitions: current.repetitions,
          dueAt: current.dueAt,
        },
        rating,
      );
      const { errors } = await dataClient.models.Flashcard.update({
        id: current.id,
        ease: next.ease,
        intervalDays: next.intervalDays,
        repetitions: next.repetitions,
        dueAt: next.dueAt,
      });
      if (errors?.length)
        throw new Error(errors.map((e) => e.message).join("; "));
      track("flashcard_reviewed", { rating, source: "flashcards" });
      await reload();
      setFlipped(false);
      setReviewIndex((i) => {
        const remaining = dueCards.length - 1;
        if (remaining <= 0) {
          setMode("list");
          return 0;
        }
        return Math.min(i, remaining - 1);
      });
    } catch (err) {
      reportCaught("flashcards.rate", err);
      setError(err instanceof Error ? err.message : "Could not update card");
    } finally {
      setBusy(false);
    }
  }

  const topicSelectValue =
    topicMode === "custom" ? CUSTOM_TOPIC_VALUE : String(domainNumber);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Flashcards</h1>
        <p className="text-muted-foreground text-sm">
          Default cards come from the verified bank, or from a bank practice
          attempt’s stems, correct answers, and explanations. AI cards from
          uploaded notes are optional and are not scored practice.
        </p>
      </div>

      {error ? (
        <Alert>
          <AlertTitle>Flashcards</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : notice ? (
        <Alert role="status">
          <AlertTitle>Flashcards</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      {mode === "drafts" ? (
        <Card>
          <CardHeader>
            <CardTitle>Review drafts</CardTitle>
            <CardDescription>
              Edit front/back, remove weak cards, then save to your deck.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {drafts.length === 0 ? (
              <p className="text-muted-foreground text-sm">No drafts left.</p>
            ) : (
              drafts.map((d, i) => (
                <div
                  key={i}
                  className="border-border space-y-2 rounded-md border p-3"
                >
                  <Label htmlFor={`front-${i}`}>Front</Label>
                  <textarea
                    id={`front-${i}`}
                    rows={2}
                    className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
                    value={d.front}
                    onChange={(e) => updateDraft(i, { front: e.target.value })}
                  />
                  <Label htmlFor={`back-${i}`}>Back</Label>
                  <textarea
                    id={`back-${i}`}
                    rows={2}
                    className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
                    value={d.back}
                    onChange={(e) => updateDraft(i, { back: e.target.value })}
                  />
                  <Label htmlFor={`topic-${i}`}>Topic</Label>
                  <input
                    id={`topic-${i}`}
                    className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
                    value={d.topic}
                    onChange={(e) => updateDraft(i, { topic: e.target.value })}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => removeDraft(i)}
                  >
                    Remove
                  </Button>
                </div>
              ))
            )}
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={busy}
              onClick={() => void saveDrafts()}
            >
              {busy ? "Saving…" : "Save cards"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setDrafts([]);
                setPendingSource(null);
                setMode("list");
              }}
            >
              Discard
            </Button>
          </CardFooter>
        </Card>
      ) : null}

      {mode === "list" ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Generate</CardTitle>
              <CardDescription>
                Cards stay private to your Cognito account. Choose a source
                below, then edit drafts before they join your deck.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <Label htmlFor="track">Cert track</Label>
                <select
                  id="track"
                  className="border-input bg-background rounded-md border px-3 py-2 text-sm"
                  value={certTrack}
                  onChange={(e) => {
                    const next = e.target.value as CertTrackId;
                    const first = defaultDomainForTrack(next);
                    if (topicMode === "custom") {
                      setCertTrack(next);
                      setDomainNumber(first.number);
                      return;
                    }
                    applyDomainTopic(next, first.number);
                  }}
                >
                  {CERT_TRACKS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code} — {item.name}
                    </option>
                  ))}
                </select>
                <Label htmlFor="topic-domain">Topic focus</Label>
                <select
                  id="topic-domain"
                  className="border-input bg-background rounded-md border px-3 py-2 text-sm"
                  value={topicSelectValue}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === CUSTOM_TOPIC_VALUE) {
                      setTopicMode("custom");
                      setTopicHint("");
                      return;
                    }
                    applyDomainTopic(certTrack, Number(value));
                  }}
                >
                  {domainOptions.map((domain) => (
                    <option key={domain.number} value={domain.number}>
                      {domain.number}. {domain.title} ({domain.weight}%)
                    </option>
                  ))}
                  <option value={CUSTOM_TOPIC_VALUE}>Custom topic…</option>
                </select>
                {topicMode === "custom" ? (
                  <>
                    <Label htmlFor="topic">Custom topic hint</Label>
                    <input
                      id="topic"
                      className="border-input bg-background focus-visible:ring-ring rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-2"
                      value={topicHint}
                      onChange={(e) => setTopicHint(e.target.value)}
                      placeholder="e.g. IAM roles vs users"
                    />
                  </>
                ) : (
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    Topic:{" "}
                    <span className="text-foreground font-medium">
                      {topicHint}
                    </span>
                  </p>
                )}
              </div>

              {BANK_DRAW_ENABLED ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="bank-count">
                    From validated question bank
                  </Label>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    Pulls only <strong>status=valid</strong> items for the cert
                    track above
                    {topicMode === "domain"
                      ? ` and Domain ${domainNumber}`
                      : " (all domains when topic is custom)"}
                    . Cards use the stem and correct answer text — not
                    distractors. This is not a scored practice draw.
                  </p>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="bank-count" className="text-xs">
                        How many cards
                      </Label>
                      <select
                        id="bank-count"
                        className="border-input bg-background rounded-md border px-3 py-2 text-sm"
                        value={bankCount}
                        onChange={(e) => setBankCount(Number(e.target.value))}
                      >
                        {[3, 5, 8, 10, 12, 15].map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={() => void generateFromBank()}
                    >
                      {busy ? "Drawing…" : "Generate from bank"}
                    </Button>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-col gap-2">
                <Label htmlFor="attempt">From a verified-bank attempt</Label>
                <select
                  id="attempt"
                  className="border-input bg-background rounded-md border px-3 py-2 text-sm"
                  value={sourceAttemptId}
                  onChange={(e) => setSourceAttemptId(e.target.value)}
                  disabled={attempts.length === 0}
                >
                  {attempts.length === 0 ? (
                    <option value="">No attempts yet</option>
                  ) : (
                    attempts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {flashcardAttemptLabel(a)}
                      </option>
                    ))
                  )}
                </select>
                {attempts.length === 0 ? (
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    Complete a drill on{" "}
                    <Link
                      className="text-primary underline-offset-4 hover:underline"
                      to="/practice"
                    >
                      Practice
                    </Link>{" "}
                    first, then return here to turn misses into cards.
                  </p>
                ) : (
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    Uses the stems, correct answers, and explanations already
                    stored on that bank attempt. AI practice attempts are
                    skipped. Nothing is rewritten by the model.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || attempts.length === 0}
                    onClick={() => void generateFromAttempt(true)}
                  >
                    Cards from misses
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || attempts.length === 0}
                    onClick={() => void generateFromAttempt(false)}
                  >
                    Cards from this attempt
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                {showAiNotes ? (
                  <>
                    <Label htmlFor="material">
                      AI flashcards (not from the verified bank)
                    </Label>
                    <select
                      id="material"
                      className="border-input bg-background rounded-md border px-3 py-2 text-sm"
                      value={sourceMaterialId}
                      onChange={(e) => setSourceMaterialId(e.target.value)}
                      disabled={materials.length === 0}
                    >
                      {materials.length === 0 ? (
                        <option value="">No usable notes</option>
                      ) : (
                        materials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {flashcardMaterialLabel(m)}
                          </option>
                        ))
                      )}
                    </select>
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      The model writes cards from extracted notes. These are not
                      verified-bank items.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy || materials.length === 0}
                        onClick={() => void generateFromMaterial()}
                      >
                        {busy ? "Generating…" : "Generate from notes"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setShowAiNotes(false)}
                      >
                        Hide
                      </Button>
                    </div>
                  </>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowAiNotes(true)}
                  >
                    AI flashcards (not from the verified bank)
                  </Button>
                )}
              </div>
            </CardContent>
            <CardFooter className="flex flex-wrap gap-2">
              <Badge variant="secondary">{cards.length} cards</Badge>
              <Badge variant="outline">{dueCards.length} due</Badge>
              <Button type="button" onClick={startReview}>
                Review due cards
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Deck</CardTitle>
            </CardHeader>
            <CardContent>
              {cards.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  No flashcards yet. Generate from the verified bank or a bank
                  attempt above.
                </p>
              ) : (
                <ul className="divide-border max-h-96 divide-y overflow-auto text-sm">
                  {cards.slice(0, 40).map((c) => (
                    <li key={c.id} className="py-2">
                      <p className="font-medium">{c.front}</p>
                      <p className="text-muted-foreground text-xs">
                        {c.topic} · due {new Date(c.dueAt).toLocaleString()}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}

      {mode === "review" && current ? (
        <Card>
          <CardHeader>
            <CardDescription>
              Card {reviewIndex + 1} of {dueCards.length} · {current.topic}
            </CardDescription>
            <CardTitle className="text-lg">
              {flipped ? current.back : current.front}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="outline"
              onClick={() => setFlipped((f) => !f)}
            >
              {flipped ? "Show front" : "Show back"}
            </Button>
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="destructive"
              disabled={busy || !flipped}
              onClick={() => void rate("again")}
            >
              Again
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy || !flipped}
              onClick={() => void rate("hard")}
            >
              Hard
            </Button>
            <Button
              type="button"
              disabled={busy || !flipped}
              onClick={() => void rate("good")}
            >
              Good
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy || !flipped}
              onClick={() => void rate("easy")}
            >
              Easy
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setMode("list")}
            >
              Exit review
            </Button>
          </CardFooter>
        </Card>
      ) : null}

      {mode === "review" && !current ? (
        <Card>
          <CardHeader>
            <CardTitle>Review complete</CardTitle>
            <CardDescription>No more cards due right now.</CardDescription>
          </CardHeader>
          <CardFooter>
            <Button type="button" onClick={() => setMode("list")}>
              Back to deck
            </Button>
          </CardFooter>
        </Card>
      ) : null}
    </div>
  );
}

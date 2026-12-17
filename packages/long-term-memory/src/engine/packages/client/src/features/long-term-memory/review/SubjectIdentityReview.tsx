import { useCallback, useEffect, useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  LtmExtractionDraft,
  LtmSubjectIdentityReview,
  LtmSubjectIdentityDecision,
} from "../../../../../shared/src/features/agents/long-term-memory/schema.js";
import { errorMessage, invalidateLtmQueries, queryKeys, request } from "../api";
import { Button, inputClass, lockedActionProps } from "../shared-controls";
import { useLtmTranslation } from "../localization";
import { Select } from "../../../components/ui/Select";

type Candidate = LtmSubjectIdentityReview["candidates"][number];
type IdentityChoice = { name: string; action: "" } | LtmSubjectIdentityDecision;

type Props = {
  suggestionId: string;
  review: LtmSubjectIdentityReview[];
  onDirtyChange: (suggestionId: string, dirty: boolean) => void;
  onRegisterSave: (suggestionId: string, save: (() => Promise<boolean>) | null) => void;
  onResolved: (skipped: boolean) => void;
};

export default function SubjectIdentityReview({
  suggestionId,
  review,
  onDirtyChange,
  onRegisterSave,
  onResolved,
}: Props) {
  const { t: localizeUi } = useLtmTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const initialChoices = (): IdentityChoice[] =>
    review.map((participant) => {
      const matched = participant.candidates.find(
        (candidate) => candidate.subject.key === participant.matchedSubjectKey,
      );
      return matched
        ? { name: participant.name, action: "bind", subjectKey: matched.subject.key }
        : { name: participant.name, action: "" };
    });
  const [choices, setChoices] = useState<IdentityChoice[]>(initialChoices);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  const save = useCallback(async () => {
    const decisions = choices.flatMap((choice): LtmSubjectIdentityDecision[] => {
      if (choice.action === "bind" && choice.subjectKey)
        return [{ name: choice.name, action: "bind", subjectKey: choice.subjectKey }];
      if (choice.action === "different" || choice.action === "skip")
        return [{ name: choice.name, action: choice.action }];
      return [];
    });
    if (busy || decisions.length !== choices.length) return false;
    setBusy(true);
    try {
      await request<{ resolved: true; suggestionId: string; draft: LtmExtractionDraft | null }>(
        `/rejected-suggestions/${encodeURIComponent(suggestionId)}/resolve-identity`,
        "POST",
        { choices: decisions },
      );
      await invalidateLtmQueries(queryClient, [
        queryKeys.rejectedSuggestions,
        queryKeys.savedIdentityChoices,
        queryKeys.review,
        queryKeys.pendingDrafts,
        queryKeys.status,
        queryKeys.localCharactersRoot,
      ]);
      onDirtyChange(suggestionId, false);
      onRegisterSave(suggestionId, null);
      setDirty(false);
      // The Review queue shows the saved-choices toast (it outlives this section, which the save removes).
      onResolved(decisions.some((choice) => choice.action === "skip"));
      return true;
    } catch (cause) {
      toast.error(errorMessage(cause, localizeUi("ui.longTermMemory.reviewqueue.requestFailed")));
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, choices, localizeUi, onDirtyChange, onRegisterSave, onResolved, queryClient, suggestionId]);

  useEffect(() => {
    onRegisterSave(suggestionId, dirty ? save : null);
    return () => onRegisterSave(suggestionId, null);
  }, [dirty, onRegisterSave, save, suggestionId]);

  useEffect(() => () => onDirtyChange(suggestionId, false), [onDirtyChange, suggestionId]);

  const candidateKind = (candidate: Candidate) => {
    const kind = candidate.subject.ref?.kind;
    return kind === "character"
      ? {
          label: "ui.longTermMemory.reviewqueue.identityKindCharacter",
          detail: "ui.longTermMemory.reviewqueue.identityCandidateCharacter",
        }
      : kind === "persona"
        ? {
            label: "ui.longTermMemory.reviewqueue.identityKindPersona",
            detail: "ui.longTermMemory.reviewqueue.identityCandidatePersona",
          }
        : kind === "local_character"
          ? {
              label: "ui.longTermMemory.reviewqueue.identityKindLocalCharacter",
              detail: "ui.longTermMemory.reviewqueue.identityCandidateLocalCharacter",
            }
          : {
              label: "ui.longTermMemory.reviewqueue.identityKindOther",
              detail: "ui.longTermMemory.reviewqueue.identityCandidateOther",
            };
  };
  const sameLook = (candidate: Candidate, siblings: Candidate[]) =>
    siblings.filter(
      (other) =>
        other.name === candidate.name && (other.subject.ref?.kind ?? "") === (candidate.subject.ref?.kind ?? ""),
    ).length > 1;
  const candidateId = (candidate: Candidate) => candidate.subject.ref?.id ?? candidate.subject.key;

  // A candidate reads as its name plus its kind. Two candidates with the same name and kind also show their id.
  const candidateLabel = (candidate: Candidate, siblings: Candidate[]) => {
    const kind = localizeUi(candidateKind(candidate).label);
    return sameLook(candidate, siblings)
      ? localizeUi("ui.longTermMemory.reviewqueue.identityOptionWithId", {
          name: candidate.name,
          kind,
          id: candidateId(candidate),
        })
      : localizeUi("ui.longTermMemory.reviewqueue.identityOption", { name: candidate.name, kind });
  };

  // The choice carries no memory text, only the name, the kind and the saved id, so the line under each candidate
  // says what kind of identity it is; the id is added only when two candidates would otherwise read the same.
  const candidateDetail = (candidate: Candidate, siblings: Candidate[]) => {
    const detail = localizeUi(candidateKind(candidate).detail);
    return sameLook(candidate, siblings)
      ? localizeUi("ui.longTermMemory.reviewqueue.identityCandidateWithId", { detail, id: candidateId(candidate) })
      : detail;
  };

  const setChoice = (index: number, value: string) => {
    if (busy) return;
    const participant = review[index]!;
    const nextChoice: IdentityChoice = !value
      ? { name: participant.name, action: "" }
      : value === "different" || value === "skip"
        ? { name: participant.name, action: value }
        : { name: participant.name, action: "bind", subjectKey: value };
    setChoices((current) => current.map((choice, choiceIndex) => (choiceIndex === index ? nextChoice : choice)));
    if (!dirty) {
      setDirty(true);
      onDirtyChange(suggestionId, true);
    }
  };

  return (
    <section className="space-y-3 border-t border-[var(--border)] pt-3" data-ltm-identity-review={suggestionId}>
      <p className="text-xs text-[var(--muted-foreground)]">
        {localizeUi("ui.longTermMemory.reviewqueue.identityReviewHelp")}
      </p>
      {review.map((participant, index) => {
        const fieldId = `${id}-${index}`;
        const choice = choices[index]!;
        // A candidate another participant already took, with that participant's name.
        const takenBy = new Map(
          choices.flatMap((other, otherIndex) =>
            otherIndex !== index && other.action === "bind" && other.subjectKey
              ? [[other.subjectKey, review[otherIndex]!.name] as const]
              : [],
          ),
        );
        return (
          <div key={`${participant.name}-${index}`} className="space-y-1">
            <label htmlFor={fieldId} className="text-sm font-medium">
              {participant.name}
            </label>
            {participant.candidates.length ? (
              <ul id={`${fieldId}-candidates`} className="space-y-0.5 text-xs text-[var(--muted-foreground)]">
                {participant.candidates.map((candidate) => (
                  <li key={candidate.subject.key} data-ltm-identity-candidate={candidate.subject.key}>
                    <span className="font-medium text-[var(--foreground)]">{candidate.name}</span>
                    {" · "}
                    {candidateDetail(candidate, participant.candidates)}
                  </li>
                ))}
              </ul>
            ) : null}
            {/* setChoice ignores a pick while a save runs, so the dropdown keeps focus instead of turning off. */}
            <Select
              id={fieldId}
              label={participant.name}
              className={`${inputClass}${busy ? " opacity-50" : ""}`}
              value={choice.action === "bind" ? (choice.subjectKey ?? "") : choice.action}
              aria-describedby={
                [
                  participant.candidates.length ? `${fieldId}-candidates` : null,
                  choice.action === "different" ? `${fieldId}-hint` : null,
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              onChange={(value) => setChoice(index, value)}
              options={[
                { value: "", label: localizeUi("ui.longTermMemory.reviewqueue.chooseIdentity") },
                ...participant.candidates.map((candidate) => {
                  const taker = takenBy.get(candidate.subject.key);
                  return {
                    value: candidate.subject.key,
                    label: candidateLabel(candidate, participant.candidates),
                    ...(taker === undefined
                      ? {}
                      : {
                          disabledReason: localizeUi("ui.longTermMemory.reviewqueue.identityTakenBy", { name: taker }),
                        }),
                  };
                }),
                ...(participant.allowDifferent
                  ? [{ value: "different", label: localizeUi("ui.longTermMemory.reviewqueue.differentIdentity") }]
                  : []),
                { value: "skip", label: localizeUi("ui.longTermMemory.reviewqueue.skipIdentityParticipant") },
              ]}
            />
            {choice.action === "different" ? (
              <p
                id={`${fieldId}-hint`}
                data-ltm-identity-different-hint
                className="text-xs text-[var(--muted-foreground)]"
              >
                {localizeUi("ui.longTermMemory.reviewqueue.differentIdentityHint", { name: participant.name })}
              </p>
            ) : null}
          </div>
        );
      })}
      <Button
        primary={!choices.some((choice) => choice.action === "skip")}
        disabled={choices.some((choice) => !choice.action || (choice.action === "bind" && !choice.subjectKey))}
        {...lockedActionProps(busy)}
        onClick={() => void save()}
      >
        {busy
          ? localizeUi("ui.longTermMemory.reviewqueue.savingIdentityChoices")
          : localizeUi(
              choices.some((choice) => choice.action === "skip")
                ? "ui.longTermMemory.reviewqueue.saveSkipChoice"
                : "ui.longTermMemory.reviewqueue.saveChoicesAndReviewMemory",
            )}
      </Button>
      {dirty ? (
        <Button
          {...lockedActionProps(busy)}
          onClick={() => {
            if (busy) return;
            setChoices(initialChoices());
            setDirty(false);
            onDirtyChange(suggestionId, false);
            onRegisterSave(suggestionId, null);
          }}
        >
          {localizeUi("ui.longTermMemory.reviewqueue.discardIdentityChoices")}
        </Button>
      ) : null}
    </section>
  );
}

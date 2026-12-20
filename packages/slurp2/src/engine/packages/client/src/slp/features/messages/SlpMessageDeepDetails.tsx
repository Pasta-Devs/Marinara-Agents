import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../../../lib/api-client";
import type { SlpMessageDeepDetailsResponse } from "../../../../../shared/src/slp/slp-deep-details.js";
import { SLP_TYPE } from "../../base/chrome/SlpChrome";
import { SlpTimestamp } from "../../base/ui/SlpTimestamp";
import { SlpErrorState, SlpSkeleton } from "../../modules/chrome/SlpStateKit";
import { PromptMessage, SlpDeepDetailsFrame } from "../../modules/post/SlpDeepDetailsModal";
import { Block, CopyButton, Rows, Section } from "../../modules/post/SlpDeepDetailsParts";
import { messageKeys } from "./slp-message-keys";

/**
 * Deep details for one Creator reply, in the window a post's Deep details use: the chat facts the
 * reply was built from, the model, the literal prompt and the raw answer. Everything shown was
 * recorded when the reply was written; nothing is filled in from today's chat.
 */
export function SlpMessageDeepDetails({
  messageId,
  personaId,
  onClose,
}: {
  messageId: string;
  personaId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const label = (key: string, defaultValue: string) => t(key, { defaultValue });
  const query = useQuery({
    queryKey: [...messageKeys.root(), "deep-details", messageId, personaId],
    queryFn: () =>
      api.get<SlpMessageDeepDetailsResponse>(
        `/slurp2/slurp/messages/${encodeURIComponent(messageId)}/deep-details?personaId=${encodeURIComponent(personaId)}`,
      ),
  });
  const data = query.data;
  const details = data?.details ?? null;
  const chat = details?.chat;
  return (
    <SlpDeepDetailsFrame open onClose={onClose}>
      {query.isPending ? (
        <SlpSkeleton
          shape="rows"
          count={5}
          waitText={
            query.failureCount > 0 ? t("ui.slurp.deepDetails.retrying", { defaultValue: "Retrying…" }) : undefined
          }
        />
      ) : query.isError || !data ? (
        <SlpErrorState
          title={t("ui.slurp.deepDetails.messageLoadError", {
            defaultValue: "Could not load this message's details.",
          })}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div className="space-y-4 text-sm">
          <header className="space-y-1">
            <p className={`${SLP_TYPE.meta} text-[var(--slurp-muted)]`}>
              {data.creator.displayName} · @{data.creator.handle} ·{" "}
              <SlpTimestamp value={data.message.createdAt} tappable />
            </p>
            <h3 className={`${SLP_TYPE.title} line-clamp-3 text-balance`}>{data.message.content}</h3>
            {details && <p className={`${SLP_TYPE.meta} text-[var(--slurp-muted)]`}>{details.model.model}</p>}
          </header>

          {!details || !chat ? (
            <p className={`${SLP_TYPE.meta} text-[var(--slurp-muted)]`}>
              {t("ui.slurp.deepDetails.messageNotRecorded", {
                defaultValue:
                  "Slurp no longer keeps the details of this message. It keeps them for the newest replies.",
              })}
            </p>
          ) : (
            <>
              <div className="flex justify-end">
                <CopyButton
                  value={JSON.stringify(data, null, 2)}
                  label={t("ui.slurp.deepDetails.copyAll", { defaultValue: "Copy all as JSON" })}
                />
              </div>

              <Section title={label("ui.slurp.deepDetails.section.whyThisReply", "Why this reply")} step={1}>
                <Rows
                  rows={[
                    [
                      label("ui.slurp.deepDetails.row.relationship", "Relationship"),
                      `${chat.rapport.tier} (${chat.rapport.score})`,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.subscribed", "Subscribed"),
                      chat.subscribed
                        ? label("ui.slurp.deepDetails.value.yes", "yes")
                        : label("ui.slurp.deepDetails.value.no", "no"),
                    ],
                    [
                      label("ui.slurp.deepDetails.row.messageRequest", "Message request"),
                      chat.request ? label("ui.slurp.deepDetails.value.yes", "yes") : null,
                    ],
                    [label("ui.slurp.deepDetails.row.direction", "Direction"), chat.direction],
                    [
                      label("ui.slurp.deepDetails.row.stance", "Stance"),
                      chat.stance ? `${chat.stance.warmth} · ${chat.stance.latitude}` : null,
                    ],
                    [
                      label("ui.slurp.deepDetails.row.pictures", "Pictures"),
                      chat.stance ? chat.stance.imageMode : null,
                    ],
                    [label("ui.slurp.deepDetails.row.posture", "Posture"), chat.relationship?.posture ?? null],
                    [label("ui.slurp.deepDetails.row.heat", "Heat"), chat.relationship?.adultLevel ?? null],
                    [label("ui.slurp.deepDetails.row.feeling", "Feeling"), chat.creator?.emotion ?? null],
                    [label("ui.slurp.deepDetails.row.intent", "Intent"), chat.creator?.intent ?? null],
                  ]}
                />
                {chat.stance && chat.stance.evidence.length > 0 && (
                  <div className="mt-3">
                    <Rows
                      rows={chat.stance.evidence.map((entry) => [
                        entry.layer.charAt(0).toUpperCase() + entry.layer.slice(1),
                        `${entry.value}: ${entry.effect}`,
                      ])}
                    />
                  </div>
                )}
              </Section>

              <Section title={label("ui.slurp.deepDetails.section.memories", "Memories")} step={2}>
                {chat.memories.length > 0 ? (
                  <Rows rows={chat.memories.map((memory, index) => [`${index + 1} · ${memory.tier}`, memory.text])} />
                ) : (
                  <p className="text-xs text-[var(--muted-foreground)]">
                    {label("ui.slurp.deepDetails.noMemories", "None yet when this reply was written.")}
                  </p>
                )}
              </Section>

              {chat.lore && (
                <Section title={label("ui.slurp.deepDetails.section.lore", "Lore")} step={3}>
                  {!chat.lore.enabled ? (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {label(
                        "ui.slurp.deepDetails.loreOff",
                        "Lorebook context is off in Settings, so no lorebook was read.",
                      )}
                    </p>
                  ) : chat.lore.included.length + chat.lore.skipped.length === 0 ? (
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {label(
                        "ui.slurp.deepDetails.loreNoMatch",
                        "No entry matched. Entries need the Slurp generation trigger, and a book bound to this Creator's character or persona, or a global one.",
                      )}
                    </p>
                  ) : (
                    <Rows
                      rows={[
                        ...chat.lore.included.map((entry, index): [string, string] => [
                          t("ui.slurp.deepDetails.loreUsed", { defaultValue: "{{number}} · used", number: index + 1 }),
                          entry.book ? `${entry.name} · ${entry.book}` : entry.name,
                        ]),
                        ...chat.lore.skipped.map((entry, index): [string, string] => [
                          t("ui.slurp.deepDetails.loreNoRoom", {
                            defaultValue: "{{number}} · no room",
                            number: index + 1,
                          }),
                          entry.book ? `${entry.name} · ${entry.book}` : entry.name,
                        ]),
                      ]}
                    />
                  )}
                </Section>
              )}

              <Section
                title={label("ui.slurp.deepDetails.section.writingModel", "Writing model")}
                step={chat.lore ? 4 : 3}
              >
                <Rows
                  rows={[
                    [label("ui.slurp.deepDetails.row.provider", "Provider"), details.model.provider],
                    [label("ui.slurp.deepDetails.row.model", "Model"), details.model.model],
                    [label("ui.slurp.deepDetails.row.connection", "Connection"), details.model.connectionName ?? null],
                    [
                      label("ui.slurp.deepDetails.row.temperature", "Temperature"),
                      details.model.temperature?.toString() ?? null,
                    ],
                    [label("ui.slurp.deepDetails.row.topP", "Top P"), details.model.topP?.toString() ?? null],
                    [
                      label("ui.slurp.deepDetails.row.maxTokens", "Max tokens"),
                      details.model.maxTokens?.toString() ?? null,
                    ],
                  ]}
                />
              </Section>

              <Section
                title={label("ui.slurp.deepDetails.section.writingPrompt", "Writing prompt")}
                step={chat.lore ? 5 : 4}
                action={
                  <CopyButton
                    value={details.messages.map((m) => `# ${m.role}\n${m.content}`).join("\n\n")}
                    label={label("ui.slurp.deepDetails.copyPrompt", "Copy prompt")}
                  />
                }
              >
                <div className="space-y-3">
                  {details.messages.map((message, index) => (
                    <PromptMessage key={index} role={message.role} content={message.content} />
                  ))}
                </div>
              </Section>

              <Section title={label("ui.slurp.deepDetails.section.theAnswer", "The answer")} step={chat.lore ? 6 : 5}>
                <Block label={label("ui.slurp.deepDetails.rawResponse", "Raw response")} text={details.rawResponse} />
              </Section>
            </>
          )}
        </div>
      )}
    </SlpDeepDetailsFrame>
  );
}

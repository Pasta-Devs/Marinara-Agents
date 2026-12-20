import type { SlpAccount } from "../../../../../shared/src/slp/slp-social.types.js";
import type { SlpPostCardModel } from "./SlpPostTypes";
import { cn } from "../../../lib/utils";
import { useTranslation as useUiTranslation } from "react-i18next";
import {
  textareaClass,
  fieldClass,
  SlpMentionSuggestions,
  SlpToolButton,
  SlurpToolPopover,
  createSlpLightboxImage,
} from "./SlpPostHelpers";
import { SlpAnchoredPopover } from "../../base/chrome/SlpAnchoredPopover";
import { labelClass } from "../../base/chrome/SlpChrome";
import { ConversationMediaPickerPanel } from "../../../components/chat/ConversationMediaPickerPanel";
import { ImageIcon, Smile, X } from "lucide-react";
import { Checkbox } from "../../../components/ui/Checkbox";

export interface SlpReplyComposerProps {
  /** "Ask for a reply" from the Creator; absent on the Creator's own posts. */
  askForReply?: { asked: boolean; setAsked: (asked: boolean) => void };
  nested: boolean;
  post: SlpPostCardModel;
  replyParentInteractionId: string | null;
  replyTargetActor: { handle: string } | null;
  replyText: string;
  replyHasText: boolean;
  replyComposerRef: React.RefObject<HTMLTextAreaElement | null>;
  replyValueRef: React.MutableRefObject<string>;
  handleReplyChange: React.ChangeEventHandler<HTMLTextAreaElement>;
  handleReplyKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  setReplyText: React.Dispatch<React.SetStateAction<string>>;
  activeReplyMention: string | null;
  activeReplyMentionIndex: number;
  replyMentionSuggestions: SlpAccount[];
  selectReplyMention: (account: SlpAccount) => void;
  replyImageUrl: string;
  setReplyImageUrl: React.Dispatch<React.SetStateAction<string>>;
  setImageLightbox: React.Dispatch<React.SetStateAction<unknown>>;
  disableReplyImage: boolean;
  activeReplyComposerTool: string | null;
  setActiveReplyComposerTool: React.Dispatch<React.SetStateAction<string | null>>;
  replyImageToolRef: React.RefObject<HTMLDivElement | null>;
  replyMediaToolRef: React.RefObject<HTMLDivElement | null>;
  replyImageFileRef: React.RefObject<HTMLInputElement | null>;
  replyImageUrlDraft: string;
  setReplyImageUrlDraft: React.Dispatch<React.SetStateAction<string>>;
  applyReplyImageUrl: () => void;
  uploadGlobalImages: { isPending: boolean };
  clearReplyComposer: () => void;
  postReplyPending: boolean;
  submitReply: (post: SlpPostCardModel) => void;
  appendToReply: (text: string) => void;
  mediaPickerTab: string;
  setMediaPickerTab: React.Dispatch<React.SetStateAction<string>>;
}

export function SlpReplyComposer({
  nested,
  post,
  replyParentInteractionId,
  replyTargetActor,
  replyText,
  replyHasText,
  replyComposerRef,
  replyValueRef,
  handleReplyChange,
  handleReplyKeyDown,
  setReplyText,
  activeReplyMention,
  activeReplyMentionIndex,
  replyMentionSuggestions,
  selectReplyMention,
  replyImageUrl,
  setReplyImageUrl,
  setImageLightbox,
  disableReplyImage,
  activeReplyComposerTool,
  setActiveReplyComposerTool,
  replyImageToolRef,
  replyMediaToolRef,
  replyImageFileRef,
  replyImageUrlDraft,
  setReplyImageUrlDraft,
  applyReplyImageUrl,
  uploadGlobalImages,
  clearReplyComposer,
  postReplyPending,
  submitReply,
  appendToReply,
  mediaPickerTab,
  setMediaPickerTab,
  askForReply,
}: SlpReplyComposerProps) {
  const { t: localizeUi } = useUiTranslation();

  return (
    <div
      data-component="NoodleView.ReplyComposer"
      data-noodle-reply-parent-id={replyParentInteractionId ?? ""}
      className={cn("border-[var(--noodle-divider)] py-3", nested ? "ml-10 border-b" : "mt-3 border-y")}
    >
      {replyParentInteractionId && replyTargetActor && (
        <p className="mb-2 text-xs text-[var(--muted-foreground)]">
          {localizeUi("ui.noodle.noodlepostcard.replyingTo")}{" "}
          <span className="font-semibold text-[var(--noodle-accent-foreground)]">@{replyTargetActor.handle}</span>
        </p>
      )}
      <textarea
        ref={replyComposerRef}
        defaultValue={replyText}
        onChange={handleReplyChange}
        onBlur={() => setReplyText(replyValueRef.current)}
        onKeyDown={handleReplyKeyDown}
        className={cn(textareaClass, "min-h-16 resize-none bg-transparent")}
        placeholder={localizeUi("ui.noodle.noodlepostcard.leaveAComment")}
        aria-autocomplete="list"
        aria-controls={activeReplyMention ? "noodle-reply-mention-list" : undefined}
        aria-expanded={Boolean(activeReplyMention)}
        aria-activedescendant={
          activeReplyMention && replyMentionSuggestions.length > 0
            ? `noodle-reply-mention-list-option-${Math.min(
                activeReplyMentionIndex,
                replyMentionSuggestions.length - 1,
              )}`
            : undefined
        }
      />
      <SlpMentionSuggestions
        activeMention={activeReplyMention}
        activeIndex={activeReplyMentionIndex}
        accounts={replyMentionSuggestions}
        listboxId="noodle-reply-mention-list"
        onSelect={selectReplyMention}
      />
      {replyImageUrl && (
        <div className="relative mt-2 overflow-hidden rounded-xl border border-[var(--noodle-divider)]">
          <button
            type="button"
            onClick={() => setImageLightbox(createSlpLightboxImage(`reply-draft-${post.id}`, replyImageUrl))}
            className="block w-full"
            title={localizeUi("ui.noodle.noodlepostcard.openAttachedImage")}
          >
            <img
              src={replyImageUrl}
              alt={localizeUi("ui.noodle.noodlepostcard.attachedReplyPreview")}
              className="slp-crop-top max-h-52 w-full object-cover"
            />
          </button>
          <button
            type="button"
            onClick={() => setReplyImageUrl("")}
            className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white [&_svg]:!text-white transition-colors hover:bg-black/80"
            title={localizeUi("ui.noodle.noodlehome.removeImage")}
            aria-label={localizeUi("ui.noodle.noodlepostcard.removeReplyImage")}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {!disableReplyImage && (
            <div ref={replyImageToolRef} className="relative">
              <SlpToolButton
                title={localizeUi("ui.noodle.noodlehome.attachImage")}
                active={activeReplyComposerTool === "image"}
                onClick={() => setActiveReplyComposerTool((current) => (current === "image" ? null : "image"))}
              >
                <ImageIcon size={17} />
              </SlpToolButton>
            </div>
          )}
          <div ref={replyMediaToolRef} className="relative">
            <SlpToolButton
              title={localizeUi("ui.noodle.noodlehome.emojiGifsAndStickers")}
              active={activeReplyComposerTool === "media"}
              onClick={() => setActiveReplyComposerTool((current) => (current === "media" ? null : "media"))}
            >
              <Smile size={17} />
            </SlpToolButton>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {askForReply && (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]">
              <Checkbox
                checked={askForReply.asked}
                onChange={(event) => askForReply.setAsked(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--noodle-accent)]"
              />
              {localizeUi("ui.noodle.noodlepostcard.askForReply")}
            </label>
          )}
          <button
            type="button"
            onClick={clearReplyComposer}
            className="h-8 rounded-full px-3 text-xs font-semibold text-[var(--muted-foreground)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--foreground)]"
          >
            {localizeUi("chat.delete.dialog.cancel")}
          </button>
          <button
            type="button"
            className="h-8 rounded-full bg-[var(--noodle-accent)] px-4 text-xs font-bold text-[var(--slurp-on-accent)] [&_svg]:!text-[var(--slurp-on-accent)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={(!replyHasText && !replyImageUrl.trim()) || postReplyPending}
            onClick={() => submitReply(post)}
          >
            {postReplyPending
              ? localizeUi("ui.noodle.noodlepostcard.replying")
              : localizeUi("ui.noodle.noodlepostcard.reply")}
          </button>
        </div>
      </div>
      {!disableReplyImage && activeReplyComposerTool === "image" && (
        <SlurpToolPopover
          title={localizeUi("ui.noodle.noodlehome.attachImage")}
          anchorRef={replyImageToolRef}
          onClose={() => setActiveReplyComposerTool(null)}
          wide
        >
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => replyImageFileRef.current?.click()}
              disabled={uploadGlobalImages.isPending}
              className="h-9 w-full rounded-full bg-[var(--noodle-accent)] px-4 text-xs font-bold text-[var(--slurp-on-accent)] [&_svg]:!text-[var(--slurp-on-accent)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploadGlobalImages.isPending
                ? localizeUi("ui.noodle.noodleprofilesurface.uploading")
                : localizeUi("ui.noodle.noodlehome.uploadFromDevice")}
            </button>
            <div
              data-component="NoodleView.ReplyImageDivider"
              className="flex items-center gap-2 text-xs font-semibold text-[var(--noodle-accent-foreground)]"
            >
              <span className="h-px flex-1 bg-[var(--noodle-divider)]" />
              {localizeUi("ui.noodle.noodlehome.or")}
              <span className="h-px flex-1 bg-[var(--noodle-divider)]" />
            </div>
            <label className="block space-y-1.5">
              <span className={labelClass}>{localizeUi("ui.noodle.noodlehome.imageUrl")}</span>
              <input
                value={replyImageUrlDraft}
                onChange={(event) => setReplyImageUrlDraft(event.target.value)}
                placeholder={localizeUi("ui.noodle.noodlehome.https")}
                className={fieldClass}
              />
            </label>
            <button
              type="button"
              onClick={applyReplyImageUrl}
              className="h-9 w-full rounded-full border border-[var(--noodle-divider)] px-4 text-xs font-bold text-[var(--noodle-accent-foreground)] transition-colors hover:bg-[var(--noodle-accent)]/10"
            >
              {localizeUi("ui.noodle.noodlehome.attachUrl")}
            </button>
          </div>
        </SlurpToolPopover>
      )}
      {activeReplyComposerTool === "media" && (
        <SlpAnchoredPopover anchorRef={replyMediaToolRef} wide>
          <ConversationMediaPickerPanel
            tabs={[
              { id: "emoji", label: localizeUi("ui.noodle.media.tabs.emoji", { defaultValue: "Emoji" }) },
              ...(disableReplyImage
                ? []
                : [{ id: "gifs" as const, label: localizeUi("ui.noodle.media.tabs.gifs", { defaultValue: "GIFs" }) }]),
              { id: "stickers", label: localizeUi("ui.noodle.media.tabs.stickers", { defaultValue: "Stickers" }) },
            ]}
            activeTab={mediaPickerTab}
            onActiveTabChange={setMediaPickerTab}
            onClose={() => setActiveReplyComposerTool(null)}
            onEmojiSelect={appendToReply}
            onGifSelect={(gifUrl) => {
              setReplyImageUrl(gifUrl);
              setActiveReplyComposerTool(null);
            }}
            onStickerSelect={(name) => {
              appendToReply(`sticker:${name}:`);
              setActiveReplyComposerTool(null);
            }}
            className="w-full !border-[var(--marinara-chat-chrome-panel-border)] !bg-[var(--background)] !text-[var(--foreground)] shadow-2xl shadow-black/35"
          />
        </SlpAnchoredPopover>
      )}
    </div>
  );
}

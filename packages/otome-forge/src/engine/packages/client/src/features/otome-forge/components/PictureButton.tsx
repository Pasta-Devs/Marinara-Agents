// ──────────────────────────────────────────────
// Otome Hearth: "Upload a picture" for the protagonist (#2570). A file input drawn as a button: the picture is made
// small on this device (lib/picture-upload.ts) and handed on as a data URL; one that cannot be used is said in an alert.
// While a picture is read or saved the input is aria-disabled, not disabled (a disabled input would drop the focus the
// player just gave it), and its click opens no file picker, so no picture is chosen only to be dropped.
// ──────────────────────────────────────────────
import { useState, type ChangeEvent, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { ImageUp } from "lucide-react";
import { PICTURE_TYPES, downsizePicture, type PictureProblem } from "../lib/picture-upload";

const PROBLEM_KEYS: Record<PictureProblem, string> = {
  unreadable: "ui.otomeForge.mcQuiz.avatarFailed",
  tooLarge: "ui.otomeForge.mcQuiz.avatarTooLarge",
};

interface PictureButtonProps {
  label: string;
  onPicture: (dataUrl: string) => void;
  /** A save of the last picture is still running: another is not taken meanwhile. */
  busy?: boolean;
  /** The file input, for a screen that returns focus to it. */
  inputRef?: Ref<HTMLInputElement>;
}

export function PictureButton({ label, onPicture, busy = false, inputRef }: PictureButtonProps) {
  const { t } = useTranslation();
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<PictureProblem | null>(null);
  const unavailable = reading || busy;
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    // Emptied, so the same file can be chosen again (after Remove, or after a save that failed).
    input.value = "";
    if (!file || unavailable) return;
    setReading(true);
    setProblem(null);
    const result = await downsizePicture(file);
    setReading(false);
    if ("problem" in result) setProblem(result.problem);
    else onPicture(result.dataUrl);
  };
  return (
    <>
      <label className="of-button of-button--quiet of-button--small of-glass of-file-button">
        <input
          ref={inputRef}
          className="of-visually-hidden"
          type="file"
          accept={PICTURE_TYPES.join(",")}
          aria-disabled={unavailable || undefined}
          onClick={(event) => {
            if (unavailable) event.preventDefault();
          }}
          onChange={(event) => void pick(event)}
        />
        <ImageUp size={15} strokeWidth={2} aria-hidden="true" />
        {reading ? t("ui.otomeForge.mcQuiz.avatarReading") : label}
      </label>
      <div role="alert" className="of-live">
        {problem ? <p className="of-notice of-notice--error">{t(PROBLEM_KEYS[problem])}</p> : null}
      </div>
    </>
  );
}

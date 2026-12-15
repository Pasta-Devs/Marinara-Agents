import type { NoodleSettings, NoodleSettingsUpdateInput } from "@marinara-engine/shared";

export type PackageNoodleSettings = NoodleSettings & {
  imageWidth: number;
  imageHeight: number;
  enableImageInterpretation: boolean;
  autoTranslatePosts: boolean;
  showImagesToWriter: boolean;
  useLtmMemories: boolean;
  ltmMemoriesConfirmed: boolean;
  ltmMemoryRecall: "whole" | "relevant";
  promptPresets: import("./noodle-prompt-presets").NoodlePromptPreset[];
};
export type PackageNoodleSettingsUpdateInput = NoodleSettingsUpdateInput &
  Partial<Pick<PackageNoodleSettings, "imageWidth" | "imageHeight">> &
  Partial<
    Pick<
      PackageNoodleSettings,
      | "enableImageInterpretation"
      | "autoTranslatePosts"
      | "showImagesToWriter"
      | "useLtmMemories"
      | "ltmMemoriesConfirmed"
      | "ltmMemoryRecall"
    >
  > &
  Partial<Pick<PackageNoodleSettings, "promptPresets">>;

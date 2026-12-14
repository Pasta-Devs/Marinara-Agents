// The Engine's dropdown (`__MARINARA_HOST__.components.Select`, capability API 1.831): a popover on desktop and a
// sheet on phones, with search from eight options. On an older Engine it is a native <select>, so a package can use it
// without raising its capability API.
import type { ReactNode, RefObject } from "react";
import { marinaraHost } from "../../lib/marinara-host-bridge";

export type SelectOption<T extends string = string> = {
  value: T;
  label: string;
  /** Second line under the label. */
  description?: string;
  /** Extra text the search finds the option by, not shown (a voice's accent and gender). */
  searchText?: string;
  icon?: ReactNode;
  /** Greys the option out, with this as its second line. */
  disabledReason?: string;
  /** Consecutive options with the same group sit under a header; the header is not an option. */
  group?: string;
};

export type SelectProps<T extends string> = {
  /** The picked value; null, or a value no option has, shows the placeholder. */
  value: T | null;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  /** The field's visible label: names the field and titles the window. */
  label: string;
  /** Field text when nothing is picked ("Choose what to change…"). */
  placeholder?: string;
  /** The field look of the surface it sits in. */
  className?: string;
  disabled?: boolean;
  id?: string;
  /** Hover text on the trigger. */
  title?: string;
  /** Id of the element that describes the field, set on the trigger. */
  "aria-describedby"?: string;
  /** A search box above the options. Defaults to on from eight options. */
  searchable?: boolean;
  /** Receives the trigger button, e.g. for a Modal's initialFocusRef. */
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /** The field is as wide as its longest option, as a native select is. For a field with no width of its own. */
  fitLongestOption?: boolean;
};

/**
 * The older Engine's field. An option's description and disabled reason become its hover text; `icon`, `group`,
 * `searchable` and `buttonRef` do nothing here.
 */
function NativeSelect<T extends string>({
  value,
  options,
  onChange,
  label,
  placeholder,
  className,
  disabled,
  id,
  title,
  "aria-describedby": ariaDescribedBy,
}: SelectProps<T>) {
  const picked = options.some((option) => option.value === value);
  return (
    <select
      id={id}
      aria-label={label}
      aria-describedby={ariaDescribedBy}
      title={title}
      disabled={disabled}
      className={className}
      value={picked ? (value as T) : ""}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {!picked && (
        <option value="" disabled>
          {placeholder ?? ""}
        </option>
      )}
      {options.map((option) => (
        <option
          key={option.value}
          value={option.value}
          disabled={option.disabledReason !== undefined}
          title={option.disabledReason ?? option.description}
        >
          {option.label}
        </option>
      ))}
    </select>
  );
}

export const Select =
  (marinaraHost()?.components?.Select as (<T extends string>(props: SelectProps<T>) => ReactNode) | undefined) ??
  NativeSelect;

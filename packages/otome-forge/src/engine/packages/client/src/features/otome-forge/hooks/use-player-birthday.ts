import { useEffect, useState } from "react";
import { PROFILE_STORAGE_KEY, readProfile } from "../lib/cycle-storage";
import type { HomeView, RunView } from "../shared/api-types";
import { birthdayIn } from "../shared/birthdays";

/** Match the saved day here, never in a request. Home only knows which years the player chose to celebrate. */
export function usePlayerBirthday(today: string, view: RunView, home?: HomeView) {
  const [birthday, setBirthday] = useState(() => readProfile().birthday);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === PROFILE_STORAGE_KEY) setBirthday(readProfile().birthday);
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);

  const year = Number(today.slice(0, 4));
  const isToday = !!birthday && birthdayIn(birthday, year) === today;
  const scenes = home?.playerBirthdays;
  const thisYear = scenes?.find((scene) => scene.year === year);
  // An older server has no playerBirthdays or Play route. A different lead never gives a second scene that year.
  const partner =
    isToday && !view.ended && view.forge.phase === "ready" && scenes && !thisYear
      ? view.lis.find((li) => li.id === home?.li)
      : undefined;
  const unfinished = birthday ? (scenes?.filter((scene) => !scene.completed) ?? []) : [];
  const showAtHome = isToday && (!!partner || thisYear?.completed === false);
  return { birthday, setBirthday, partner, unfinished, showAtHome };
}

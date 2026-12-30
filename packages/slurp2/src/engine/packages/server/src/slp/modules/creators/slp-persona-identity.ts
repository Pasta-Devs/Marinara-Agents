import {
  nextAvailablePublicHandle,
  normalizeBool,
  normalizeHandle,
  suffixedPublicHandle,
  type AccountRow,
  type SlurpAccount,
} from "../records/slp-storage-model.js";
import { isSlurpViewerActorAccount } from "../settings/slp-settings.js";

/**
 * A persona has a fan account (it likes, comments and votes with it) and may run a Creator page: two rows, one
 * person. Everything here goes by one rule: only a page that is open about who runs it is that persona. A concealed
 * page and its persona stay two strangers, so nothing they share can give the page away.
 */
type PersonaPage = Pick<SlurpAccount, "id" | "kind" | "entityId" | "invited" | "sourceKind"> & {
  settings: { privacy: { identityDisclosure?: string } };
};

export const slurpIsOpenPersonaPage = (account: PersonaPage): boolean =>
  account.kind === "persona" &&
  account.sourceKind === "persona" &&
  !isSlurpViewerActorAccount(account) &&
  (account.settings.privacy.identityDisclosure ?? "open") === "open";

/** Every open persona page, by the persona that runs it. */
export function slurpOpenPersonaPages<T extends PersonaPage>(accounts: readonly T[]): Map<string, T> {
  return new Map(accounts.filter(slurpIsOpenPersonaPage).map((account) => [account.entityId, account]));
}

/** Who other people see behind each persona's fan account, by its id: the open page, else the fan account itself. */
export function slurpPersonaFaces<T extends PersonaPage>(accounts: readonly T[]): Map<string, T> {
  const pages = slurpOpenPersonaPages(accounts);
  return new Map(
    accounts.filter(isSlurpViewerActorAccount).map((fan) => [fan.id, pages.get(fan.entityId) ?? fan] as const),
  );
}

/** One entry per person: a persona with an open page is that page. `keep` holds fan accounts that must stay listed. */
export function slurpOncePerPerson<T extends PersonaPage>(
  accounts: readonly T[],
  keep: (fanAccountId: string) => boolean = () => false,
): T[] {
  const faces = slurpPersonaFaces(accounts);
  return accounts.filter((account) => (faces.get(account.id) ?? account) === account || keep(account.id));
}

type HandleRow = Pick<AccountRow, "id" | "kind" | "entityId" | "handle" | "displayName" | "invited" | "createdAt">;

const isFanRow = (row: HandleRow) => row.kind === "persona" && normalizeBool(row.invited);

/**
 * Whether Slurp may have made `handle` by numbering `base`.
 * ponytail: up to _9, so "vex_77" stays the handle somebody picked; store who numbered it if more than nine share a name.
 */
const isNumberOf = (handle: string, base: string) =>
  [2, 3, 4, 5, 6, 7, 8, 9].some((number) => suffixedPublicHandle(base, number) === handle);

/**
 * The handle every account should have, for the ones that need another. Two people never share one: the older keeps it
 * and the other gets a number. A persona's fan account and its open page (`openPages`, by persona) are one person, so
 * they may share a handle, and a number an older version gave one of them goes away.
 */
export function planSlurpPublicHandles(
  rows: readonly HandleRow[],
  openPages: ReadonlyMap<string, { id: string }>,
): Map<string, string> {
  const personOf = (row: HandleRow) => (isFanRow(row) && openPages.get(row.entityId)?.id) || row.id;
  const handles = new Map(rows.map((row) => [row.id, normalizeHandle(row.handle, row.entityId)]));
  const groups = new Map<string, HandleRow[]>();
  for (const row of rows) groups.set(handles.get(row.id)!, [...(groups.get(handles.get(row.id)!) ?? []), row]);

  const reserved = new Set(groups.keys());
  for (const [base, group] of groups) {
    group.sort(
      (left, right) => String(left.createdAt).localeCompare(String(right.createdAt)) || left.id.localeCompare(right.id),
    );
    const oldest = group.find((row) => row.handle === base) ?? group[0]!;
    // A concealed page and its own fan account must not share a handle either: the page keeps it.
    const ownPage = isFanRow(oldest)
      ? group.find((row) => row.kind === "persona" && row.entityId === oldest.entityId && !isFanRow(row))
      : undefined;
    const given = new Map([[personOf(ownPage ?? oldest), base]]);
    for (const row of group) {
      const person = personOf(row);
      if (!given.has(person)) {
        const handle = nextAvailablePublicHandle(base, reserved);
        reserved.add(handle);
        given.set(person, handle);
      }
      handles.set(row.id, given.get(person)!);
    }
  }

  for (const fan of rows.filter(isFanRow)) {
    const person = personOf(fan);
    const free = (handle: string) => !rows.some((row) => handles.get(row.id) === handle && personOf(row) !== person);
    const name = normalizeHandle(fan.displayName, fan.entityId);
    if (isNumberOf(handles.get(fan.id)!, name) && free(name)) handles.set(fan.id, name);
    const page = openPages.get(fan.entityId);
    if (!page) continue;
    const pair = [handles.get(fan.id)!, handles.get(page.id)!] as const;
    const base = [...pair, name].find((handle) => pair.every((own) => own === handle || isNumberOf(own, handle)));
    if (!base) continue;
    const handle = free(base) ? base : pair[1];
    handles.set(fan.id, handle).set(page.id, handle);
  }
  return new Map(rows.flatMap((row) => (handles.get(row.id) === row.handle ? [] : [[row.id, handles.get(row.id)!]])));
}

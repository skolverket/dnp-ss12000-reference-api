import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { hasCatalogKey } from '../../testing/mountWithI18n'
import { EMAIL_TYPES, SECURITY_MARKINGS } from '@/utils/personImport'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'
import tlh from '@/i18n/locales/tlh'

// UC-INF-45 — the OPPOSITE guard to src/utils/enumLabel.ts, and the reason the two exist
// as a pair.
//
// Every `t(prefix + value)` call site in this UI falls into one of two categories, and the
// right treatment differs:
//
//   Category A — the value came off the WIRE. `src/main/resources/schema/duty.schema.json`
//     (the schema the gateway validates writes against) declares `dutyRole` as a plain
//     `"type": "string"` with NO `enum`, so the value space is UNBOUNDED and cannot be
//     enumerated. Those sites get a runtime fallback to the raw value —
//     src/utils/enumLabel.ts, whose header records which of the five labelled namespaces
//     really are enum-free and which are only defence in depth.
//
//   Category B — the value came from one of the app's OWN local const arrays
//     (`DUTY_ROLES.map(…)` and friends) to build a select's options. That value space is
//     BOUNDED and app-owned, so a missing catalog key there is OUR bug. Giving those sites
//     a runtime fallback would HIDE it: the select would quietly offer the bare contract
//     literal as its label and look almost right. THIS FILE is their guard instead — the
//     failure is loud, here, rather than quiet in the UI.
//
// So: do not "fix" a Category B failure by wiring `enumLabel` into the select options. Add
// the missing key to BOTH catalogs, or remove the value from the array. And do not add a
// Category A wire value to the catalogs — see src/utils/enumLabel.ts for why that is
// unwinnable.
//
// ⚠ TWO INSTRUMENTS, AND THEY MUST NOT BE UNIFIED (UC-INF-57). Which one applies is decided
// by whether the array can be IMPORTED, not by taste:
//
//   1. PARSED FROM SOURCE — `LOCAL_OPTION_ARRAYS`. These are consts inside `<script setup>`
//      blocks, which exports nothing, so there is no way to import them and nothing else to
//      do but read the sources from disk and parse them. Same technique (and the same
//      `node:path` + `fileURLToPath` construction, for the same jsdom `URL` trap) as
//      tests/filterRow.spec.ts. That is a real cost: the parse is coupled to how the
//      declarations are SPELLED, which is why the preconditions below are asserted as their
//      own tests — a parse that silently matches nothing is a sweep over an empty list,
//      which passes and looks like coverage.
//
//   2. IMPORTED DIRECTLY — `IMPORTED_OPTION_ARRAYS`. `SECURITY_MARKINGS` and `EMAIL_TYPES`
//      are `export const`s in a plain module (src/utils/personImport.ts), so the spec simply
//      imports them. There is no reason to regex a module you can import: the import is
//      exact where the regex is approximate, it cannot drift from how the declaration is
//      spelled, and TypeScript checks it.
//
// ⚠ DO NOT "TIDY" THE EXPORTED PAIR BACK INTO THE PARSED GROUP. Precondition 3 — "every file
// that NAMES the const also DECLARES it" — is sound for a `<script setup>` local and FALSE BY
// CONSTRUCTION for an exported one: person-import-view.ts imports both, so it names them
// without declaring them. Running the parsed group's precondition over an exported const
// reports a defect that does not exist. (Measured: that is exactly the failure a first pass
// at UC-INF-57 produced.)
//
// NB the four parsed lists are declared ONCE, file-local, in src/app/utils/enumOptions.ts; the
// views call that file's option functions and never name a list. The sweep covers every
// declaration it finds, so a second copy added later is still checked.

// The spec runs from a bundle, so `import.meta.url` is not this file: `ng test` runs with the
// workspace (ui-angular/) as the working directory.
const SRC_DIR = join(process.cwd(), 'src', 'app')

/**
 * Every `.ts`/`.html` file under src/app, recursively — a Vue SFC's script and template are
 * a component's two files here. Specs are skipped: they are co-located now, and this one
 * names every const it checks.
 */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(html|ts)$/.test(entry.name) && !entry.name.endsWith('.spec.ts') ? [path] : []
  })
}

const sources = sourceFiles(SRC_DIR).map((path) => ({
  name: path.slice(SRC_DIR.length + 1).replace(/\\/g, '/'),
  text: readFileSync(path, 'utf8'),
}))

/**
 * FILE-LOCAL option arrays: declared in utils/enumOptions.ts, exported by nothing, so every
 * file that names one must also declare it (precondition 3 below relies on that).
 */
const LOCAL_OPTION_ARRAYS = [
  { constName: 'DUTY_ROLES', namespace: 'duties.dutyRole' },
  { constName: 'ACTIVITY_TYPES', namespace: 'activities.activityType' },
  { constName: 'GROUP_TYPES', namespace: 'groups.groupType' },
  { constName: 'SCHOOL_TYPES', namespace: 'persons.schoolType' },
] as const

/**
 * IMPORTED option arrays — instrument 2. The real arrays, not a parse of their source text.
 *
 * ⚠ WHAT CLAIMING THESE TWO DOES AND DOES NOT BUY (UC-INF-57, measured — do not upgrade this
 * claim). In src/utils/personImport.ts they are the CSV import's ALLOW-LISTS
 * (`EMAIL_TYPES.includes(…)`), and the import view labels a rejected value through the same
 * catalogs. They are not what feeds the two SELECTS: `securityMarkingOptions` and
 * `emailTypeOptions` in person-create-view.ts and person-edit-view.ts build their options from
 * INLINE array literals — `(['Ingen', …] as SecurityMarking[]).map(…)` — which neither
 * instrument here can see. Those literals currently hold exactly the values these consts
 * hold, so the VALUE SET a user can be offered IS covered; the four SITES are not, and
 * nothing here would fail if a value were added to one literal alone. Closing that means
 * either pointing the four computeds at these shared consts or teaching instrument 1 about
 * inline literals — both larger than the labelling fix UC-INF-57 is, and both a change to
 * code this task has no other reason to touch.
 */
const IMPORTED_OPTION_ARRAYS = [
  {
    constName: 'SECURITY_MARKINGS',
    namespace: 'persons.securityMarking',
    values: SECURITY_MARKINGS,
  },
  { constName: 'EMAIL_TYPES', namespace: 'persons.emailType', values: EMAIL_TYPES },
] as const

/**
 * The single-quoted string literals of every `const NAME: Type[] = [ … ]` declaration in
 * `text`. `[^\]]*` is sufficient because these arrays hold flat string literals only — a
 * nested bracket would end the match early, which shows up as a short/empty value list and
 * therefore as a failure rather than as a silent pass.
 */
function declarations(text: string, constName: string): string[][] {
  const pattern = new RegExp(`const ${constName}\\s*:[^=]*=\\s*\\[([^\\]]*)\\]`, 'g')
  return [...text.matchAll(pattern)].map((match) =>
    [...match[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((literal) => literal[1]),
  )
}

interface Declaration {
  file: string
  constName: string
  namespace: string
  values: string[]
}

const declared: Declaration[] = LOCAL_OPTION_ARRAYS.flatMap(({ constName, namespace }) =>
  sources.flatMap((source) =>
    declarations(source.text, constName).map((values) => ({
      file: source.name,
      constName,
      namespace,
      values,
    })),
  ),
)

/** `file — NAME` for every file that so much as names the const. */
function mentions(constName: string): string[] {
  const pattern = new RegExp(`\\b${constName}\\b`)
  return sources.filter((source) => pattern.test(source.text)).map((source) => source.name)
}

function declaringFiles(constName: string): string[] {
  return declared.filter((entry) => entry.constName === constName).map((entry) => entry.file)
}

describe('app-owned enum option arrays have catalog keys (UC-INF-45, category B)', () => {
  // Precondition 1: the parse found something at all. Same reasoning as
  // tests/i18nKeyParity.spec.ts — a sweep over an empty list passes and looks like coverage.
  it.each(LOCAL_OPTION_ARRAYS)(
    "finds at least one '$constName' declaration to check",
    ({ constName }) => {
      expect(declaringFiles(constName).length).toBeGreaterThan(0)
    },
  )

  // Precondition 2: no declaration parsed as empty. This is what catches a spelling change
  // that makes the regex match the `const NAME: Type[] = [` opener but capture nothing.
  it('parsed a non-empty value list for every declaration it found', () => {
    expect(declared.filter((entry) => entry.values.length === 0)).toEqual([])
  })

  // Precondition 3: these consts are FILE-LOCAL — `<script setup>` cannot export, and
  // nothing imports them — so any file that names one must also declare it. If someone
  // lifts an array into a shared module (the obvious cleanup for the triplication noted at
  // the top of this file), this fails and says the sweep is now looking in the wrong place,
  // rather than quietly covering a subset.
  //
  // ⚠ LOCAL_OPTION_ARRAYS only, and see the header: this assertion is false by construction
  // for an EXPORTED const, because an importing file names it without declaring it. The
  // exported pair is imported instead and needs no placement precondition at all.
  it.each(LOCAL_OPTION_ARRAYS)(
    "sees a declaration in every file naming '$constName'",
    ({ constName }) => {
      expect([...mentions(constName)].sort()).toEqual(
        [...new Set(declaringFiles(constName))].sort(),
      )
    },
  )

  // The extractor has to be able to fail, or the sweep below proves nothing. Pins both
  // halves: the values it must find, and that a differently-spelled declaration finds none.
  it('extracts the literals it claims to extract', () => {
    const fixture = "const DUTY_ROLES: DutyRole[] = [\n  'Rektor',\n  'Annan personal',\n]"
    expect(declarations(fixture, 'DUTY_ROLES')).toEqual([['Rektor', 'Annan personal']])
    expect(declarations("const OTHER: X[] = ['a']", 'DUTY_ROLES')).toEqual([])
  })

  // The contract. One test per locale so a failure names EVERY offending value rather than
  // stopping at the first, and each failure line carries the file so it is actionable.
  it.each([
    { locale: 'sv-SE', catalog: svSE },
    { locale: 'en', catalog: en },
    { locale: 'tlh', catalog: tlh },
  ])("has a '$locale' label for every value the app offers", ({ catalog }) => {
    const missing = declared.flatMap((entry) =>
      entry.values
        .filter((value) => !hasCatalogKey(catalog, `${entry.namespace}.${value}`))
        .map((value) => `${entry.file} — ${entry.constName} — ${entry.namespace}.${value}`),
    )
    expect(missing).toEqual([])
  })

  // --- Instrument 2: the exported arrays, imported rather than parsed (UC-INF-57). ---

  // The one precondition an import still needs. Instrument 1 can match a declaration and
  // capture nothing; an import cannot — but an array that became EMPTY upstream is still a
  // sweep over nothing, which passes and looks like coverage. That is the failure mode this
  // shares with preconditions 1 and 2, and the only one.
  it.each(IMPORTED_OPTION_ARRAYS)("imported a non-empty '$constName' to check", ({ values }) => {
    expect(values.length).toBeGreaterThan(0)
  })

  // The same contract as the sweep above, over the imported arrays. Kept as its own test
  // rather than folded into that one so a failure names WHICH INSTRUMENT saw it: a miss here
  // is a plain missing catalog key, while a miss above can also mean the parse drifted.
  it.each([
    { locale: 'sv-SE', catalog: svSE },
    { locale: 'en', catalog: en },
    { locale: 'tlh', catalog: tlh },
  ])("has a '$locale' label for every value the exported arrays hold", ({ catalog }) => {
    const missing = IMPORTED_OPTION_ARRAYS.flatMap((entry) =>
      entry.values
        .filter((value) => !hasCatalogKey(catalog, `${entry.namespace}.${value}`))
        .map((value) => `${entry.constName} — ${entry.namespace}.${value}`),
    )
    expect(missing).toEqual([])
  })
})

import { describe, it, expect } from 'vitest'
import { enumLabel, type EnumLabelI18n } from '@/utils/enumLabel'
import { t, te } from '@/i18n'
import { hasCatalogKey } from '../../testing/mountWithI18n'
import svSE from '@/i18n/locales/sv-SE'
import en from '@/i18n/locales/en'

// UC-INF-45 — the runtime fallback for an enum label whose VALUE came off the wire.
//
// A duty stored with `dutyRole: "Teacher"` rendered the literal string
// `duties.dutyRole.Teacher` as the duty detail page's <h1> and in its breadcrumb.
// `src/main/resources/schema/duty.schema.json` — the schema the gateway validates writes
// against — declares `dutyRole` as a plain `"type": "string"` with no `enum`, so that
// value is legal on the wire and the value space cannot be enumerated. See
// src/utils/enumLabel.ts for the full reasoning and for why the fallback renders the RAW
// value rather than a neutral stand-in.
//
// No component is mounted here: the app's own `t`/`te` (src/app/i18n/index.ts) are plain
// functions, and the helper takes exactly the two functions it uses. That is the whole reason it is a pure
// function over an i18n surface rather than a composable.

const i18n: EnumLabelI18n = { t, te }

/** A role the catalogs DO list — the same literal the contract enum carries. */
const KNOWN_ROLE = 'Lärare'
/** The value that shipped the defect: legal on the wire, absent from both catalogs. */
const UNKNOWN_ROLE = 'Teacher'

describe('enumLabel (UC-INF-45)', () => {
  // Both assertions below are only meaningful if the catalogs are in the state the test
  // assumes. Asserting the precondition separately means a catalog edit that adds
  // `duties.dutyRole.Teacher` fails HERE, naming the reason, instead of silently turning
  // the fallback test into a tautology that passes forever.
  it('starts from the catalog state it claims: one role listed, one not', () => {
    expect(hasCatalogKey(svSE, `duties.dutyRole.${KNOWN_ROLE}`)).toBe(true)
    expect(hasCatalogKey(en, `duties.dutyRole.${KNOWN_ROLE}`)).toBe(true)
    expect(hasCatalogKey(svSE, `duties.dutyRole.${UNKNOWN_ROLE}`)).toBe(false)
    expect(hasCatalogKey(en, `duties.dutyRole.${UNKNOWN_ROLE}`)).toBe(false)
  })

  it('returns the localised label for a value the catalogs list', () => {
    expect(enumLabel(i18n, 'duties.dutyRole', KNOWN_ROLE)).toBe('Lärare')
  })

  // The defect itself, at the seam. `Teacher` is what the record holds, so `Teacher` is
  // what the screen says — not `duties.dutyRole.Teacher`, and not "Okänd roll" either
  // (precedent C7 / UC-ACT-03: report the unresolvable value honestly).
  it('returns the RAW WIRE VALUE for a value the catalogs do not list', () => {
    expect(enumLabel(i18n, 'duties.dutyRole', UNKNOWN_ROLE)).toBe(UNKNOWN_ROLE)
  })

  it('never renders the key path it was asked about', () => {
    expect(enumLabel(i18n, 'duties.dutyRole', UNKNOWN_ROLE)).not.toContain('duties.dutyRole')
  })

  // Every namespace a wire value is labelled through, so a namespace typo in any one call
  // site cannot hide behind another's coverage. The label is not pinned here (that is the
  // catalogs' business, and tests/i18nKeyParity.spec.ts guards it) — what is pinned is
  // that a listed value resolves and an unlisted one degrades to itself.
  it.each([
    ['duties.dutyRole', 'Lärare'],
    ['activities.activityType', 'Undervisning'],
    ['groups.groupType', 'Klass'],
    ['enums.resourceType', 'Duty'],
    ['enums.severityLevel', 'Error'],
  ])('resolves a listed value in %s and falls back inside the same namespace', (ns, listed) => {
    expect(hasCatalogKey(svSE, `${ns}.${listed}`)).toBe(true)
    expect(enumLabel(i18n, ns, listed)).not.toBe(`${ns}.${listed}`)
    expect(enumLabel(i18n, ns, 'NotAContractLiteral')).toBe('NotAContractLiteral')
  })

  // ⚠ THE INTERLOCK. `t()` is never reached for an unknown value, which is what lets the
  // throwing `missing` handler in tests/helpers/mountWithI18n.ts coexist with a deliberate
  // fallback: the handler fires on `t()`, so probing with `t(key) === key` (or with
  // `t(key, {}, { default })`, which does not suppress it either) would make every
  // fallback throw in tests. The stub proves the order rather than asserting it in prose.
  it('asks te() first and never calls t() for a value the catalogs do not list', () => {
    const asked: string[] = []
    const stub: EnumLabelI18n = {
      te: (key) => {
        asked.push(`te:${key}`)
        return false
      },
      t: (key) => {
        asked.push(`t:${key}`)
        throw new Error('t() must not be called for an unknown key')
      },
    }
    expect(enumLabel(stub, 'duties.dutyRole', UNKNOWN_ROLE)).toBe(UNKNOWN_ROLE)
    expect(asked).toEqual(['te:duties.dutyRole.Teacher'])
  })

  it('asks te() then t() for a value the catalogs do list', () => {
    const asked: string[] = []
    const stub: EnumLabelI18n = {
      te: (key) => {
        asked.push(`te:${key}`)
        return true
      },
      t: (key) => {
        asked.push(`t:${key}`)
        return 'LABEL'
      },
    }
    expect(enumLabel(stub, 'duties.dutyRole', KNOWN_ROLE)).toBe('LABEL')
    expect(asked).toEqual([`te:duties.dutyRole.${KNOWN_ROLE}`, `t:duties.dutyRole.${KNOWN_ROLE}`])
  })

  // The real translator, not the stub: proves the fallback survives the throwing `missing`
  // handler that src/test-setup.ts installs. If `enumLabel` ever probes with `t()`, this
  // is the test that dies.
  it('falls back through the real test composer without tripping the missing-key guard', () => {
    expect(() => enumLabel(i18n, 'duties.dutyRole', UNKNOWN_ROLE)).not.toThrow()
    expect(enumLabel(i18n, 'duties.dutyRole', UNKNOWN_ROLE)).toBe(UNKNOWN_ROLE)
  })
})

import { Component } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router, withComponentInputBinding, type Routes } from '@angular/router'
import { RouterTestingHarness } from '@angular/router/testing'
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { ApiError, persons } from '@/api'
import type { Person } from '@/api'
import { SelectField, useToast } from '@/components/kit'
import { leaveGuard } from '@/leave-guard'
import { buildTemplateCsv, IMPORT_FIELDS, UNMAPPED } from '@/utils/personImport'
import { settle } from '../../../testing/mountWithI18n'
import { testid, testids } from '../../../testing/testid'
import { PersonImportView } from './person-import-view'
import { userActions } from '../../../testing/helpers'

// The client METHOD is spied (05 §3: `vi.mock('@/api')` is ignored); ApiError stays the real
// class. Only persons.create is exercised by the import flow.
let createMock: MockInstance<typeof persons.create>

// A personnummer with a correct Luhn control digit (no soft warning); and one
// with a wrong control digit (soft warning only).
const VALID_PNR = '198112189876'
const BAD_LUHN_PNR = '198112189875'

const HEADERS =
  'givenName,middleName,familyName,civicNo,nationality,eduPersonPrincipalNames,email,emailType,securityMarking'

/** Build a CSV string (template header row + data rows of 9 columns each). */
function csv(rows: string[][]): string {
  return [HEADERS, ...rows.map((r) => r.join(','))].join('\n')
}

@Component({ template: '' })
class Stub {}

// The routed view with the REAL canDeactivate guard (Vue's onBeforeRouteLeave).
const routes: Routes = [
  { path: 'persons', component: Stub },
  { path: 'persons/import', component: PersonImportView, canDeactivate: [leaveGuard] },
]

let harness: RouterTestingHarness
let router: Router

async function mountView() {
  TestBed.configureTestingModule({
    providers: [provideRouter(routes, withComponentInputBinding())],
  })
  harness = await RouterTestingHarness.create('/persons/import')
  await settle(harness.fixture)
  router = TestBed.inject(Router)
  return { root: harness.fixture.nativeElement as HTMLElement, router }
}

const text = (el: Element | null | undefined) => (el?.textContent ?? '').trim()

const { click, navigate } = userActions(() => harness.fixture)

/**
 * Fire `change` on the file input with `file` as its selection. Vue flushed twice and hoped
 * the FileReader had answered; jsdom's read takes a variable number of macrotasks here, so
 * this waits for the reader's own `loadend` before letting Angular render.
 */
async function upload(input: Element, content: BlobPart, name: string) {
  const file = new File([content], name, { type: 'text/csv' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  const readAsArrayBuffer = FileReader.prototype.readAsArrayBuffer
  const read = new Promise<void>((resolve) => {
    const spy = vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementation(function (
      this: FileReader,
      blob: Blob,
    ) {
      this.addEventListener('loadend', () => resolve())
      spy.mockRestore()
      readAsArrayBuffer.call(this, blob)
    })
  })
  input.dispatchEvent(new Event('change'))
  await read
  await settle(harness.fixture)
  await settle(harness.fixture)
}

async function uploadCsv(root: Element, content: BlobPart, name = 'persons.csv') {
  await upload(root.querySelector('input[type="file"]')!, content, name)
}

function buttonByText(root: Element, label: string) {
  return [...root.querySelectorAll('button')].find((b) => text(b).includes(label))
}

async function clickValidate(root: Element) {
  await click(buttonByText(root, 'Kör validering')!)
}

/** The import primary button ("Importera N personer") — unique in the validated phase. */
function importButton(root: Element) {
  return [...root.querySelectorAll('button')].find((b) => text(b).includes('personer'))
}

/** The bound value of every mapping SelectField, in render order (Vue's `props('modelValue')`). */
function selectValues(): (string | undefined)[] {
  return harness.fixture.debugElement
    .queryAll(By.directive(SelectField))
    .map((select) => (select.componentInstance as SelectField).value())
}

/** All Person items across every persons.create call. */
function allCreated(): Person[] {
  return createMock.mock.calls.flatMap((call) => call[0])
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

beforeEach(() => {
  createMock = vi.spyOn(persons, 'create')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('PersonImportView (UC-PER-07) — template download', () => {
  it('generates a CSV template containing the exact template headers', () => {
    // The generated CSV starts with the exact template header row (papaparse
    // unparse emits CRLF line endings, so split on \r?\n).
    expect(buildTemplateCsv().split(/\r?\n/)[0]).toBe(HEADERS)
  })

  // The template is the copy users clone, so it must not demonstrate a shape the
  // dry-run now rejects: no ';' in any EPPN cell (ONE EPPN per person).
  it('demonstrates ONE EPPN per example row — no ";" anywhere in the EPPN column', () => {
    const lines = buildTemplateCsv().split(/\r?\n/)
    const eppnColumn = lines[0].split(',').indexOf('eduPersonPrincipalNames')
    expect(eppnColumn).toBeGreaterThanOrEqual(0)

    const eppnCells = lines.slice(1).map((line) => line.split(',')[eppnColumn])
    expect(eppnCells).toEqual(['anna@skola.se', 'bruno@skola.se'])
    for (const cell of eppnCells) expect(cell).not.toContain(';')
  })

  it('offers the CSV blob for download via URL.createObjectURL', async () => {
    const createUrl = vi.fn().mockReturnValue('blob:test')
    ;(URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = createUrl
    ;(URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const { root } = await mountView()
    await click(buttonByText(root, 'Ladda ner CSV-mall')!)

    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(createUrl.mock.calls[0][0]).toBeInstanceOf(Blob)
  })
})

describe('PersonImportView (UC-PER-07) — parse & auto-mapping', () => {
  it('auto-maps every field from a template-headered CSV', async () => {
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', '']]),
    )

    expect(selectValues()).toEqual([...IMPORT_FIELDS])
    // No missing-required message; validation is runnable.
    expect(text(root)).not.toContain('Koppla obligatoriska kolumner först')
    expect(buttonByText(root, 'Kör validering')!.getAttribute('disabled')).toBeNull()
  })

  it('leaves a renamed required header unmapped and blocks the dry-run', async () => {
    const { root } = await mountView()
    // familyName renamed to "surname" — its column is unmapped.
    const renamed = HEADERS.replace('familyName', 'surname')
    const content = [
      renamed,
      ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''].join(','),
    ].join('\n')
    await uploadCsv(root, content)

    // The familyName select (index 2 of IMPORT_FIELDS) is UNMAPPED.
    expect(selectValues()[2]).toBe(UNMAPPED)
    // Dry-run blocked with a message naming the missing required field.
    expect(text(root)).toContain('Koppla obligatoriska kolumner först')
    expect(text(root)).toContain('Efternamn')
    expect(buttonByText(root, 'Kör validering')!.getAttribute('disabled')).not.toBeNull()
  })
})

describe('PersonImportView (UC-PER-07) — dry-run validation', () => {
  const fixture = csv([
    ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''], // valid
    ['Bo', '', '', VALID_PNR, 'SE', 'bo@skola.se', '', '', ''], // missing familyName → error
    ['Cecilia', '', 'Ceder', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''], // dup EPPN → error (later row)
    ['David', '', 'Dahl', VALID_PNR, 'SE', 'david@skola.se', 'not-an-email', 'Privat', ''], // bad email → error
    ['Eva', '', 'Ek', BAD_LUHN_PNR, 'SE', 'eva@skola.se', '', '', ''], // bad Luhn → WARNING only
  ])

  it('reports per-row status, correct counts and blocks import while errors exist', async () => {
    const { root } = await mountView()
    await uploadCsv(root, fixture)
    await clickValidate(root)

    const content = text(root)
    // Counts: 1 valid, 1 warning, 3 errors.
    expect(content).toContain('Giltiga: 1')
    expect(content).toContain('Varningar: 1')
    expect(content).toContain('Fel: 3')

    // Specific row messages.
    expect(content).toContain('Efternamn krävs.')
    expect(content).toContain('EPPN används redan på en tidigare rad.')
    expect(content).toContain('Ogiltig e-postadress.')
    // The invalid personnummer is a soft warning, not an error.
    expect(content).toContain('Kontrollera personnumret')

    // Import is disabled while any row has an error; nothing was submitted.
    expect(importButton(root)!.getAttribute('disabled')).not.toBeNull()
    expect(createMock).not.toHaveBeenCalled()
  })

  it('rejects a civicNo containing a "+" as a row ERROR and imports nothing', async () => {
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([
        ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''], // valid
        ['Bruno', '', 'Bergström', '19811218+9876', 'SE', 'bruno@skola.se', '', '', ''],
      ]),
    )
    await clickValidate(root)

    const content = text(root)
    expect(content).toContain('Personnumret får bara innehålla siffror, "-" och "TF".')
    expect(content).toContain('Giltiga: 1')
    expect(content).toContain('Fel: 1')
    expect(importButton(root)!.getAttribute('disabled')).not.toBeNull()
    expect(createMock).not.toHaveBeenCalled()
  })

  // ONE EPPN per cell (product rule). A ';' cell is REJECTED as a row error, never
  // silently truncated to its first value.
  it("rejects a ';'-separated EPPN cell as a row ERROR and imports nothing", async () => {
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([
        ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''], // valid
        ['Bruno', '', 'Bergström', VALID_PNR, 'SE', 'bruno@skola.se;bruno.b@skola.se', '', '', ''],
      ]),
    )
    await clickValidate(root)

    const content = text(root)
    expect(content).toContain('Endast en EPPN är tillåten')
    expect(content).toContain('Giltiga: 1')
    expect(content).toContain('Fel: 1')

    // Import is blocked; the first value was NOT silently accepted.
    expect(importButton(root)!.getAttribute('disabled')).not.toBeNull()
    expect(createMock).not.toHaveBeenCalled()
  })

  it('rejects a malformed EPPN cell as a row ERROR and imports nothing', async () => {
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([
        ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''], // valid
        ['Bruno', '', 'Bergström', VALID_PNR, 'SE', 'bruno.skola.se', '', '', ''], // no '@'
      ]),
    )
    await clickValidate(root)

    const content = text(root)
    expect(content).toContain('EPPN måste ha formen namn@domän.tld')
    expect(content).toContain('Giltiga: 1')
    expect(content).toContain('Fel: 1')

    expect(importButton(root)!.getAttribute('disabled')).not.toBeNull()
    expect(createMock).not.toHaveBeenCalled()
  })

  it('still flags the CROSS-FILE duplicate: two rows sharing one EPPN (later row errors)', async () => {
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([
        ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''],
        ['Cecilia', '', 'Ceder', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''], // same EPPN
      ]),
    )
    await clickValidate(root)

    const content = text(root)
    expect(content).toContain('EPPN används redan på en tidigare rad.')
    // Only the LATER row carries the error (the convention).
    expect(content).toContain('Giltiga: 1')
    expect(content).toContain('Fel: 1')
    expect(importButton(root)!.getAttribute('disabled')).not.toBeNull()
    expect(createMock).not.toHaveBeenCalled()
  })

  // EPPN length (REQ-VAL-01): max 64 characters, a BLOCKING row error. 65 blocks, 64 does not.
  it('flags an EPPN longer than 64 characters as a row ERROR and blocks the import', async () => {
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([
        ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'a'.repeat(55) + '@skola.se', '', '', ''], // 64 → valid
        ['Bruno', '', 'Bergström', VALID_PNR, 'SE', 'b'.repeat(56) + '@skola.se', '', '', ''], // 65 → ERROR
      ]),
    )
    await clickValidate(root)

    const content = text(root)
    expect(content).toContain('EPPN får vara högst 64 tecken.')
    expect(content).toContain('Giltiga: 1')
    expect(content).toContain('Fel: 1')
    expect(importButton(root)!.getAttribute('disabled')).not.toBeNull()
    expect(createMock).not.toHaveBeenCalled()
  })

  it('accepts a civicNo with a "-" but strips it before sending', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([['Anna', '', 'Andersson', '19811218-9876', 'SE', 'anna@skola.se', '', '', '']]),
    )
    await clickValidate(root)
    await click(importButton(root)!)

    expect(allCreated()[0].civicNo.value).toBe('198112189876')
  })

  it('sends the single EPPN as a one-element ARRAY (the wire field stays string[])', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', '']]),
    )
    await clickValidate(root)
    await click(importButton(root)!)

    expect(allCreated()[0].eduPersonPrincipalNames).toEqual(['anna@skola.se'])
  })

  // Excel on Swedish Windows saves plain "CSV" in Windows-1252: ö is the single byte 0xF6,
  // which is not valid UTF-8.
  it('reads a Windows-1252 file, so å/ä/ö are not imported as U+FFFD', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    const content = csv([['Åsa', '', 'Bergström', VALID_PNR, 'SE', 'asa@skola.se', '', '', '']])
    await uploadCsv(
      root,
      Uint8Array.from(content, (char) => char.charCodeAt(0)),
    )
    await clickValidate(root)
    await click(importButton(root)!)

    expect(allCreated()[0].givenName).toBe('Åsa')
    expect(allCreated()[0].familyName).toBe('Bergström')
  })

  it('never renders the raw civicNo — only the masked form (REQ-UX-09)', async () => {
    const { root } = await mountView()
    await uploadCsv(root, fixture)
    await clickValidate(root)

    const html = root.innerHTML
    expect(html).not.toContain(VALID_PNR)
    expect(html).not.toContain(BAD_LUHN_PNR)
    expect(text(root)).toContain('19811218-••••')
  })
})

// Each test here renders and imports 250 rows (about 2 s on an idle machine): the default 5 s
// limit was reached under load.
describe('PersonImportView (UC-PER-07) — chunked import', { timeout: 20_000 }, () => {
  const rows250 = Array.from({ length: 250 }, (_, i) => [
    `Given${i}`,
    '',
    `Family${i}`,
    VALID_PNR,
    'SE',
    `user${i}@skola.se`,
    '',
    '',
    '',
  ])

  it('sends 250 valid rows as 100/100/50 with each item carrying its stable UUID', async () => {
    createMock.mockResolvedValue(undefined)
    const { root } = await mountView()
    await uploadCsv(root, csv(rows250))
    await clickValidate(root)

    await click(importButton(root)!)

    expect(createMock).toHaveBeenCalledTimes(3)
    expect(createMock.mock.calls[0][0]).toHaveLength(100)
    expect(createMock.mock.calls[1][0]).toHaveLength(100)
    expect(createMock.mock.calls[2][0]).toHaveLength(50)

    const created = allCreated()
    expect(created).toHaveLength(250)
    for (const person of created) expect(person.id).toMatch(UUID_RE)
    // Ids are unique across the whole import.
    expect(new Set(created.map((p) => p.id)).size).toBe(250)
  })

  it('flags a failed chunk, still processes the rest, and summarises created/failed', async () => {
    createMock
      .mockResolvedValueOnce(undefined) // chunk 1 (rows 1–100)
      .mockRejectedValueOnce(new ApiError(400, { code: 'X', message: 'Serverfel i grupp 2.' })) // chunk 2
      .mockResolvedValueOnce(undefined) // chunk 3 (rows 201–250)
    const { root } = await mountView()
    await uploadCsv(root, csv(rows250))
    await clickValidate(root)

    await click(importButton(root)!)

    expect(createMock).toHaveBeenCalledTimes(3)
    const content = text(root)
    expect(content).toContain('Skapade: 150 · Misslyckade: 100')
    // The chunk's server message is shown on its rows; a resubmit action appears.
    expect(content).toContain('Serverfel i grupp 2.')
    expect(content).toContain('Misslyckades')
    expect(buttonByText(root, 'Skicka om misslyckade rader')).toBeTruthy()
  })

  it('resubmits ONLY the failed rows with the SAME ids and clears the flags on success', async () => {
    createMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError(400, { code: 'X', message: 'Serverfel i grupp 2.' }))
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined) // the resubmit
    const { root } = await mountView()
    await uploadCsv(root, csv(rows250))
    await clickValidate(root)

    await click(importButton(root)!)

    const failedIds = createMock.mock.calls[1][0].map((p) => p.id)
    expect(failedIds).toHaveLength(100)

    await click(buttonByText(root, 'Skicka om misslyckade rader')!)

    // Exactly one more call, carrying only the 100 failed rows with identical ids.
    expect(createMock).toHaveBeenCalledTimes(4)
    const resubmitted = createMock.mock.calls[3][0]
    expect(resubmitted).toHaveLength(100)
    expect(resubmitted.map((p) => p.id)).toEqual(failedIds)

    // Flags cleared: everything created now; success toast shown.
    expect(text(root)).toContain('Skapade: 250 · Misslyckade: 0')
    expect(
      useToast()
        .toasts()
        .some((tt) => tt.message.includes('Alla personer importerades')),
    ).toBe(true)
  })

  // Not in the Vue suite (found in the audit; the 409 was measured on the real gateway). A
  // chunk that timed out AFTER the server saved it is resubmitted with the same ids, and the
  // gateway refuses ids that exist. This pins what the user is left with.
  it('keeps a chunk failed, with the conflict message, when its resubmit answers 409', async () => {
    createMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError(504, { code: '504', message: 'Gateway timeout.' }))
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(
        new ApiError(409, { code: '409', message: 'EduPersonPrincipalNames conflict in DB.' }),
      )
    const { root } = await mountView()
    await uploadCsv(root, csv(rows250))
    await clickValidate(root)
    await click(importButton(root)!)

    await click(buttonByText(root, 'Skicka om misslyckade rader')!)

    expect(createMock).toHaveBeenCalledTimes(4)
    const content = text(root)
    expect(content).toContain('Skapade: 150 · Misslyckade: 100')
    expect(content).toContain('EduPersonPrincipalNames conflict in DB.')
    expect(content).not.toContain('Gateway timeout.')
    expect(buttonByText(root, 'Skicka om misslyckade rader')).toBeTruthy()
  })
})

describe('PersonImportView (UC-PER-07) — leave guard (REQ-UX-11)', () => {
  it('leaves freely before anything is parsed', async () => {
    const { router } = await mountView()
    await harness.navigateByUrl('/persons')
    await settle(harness.fixture)
    // Route names do not exist in Angular: the outcome is asserted on the URL.
    expect(router.url).toBe('/persons')
  })

  it('prompts when parsed rows are not yet imported (navigation held)', async () => {
    const { root, router } = await mountView()
    await uploadCsv(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', '']]),
    )

    await navigate('/persons')

    expect(router.url).toBe('/persons/import')
    expect(document.body.textContent).toContain('Lämna utan att spara?')
  })

  // UC-INF-20 — REQ-UX-18 asserted with the leave dialog OPEN on top of the wizard's
  // own forward action.
  it('keeps exactly ONE primary button while the leave dialog is open (REQ-UX-18)', async () => {
    const { root } = await mountView()
    await uploadCsv(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', '']]),
    )

    // Baseline: the parsed step offers exactly one primary (its forward action).
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)

    await navigate('/persons')
    expect(document.body.textContent).toContain('Lämna utan att spara?')

    // Still one: the confirm is DANGER, so the dialog contributes NO primary.
    const leaveDialog = document.body.querySelector('.app-dialog__content')!
    expect(document.body.querySelectorAll('.app-button--primary')).toHaveLength(1)
    expect(leaveDialog.querySelectorAll('.app-button--primary')).toHaveLength(0)
    const dialogButtons = Array.from(leaveDialog.querySelectorAll('button'))
    const confirm = dialogButtons.find((b) => b.textContent?.includes('Lämna'))
    expect(confirm!.classList.contains('app-button--danger')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// data-testid (D23 / UC-INF-74 phase 2b-ii). This screen is a WIZARD: the mapping rows
// use D23's BUSINESS-VALUE form keyed by the IMPORT FIELD NAME, there is NO row-container
// id, and the per-row preview messages get NO ids at all. No SaveBar, so no
// `save` / `cancel` / `form-error`.
// ---------------------------------------------------------------------------

/** The nine mapping ids, derived the same way the view derives them. */
const MAPPING_IDS = [
  'mapping-given-name',
  'mapping-middle-name',
  'mapping-family-name',
  'mapping-civic-no',
  'mapping-nationality',
  'mapping-edu-person-principal-names',
  'mapping-email',
  'mapping-email-type',
  'mapping-security-marking',
]

/** Upload through the PINNED id rather than the tag selector, exercising `file-input`. */
async function uploadViaTestid(root: Element, content: string, name = 'persons.csv') {
  await upload(testid(root, 'file-input'), content, name)
}

describe('PersonImportView data-testid (D23 / UC-INF-74 phase 2b-ii)', () => {
  it('names only the first two steps before a file is chosen', async () => {
    const { root } = await mountView()

    // Steps 3-5 are behind `rows.length > 0` / `phase`.
    expect(testids(root)).toEqual(['download-template', 'file-input'])
    // No SaveBar on this screen.
    expect(testids(root)).not.toContain('save')
    expect(testids(root)).not.toContain('cancel')
  })

  it('lands the file-upload id on the real <input type="file">', async () => {
    const { root } = await mountView()

    const input = testid(root, 'file-input')
    expect(input.tagName).toBe('INPUT')
    expect(input.getAttribute('type')).toBe('file')
    expect(input.getAttribute('accept')).toBe('.csv,text/csv')
  })

  it('names every mapping select after its IMPORT FIELD, never its position', async () => {
    const { root } = await mountView()
    await uploadViaTestid(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'a@skola.se', '', '', '']]),
    )

    // One id per target field, in template order, each resolving uniquely.
    expect(MAPPING_IDS).toHaveLength(IMPORT_FIELDS.length)
    for (const id of MAPPING_IDS) {
      expect(testid(root, id).getAttribute('role')).toBe('combobox')
    }

    // The ids are DERIVED from IMPORT_FIELDS.
    const rendered = testids(root).filter((id) => id.startsWith('mapping-'))
    expect(rendered).toEqual(MAPPING_IDS)

    // No positional suffix anywhere: the field name IS the key.
    expect(testids(root).filter((id) => /-\d+$/.test(id))).toEqual([])
  })

  it('lands each mapping id on the CONTROL, never on a FormField layout wrapper', async () => {
    const { root } = await mountView()
    await uploadViaTestid(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'a@skola.se', '', '', '']]),
    )

    expect([...root.querySelectorAll('.form-field[data-testid]')]).toEqual([])
    expect(testid(root, 'mapping-given-name').getAttribute('role')).toBe('combobox')
  })

  it('drives the whole wizard through ids alone — upload, validate, import, finish', async () => {
    createMock.mockResolvedValue(undefined as never)
    const { root } = await mountView()

    await uploadViaTestid(
      root,
      csv([
        ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''],
        ['Bo', '', 'Berg', VALID_PNR, 'SE', 'bo@skola.se', '', '', ''],
      ]),
    )
    expect(text(testid(root, 'file-name'))).toContain('persons.csv')

    await click(testid(root, 'validate'))

    expect(text(testid(root, 'count-valid'))).toContain('2')
    expect(text(testid(root, 'count-errors'))).toContain('0')
    // Nothing blocks, so neither blocking id renders.
    expect(testids(root)).not.toContain('import-blocked')

    await click(testid(root, 'start-import'))

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(text(testid(root, 'import-summary'))).toContain('2')
    // A clean import offers only the way out; the resubmit control never renders.
    expect(testid(root, 'back-to-list').tagName).toBe('BUTTON')
    expect(testids(root)).not.toContain('resubmit-failed')
  })

  it('separates the two upload outcomes: file-name and parse-error never coexist', async () => {
    const { root } = await mountView()

    await uploadViaTestid(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'a@skola.se', '', '', '']]),
    )
    expect(testid(root, 'file-name')).toBeTruthy()
    expect(root.querySelector('[data-testid="parse-error"]')).toBeNull()

    // A header-only file has no data rows — the parse fails and REPLACES the confirmation.
    await uploadViaTestid(root, HEADERS, 'empty.csv')
    expect(testid(root, 'parse-error').getAttribute('role')).toBe('alert')
    expect(root.querySelector('[data-testid="file-name"]')).toBeNull()
  })

  it('pins the blocking pair: import-blocked plus a disabled start-import', async () => {
    const { root } = await mountView()
    await uploadViaTestid(
      root,
      csv([
        ['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''],
        // No family name → a row ERROR, which blocks the whole import.
        ['Bo', '', '', VALID_PNR, 'SE', 'bo@skola.se', '', '', ''],
      ]),
    )
    await click(testid(root, 'validate'))

    expect(text(testid(root, 'count-errors'))).toContain('1')
    expect(testid(root, 'import-blocked').getAttribute('role')).toBe('alert')
    expect(testid(root, 'start-import').getAttribute('disabled')).not.toBeNull()
    expect(createMock).not.toHaveBeenCalled()
  })

  /** THE DECISION, pinned so it reads as a choice rather than an oversight. */
  it('puts no ids on the per-row preview messages', async () => {
    const { root } = await mountView()
    await uploadViaTestid(
      root,
      csv([
        ['Anna', '', '', VALID_PNR, 'SE', 'anna@skola.se', '', '', ''],
        ['Bo', '', 'Berg', BAD_LUHN_PNR, 'SE', 'bo@skola.se', 'not-an-email', 'Privat', ''],
      ]),
    )
    await click(testid(root, 'validate'))

    // The messages really are rendered — one per row here, because `rowDisplay` shows a
    // row's ERRORS when it has any and suppresses its warnings.
    const messages = root.querySelectorAll('.person-import__messages li')
    expect(messages).toHaveLength(2)
    // …and carry no ids, individually or as a list.
    expect([...root.querySelectorAll('.person-import__messages [data-testid]')]).toEqual([])
    expect([...root.querySelectorAll('.person-import__status [data-testid]')]).toEqual([])
    // Nothing shaped like a per-message or per-row-status id exists anywhere.
    expect(testids(root).filter((id) => /^(row-|message|status)/.test(id))).toEqual([])

    // What a test uses instead: the aggregate verdict, which IS pinned.
    expect(text(testid(root, 'count-errors'))).toContain('2')
    expect(text(testid(root, 'count-warnings'))).toContain('0')
  })

  it('reuses back-to-list across the two mutually exclusive done branches', async () => {
    // A failed chunk leaves failedRows non-empty, which is the OTHER branch.
    createMock.mockRejectedValue(new ApiError(500, { code: 'BOOM', message: 'Serverfel.' }))
    const { root } = await mountView()
    await uploadViaTestid(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', '']]),
    )
    await click(testid(root, 'validate'))
    await click(testid(root, 'start-import'))

    // Both controls are present in the failure branch, and `back-to-list` still resolves
    // uniquely — the two branches never render together.
    expect(testid(root, 'resubmit-failed').tagName).toBe('BUTTON')
    expect(testid(root, 'back-to-list').tagName).toBe('BUTTON')
  })

  // Re-expressed: Vue's failure mode was "Extraneous non-props attributes" (a fallthrough
  // attribute dropped; the canary mounted a fragment-root Vue component, which has no
  // Angular equivalent). The Angular equivalent is an id a control's host never received,
  // so besides an empty console across every phase, every id must sit on its control.
  it('drops no id to a fallthrough failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    // Walked through every phase the wizard has: idle → mapped → validated → done.
    createMock.mockResolvedValue(undefined as never)
    const { root } = await mountView()
    await uploadViaTestid(
      root,
      csv([['Anna', '', 'Andersson', VALID_PNR, 'SE', 'anna@skola.se', '', '', '']]),
    )
    for (const id of MAPPING_IDS) {
      expect(root.querySelector(`button[role="combobox"][data-testid="${id}"]`)).not.toBeNull()
    }
    await click(testid(root, 'validate'))
    expect(root.querySelector('input[type="number"][data-testid="chunk-size"]')).not.toBeNull()
    await click(testid(root, 'start-import'))

    const logged = [...warn.mock.calls, ...consoleError.mock.calls].map((args) => args.join(' '))
    expect(logged.filter((line) => line.includes('Extraneous non-props attributes'))).toEqual([])
    expect(logged).toEqual([])
  })
})

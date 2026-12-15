// Entity & wire types (UC-INF-03).
//
// Derived from the ingest OpenAPI contract
// (src/main/resources/openapi/ingest/openapi/openapi.yml). Field spellings are
// preserved EXACTLY, including the known contract quirks:
//   - `timeOfOccurance` (misspelled) on LogEntry / StatisticsEntry
//   - the /statistics GET response array is keyed `logs` (copy-paste artifact)
// The contract's OTHER misspelling, `activitites` in `DeletedEntities.data`, is no
// longer listed here: UC-INF-33 removed the deleted-entities UI, so this file no longer
// models that response at all. The quirk is still in openapi.yml — it just has nothing
// left to bind in this app.
// Do not "correct" these — data binding breaks if you do (see use-cases §5).

// ---------------------------------------------------------------------------
// Enums (string-literal unions, exact Swedish literals from the contract)
// ---------------------------------------------------------------------------

export type SecurityMarking = 'Ingen' | 'Sekretessmarkering' | 'Skyddad folkbokföring'

// UC-INF-59 narrowed what this union is FOR, exactly as UC-INF-61 did to `EndPoint`. It is
// no longer the type of the WIRE field: `Email.type` is `string | null` (see the Email
// interface below), because src/main/resources/schema/email.schema.json bounds it with no
// `enum`. What is left is the APP-side, bounded use — the four values this UI OFFERS as the
// email-type vocabulary (REQ-UX-13): the `emailTypeOptions` select lists in
// src/views/persons/person-create-view.ts and src/views/persons/person-edit-view.ts, and
// `EMAIL_TYPES` in src/utils/personImport.ts (which tests/i18nEnumCoverage.spec.ts sweeps
// against the `persons.emailType` catalogs, and which the import view uses to REJECT an
// unlisted type). A fifth literal added here must fail the coverage sweep until both
// catalogs label it.
export type EmailType = 'Privat' | 'Skola elev' | 'Skola personal' | 'Arbete övrigt'

export type GroupType =
  | 'Undervisning'
  | 'Klass'
  | 'Mentor'
  | 'Provgrupp'
  | 'Schema'
  | 'Avdelning'
  | 'Personalgrupp'
  | 'Övrigt'

export type ActivityType =
  'Undervisning' | 'Elevaktivitet' | 'Provaktivitet' | 'Läraraktivitet' | 'Övrigt'

export type DutyRole =
  | 'Rektor'
  | 'Lärare'
  | 'Förskollärare'
  | 'Barnskötare'
  | 'Bibliotekarie'
  | 'Lärarassistent'
  | 'Fritidspedagog'
  | 'Annan personal'
  | 'Studie- och yrkesvägledare'
  | 'Förstelärare'
  | 'Kurator'
  | 'Skolsköterska'
  | 'Skolläkare'
  | 'Skolpsykolog'
  | 'Speciallärare/specialpedagog'
  | 'Skoladministratör'
  | 'Övrig arbetsledning'
  | 'Övrig pedagogisk personal'
  | 'Förskolechef'

export type SeverityLevel = 'Info' | 'Warning' | 'Error'

// Code_ObjectType — the five entity kinds this app actually serves a detail route for.
//
// UC-INF-61 narrowed what this union is FOR. It is no longer the type of any WIRE field:
// `resourceType` on LogEntry / StatisticsEntry is `string`, because neither log.schema.json
// nor statistics.schema.json bounds it (see the Monitoring section note). What is left is the
// APP-side, bounded use — the `resourceType` prop on src/components/related-logs-panel.ts and
// the `satisfies` clause on `DETAIL_ROUTE` in src/utils/resourceLink.ts — where a sixth
// literal added here MUST fail to compile until its route and its call sites exist.
export type EndPoint = 'Activity' | 'Duty' | 'Group' | 'Person' | 'Organisation'

export type SchoolType =
  | 'FS'
  | 'FKLASS'
  | 'FTH'
  | 'OPPFTH'
  | 'GR'
  | 'GRS'
  | 'TR'
  | 'SP'
  | 'SAM'
  | 'GY'
  | 'GYS'
  | 'VUX'
  | 'VUXSFI'
  | 'VUXGR'
  | 'VUXGY'
  | 'VUXSARGR'
  | 'VUXSARTR'
  | 'VUXSARGY'
  | 'SFI'
  | 'SARVUX'
  | 'SARVUXGR'
  | 'SARVUXGY'
  | 'KU'
  | 'YH'
  | 'FHS'
  | 'STF'
  | 'KKU'
  | 'HS'
  | 'ABU'
  | 'AU'

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

/**
 * Both `Meta` and `ObjectReference.displayName` are `readOnly`, so neither is ever sent on
 * write. NAME THE FILE, because the three sources disagree and an earlier wording ("in the
 * contract") named none: the `readOnly: true` flags are in
 * `src/main/resources/openapi/ingest/openapi/openapi.yml` (`Meta`, line 1810;
 * `ObjectReference.displayName`, line 1885) — the file that DESCRIBES.
 *
 * ⚠ DO NOT RENAME `displayName` TO `name` ON REFERENCES. The validating
 * `src/main/resources/schema/object-reference.schema.json` calls the field `name`, which
 * makes it look as though this interface has it wrong. It does not: the gateway serialises
 * `@JsonProperty("displayName")` (common/model/ObjectReference.java), so `displayName` is
 * what the wire actually carries and what this UI must read. That schema governs the WRITE
 * body, where we send the bare `{ id }` anyway.
 */
export interface Meta {
  created: string
  modified: string
}

export interface ObjectReference {
  id: string
  /** readOnly — populated by the server (e.g. via expandReferenceNames). */
  displayName?: string
}

export interface Error {
  code: string
  message: string
}

// ---------------------------------------------------------------------------
// Organisation
// ---------------------------------------------------------------------------

export interface Organisation {
  id: string
  meta?: Meta
  /**
   * OPTIONAL on the wire, read off `src/main/resources/schema/organisation.schema.json` —
   * the file the gateway validates writes against (C9/C10): `displayName` is a declared
   * `"type": "string"` property that its `required` list ([id, schoolUnitCode]) OMITS. So
   * `string` was a promise the contract does not make, the same defect class as `Email.type`
   * (UC-INF-59) and `resourceType` (UC-INF-61). Verified against a live gateway: it accepts
   * a nameless organisation with 201 and then returns a record with NO `displayName` key.
   *
   * ⚠ NOT `string | null` — and the difference is read off the schemas, not guessed.
   * email.schema.json declares `Email.type` as `["string", "null"]`, so absent AND explicit
   * null are both legal there. organisation.schema.json declares a plain `"string"` and just
   * leaves it out of `required`, so the only legal absence is a MISSING key. Widening further
   * would invent a state the validator rejects.
   *
   * WHY THE HONEST TYPE MATTERS RATHER THAN JUST BEING TIDIER: over the required `string`,
   * the absent case was IMPOSSIBLE to the compiler, so it shipped TWO live crashes on one
   * seeded record — a BLANK edit screen (`displayNameError` calling `.trim()` on the absent
   * value, src/views/organisations/organisation-edit-view.ts) and, worse because it is SILENT,
   * a list search that throws mid-computed and therefore does not filter at all
   * (`filteredRows` in src/composables/useOrganisationsList.ts). The list itself rendered
   * fine, so nothing warned the user. Same mechanism as UC-INF-58: a type that forbids a
   * state the wire produces makes the guard against it read as dead code.
   *
   * ⚠ OPTIONAL HERE DOES NOT MEAN OPTIONAL TO SAVE. The create and edit forms still REQUIRE
   * a name (D5: the runtime schema is a FLOOR, not a ceiling) because a nameless organisation
   * is unusable across five surfaces — see the argument at `displayNameError` in
   * src/views/organisations/organisation-edit-view.ts. Loading tolerates absence; saving does
   * not. Do not "simplify" one leg into the other.
   */
  displayName?: string
  schoolUnitCode: string
}

// ---------------------------------------------------------------------------
// Person (+ nested types)
// ---------------------------------------------------------------------------

export interface CivicNo {
  value: string
  /** ISO 3166-1 alpha-2; defaults to `SE` server-side. */
  nationality?: string
}

export interface Email {
  value: string
  /**
   * UC-INF-59 — the WIRE type, read off src/main/resources/schema/email.schema.json (the
   * file that validates writes, C9/C10): `"type": ["string", "null"]` with NO `enum`, and
   * `required` lists `value` ONLY. So this field was wrong in TWO independent ways as the
   * closed, required `EmailType` it used to be — optional-and-unbounded is what the contract
   * actually says, and a client writes it directly (POST/PUT /persons carries `emails`).
   *
   * WHY THE HONEST TYPE MATTERS RATHER THAN JUST BEING TIDIER: over the closed union the
   * absent case was IMPOSSIBLE to the compiler, so the guard for it in
   * src/views/persons/person-detail-view.ts could not be written without a cast and would
   * have read as dead code — the mechanism that let UC-INF-58 ship a throwing render (see
   * the Monitoring section note below). Measured before the fix: a typeless email rendered
   * an EMPTY neutral chip, because `enumLabel` hands back the value it was given (`null`)
   * and Vue's interpolation prints `null` as ''.
   *
   * ⚠ `EmailType` is still the right type where the value is APP-supplied — see its
   * declaration above. Same field, OPPOSITE provenance; do not unify them.
   */
  type?: string | null
}

export interface ExternalIdentifier {
  value: string
  context: string
  globallyUnique: boolean
}

export interface Enrolment {
  enroledAt: ObjectReference
  schoolType: SchoolType
  /** 1–10. */
  schoolYear?: number
  cancelled?: boolean
  educationCode?: string
  programme?: ObjectReference
  specification?: string
}

export interface Person {
  id: string
  meta?: Meta
  givenName: string
  middleName?: string
  familyName: string
  eduPersonPrincipalNames: string[]
  civicNo: CivicNo
  emails?: Email[]
  enrolments?: Enrolment[]
  externalIdentifiers?: ExternalIdentifier[]
  securityMarking?: SecurityMarking
}

// ---------------------------------------------------------------------------
// Group (+ nested types)
// ---------------------------------------------------------------------------

// UC-INF-80 — `person` is OPTIONAL, deliberately more permissive than this type used to
// be and exactly as permissive as the contract. `src/main/resources/schema/
// group-membership.schema.json` — the file the gateway validates writes against — declares
// two properties (`id`, `person`) and NO `required` array at all, so `{}` is a
// schema-valid membership and a required `person` here promised more than the contract
// makes. Same correction, and the same shape, as `Duty.person` below.
//
// CATEGORY: LATENT, not a reachable defect — say so, because the two are not equally
// urgent. MEASURED against the running gateway: `PUT /groups` carrying a personless
// membership answers 500 (it crashes rather than rejecting cleanly), so this client cannot
// create the state through the write path. The guard survives that, for the reason
// utils/enumLabel.ts argues at length and views/duties/duty-list-view.ts repeats: a
// validated WRITE path is no guarantee about a READ — a record written by another system,
// or one predating a schema change, comes back unvalidated.
//
// ⚠ `id` IS DELIBERATELY NOT MODELLED, although the schema declares it. MEASURED against
// the running gateway: a `PUT /groups` whose membership carries an `id` is accepted (201)
// and reads back WITHOUT it — the gateway neither preserves a sent id nor mints one, so a
// membership can never carry an identity in practice. Declaring `id?: string` would model
// a field that cannot be populated and would invite the next caller to set it and lose it
// silently, or to key a row on it: see the `data-testid` ruling in
// views/groups/group-detail-view.ts, which states that the PERSON id is the only identity a
// roster row has, and the note in composables/useMultiReferenceEditor.ts, which turns on a
// membership having no top-level id. Both remain true only while this stays out.
export interface GroupMembership {
  person?: ObjectReference
}

export interface Group {
  id: string
  // `meta` is readOnly. The ingest OpenAPI lists it in `Group.required` (uniquely
  // among entities), but `schema/group.schema.json` — the file that validates writes
  // (C9/C10) — neither requires nor declares it, so a write without `meta` is
  // accepted. Optional here so reads bind cleanly; Group writers send one anyway for
  // conformance with both schemas — see the payload note in group-create-view.ts.
  meta?: Meta
  displayName: string
  groupType: GroupType
  schoolType?: SchoolType
  organisation: ObjectReference
  groupMemberships?: GroupMembership[]
}

// ---------------------------------------------------------------------------
// Duty
// ---------------------------------------------------------------------------

export interface Duty {
  id: string
  meta?: Meta
  person?: ObjectReference
  dutyAt: ObjectReference
  dutyRole: DutyRole
}

// ---------------------------------------------------------------------------
// Activity (+ nested types)
// ---------------------------------------------------------------------------

export interface DutyAssignment {
  duty: ObjectReference
}

export interface Activity {
  id: string
  displayName: string
  meta?: Meta
  activityType?: ActivityType
  /**
   * Non-optional because `src/main/resources/schema/activity.schema.json` — the schema the
   * gateway validates writes against — lists `groups` in `required`. An earlier wording
   * ("minItems 1 in the contract") named no file and cited the wrong one: `minItems: 1` is
   * only in `src/main/resources/openapi/ingest/openapi/openapi.yml` (`Activity.groups`,
   * line 1662), which merely DESCRIBES. The validator accepts `groups: []`, and D26 made a
   * group-less activity a legitimate record — so the KEY is always required, its CONTENTS
   * are not.
   */
  groups: ObjectReference[]
  teachers?: DutyAssignment[]
  organisation: ObjectReference
  parentActivity?: ObjectReference
}

// ---------------------------------------------------------------------------
// Monitoring
// ---------------------------------------------------------------------------
//
// UC-INF-61 — `resourceType` on BOTH types below is a plain `string`, NOT the closed
// `EndPoint` union it used to be. Read off the schema files rather than assumed:
//   * src/main/resources/schema/log.schema.json declares it `"type": ["string", "null"]`
//     with NO `enum` (and does not list it in `required`);
//   * src/main/resources/schema/statistics.schema.json declares a plain `"type": "string"`
//     with NO `enum`, and DOES list it in `required`.
// Neither schema bounds the value space, so `EndPoint` was a promise the contract does not
// make — the same defect class as `Email.type` (UC-INF-59) and `dutyRole` (UC-INF-45).
//
// WHY THAT PROMISE COST SOMETHING RATHER THAN JUST BEING UNTIDY. It is precisely what hid
// UC-INF-58 from the compiler. Over a CLOSED union, `DETAIL_ROUTE[entry.resourceType]` in
// src/utils/resourceLink.ts type-checks as `string`, so TypeScript reports the `undefined`
// miss as impossible and the guard against it reads as dead code the next reader deletes —
// which is how a monitoring row shipped a throwing render. Typing the WIRE honestly is what
// makes that miss visible. `severityLevel` is deliberately NOT widened alongside it:
// log.schema.json DOES declare an `enum` ([Info, Warning, Error]) for that one, so
// `Record<SeverityLevel, …>` exhaustiveness there is a real guarantee, not a fiction.
//
// ⚠ `EndPoint` remains the correct type where the value is APP-supplied and bounded — the
// `resourceType` PROP on src/components/related-logs-panel.ts, and the `satisfies` clause on
// `DETAIL_ROUTE` in src/utils/resourceLink.ts. Same field name, OPPOSITE provenance: those
// are literals this app writes, these are values the wire hands us. Do not unify them.

export interface LogEntry {
  message: string
  messageType?: string
  /** Unbounded by contract — see the section note above (log.schema.json has no `enum`). */
  resourceType?: string
  resourceId?: string
  resourceUrl?: string
  severityLevel: SeverityLevel
  /** Contract quirk: misspelled `timeOfOccurance`. */
  timeOfOccurance?: string
}

export interface StatisticsEntry {
  /**
   * REQUIRED in statistics.schema.json but `"type": "string"` with no `enum`, so it is
   * present-but-unbounded — see the section note above.
   */
  resourceType: string
  newCount: number
  updatedCount: number
  deletedCount: number
  resourceUrl?: string
  /** Contract quirk: misspelled `timeOfOccurance`. */
  timeOfOccurance?: string
}

// ---------------------------------------------------------------------------
// List envelope (shared by all five entity list/lookup endpoints — §5)
// ---------------------------------------------------------------------------

export interface ListResponse<T> {
  data: T[]
  pageToken: string | null
}

// ---------------------------------------------------------------------------
// Lookup request bodies (SS 12000 v2.1.0)
// ---------------------------------------------------------------------------

export interface LookupRequest {
  ids?: string[]
}

export interface PersonLookupRequest {
  ids?: string[]
  civicNos?: string[]
}

// Message catalog — en. sv-SE is the primary UI language and the locale the app starts in
// (REQ-UX-13, src/i18n/index.ts), and this catalog is its `fallbackLocale`.
//
// It is NOT a stub, which is what this line used to call it: it is a complete UI language a
// user can select in src/components/shell/language-switcher.ts, and
// tests/i18nKeyParity.spec.ts holds it at key parity with sv-SE in both directions.
export default {
  // UC-X-02 — the provisioning-readiness dashboard, the app's landing route (REQ-UX-10).
  //
  // The whole namespace obeys ONE rule: this page may never say anything is ready. The
  // scan is bounded (decision D4), so every claim is about the records that were actually
  // read — the same voice as the relation panels' `scanScope` and the lists' 'Filters
  // loaded rows'. "Ready" appears only in the negative, deliberately: an all-clear is the
  // one thing this page cannot give.
  dashboard: {
    title: 'Provisioning readiness',
    // The screen's ONE primary action (REQ-UX-18). Named for what it costs — the same
    // twenty requests as the first visit — rather than "Refresh".
    refresh: 'Scan again',
    scanning: 'Scanning …',
    // The scope, always visible, not only when something is missing: the bound is this
    // page's premise, not an exception to it.
    scope:
      'The check reads at most {records} records per collection ({pages} pages of ' +
      '{pageSize}) and computes over those. It says what was found among exactly those ' +
      'records — not that everything is ready for the test period.',
    // ⚠ The scoping that does NOT exist, and never will. UC-X-02 says "for the selected
    // organisation", but UC-AUTH-01 is WITHDRAWN: auth is handled by a reverse proxy in
    // front of the ingest service (UC-INF-34), so the UI never learns who the user is and
    // has no organisation to scope by. /persons also has no organisation filter at all. The
    // copy therefore states its true scope instead of implying a scoping that is on its way
    // — it no longer says "yet", and it no longer names a switcher in the header (UC-INF-34
    // removed that placeholder).
    orgScope: 'The check covers the whole installation. It cannot be scoped per school unit.',
    snapshotAt: 'Snapshot from {time}',
    // The staleness probe (decision D4): five requests that answer "re-read", never a new
    // number. Deletions are NO LONGER named — the probe does not ask about them (UC-INF-33
    // dropped the /deletedEntities question, which answered 404 here anyway), and listing
    // deletions among what it finds would promise a watch that does not exist.
    stale:
      'Something has changed since this snapshot was taken. Scan again to see the current issues.',
    // ⚠ The probe answered "nothing changed" — which is a WEAKER statement than "current".
    // /deletedEntities is expose-only and answers 404 on this gateway (UC-INF-28), so the
    // probe asks nothing about deletions, and a deletion never shows up in a meta.modified
    // query. The sentence therefore names the question that was asked and what it cannot
    // know, instead of staying silent and letting the reader assume nothing has happened.
    stalenessUnchanged:
      'No record has been created or modified since this snapshot was taken. The check does ' +
      'not ask about deletions, so a record that has been deleted may still be shown here.',
    // The probe could not be completed. We do NOT say "current" — we do not know.
    stalenessUnknown: 'Could not check whether this snapshot still holds.',
    issuesTitle: 'To fix',
    // The empty state, in two sentences for the same reason: the first says what was
    // found, the second what that does not mean. "No issues" alone would be an all-clear.
    noIssues: 'None of the four checks found anything among the {count} records read.',
    noIssuesCaveat:
      'That is not a statement that the school unit is ready — only that these four ' +
      'particular faults were absent from the records that were read.',
    // No collection could be read: then there is nothing to claim at all, not even zero.
    allFailed: 'No collection could be read, so no check could be performed.',
    // How many of the total the list shows. The count always sits beside the heading, so
    // the cut hides the tail of the list but never the size of the problem.
    issuePreview: 'Showing the first {shown} of {count}.',
    withheld: {
      failed:
        'This check is not shown: {collections} could not be fetched, so the answer is unknown.',
      // The one deliberate suppression: an incomplete read here would accuse records that
      // are fine, and a list with false hits is a list people stop reading.
      falsePositives:
        'This check is not shown: {collections} were not read to the end, and an ' +
        'incomplete read would accuse records that are not at fault.',
    },
    partial: 'Incomplete: {collections} were not read to the end, so there may be more.',
    // ⚠ Flag (d)'s OTHER way of missing something, which has nothing to do with a
    // collection's bound — hence its own sentence. Folding it into {collections} above would
    // print "the persons were not read to the end" even when they were, which is the very
    // species of error the check exists to avoid.
    partialCapped:
      'Incomplete: the check resolves at most {count} person ids per scan, and there were ' +
      'more references than that.',
    // The mid-sentence form. The heading form is reused from nav.* instead of duplicated.
    collections: {
      organisations: 'school units',
      persons: 'persons',
      groups: 'groups',
      duties: 'duties',
      activities: 'activities',
    },
    // §6.5: the counts are quiet secondary tiles — the list above is what the page is for.
    counts: {
      title: 'Records read',
      // "at least 400": we know there are more, not how many. openapi.yml has neither a
      // count endpoint nor a total field, so an exact number cannot be had without paging
      // the whole collection.
      atLeast: 'at least {count}',
      failed: 'could not be fetched',
      caveat:
        'These are how many records the check read, not how many exist. The contract has ' +
        'neither a count endpoint nor a total field.',
    },
    flags: {
      // (a) Decision D3's binding — and everything it can check. See C6/C7.
      groupsWithoutTestActivity: {
        title: 'Teaching groups with no linked test activity',
        population: 'Only groups of type Undervisning are checked.',
        // ⚠ The last clause said "the field is not validated", which is too broad: the
        // gateway enforces `format: "uuid"` (object-reference.schema.json) and answers
        // 400 for anything else. What is NOT checked is the CONTENT — that the id names
        // a Skolverket test — and that is exactly what the caveat is about.
        caveat:
          'The check only sees THAT some activity in the group has a parentActivity set. ' +
          'Whether that id really is a Skolverket test is something neither we nor the ' +
          'gateway can tell — only the shape of the id is checked, never what it points at.',
        empty: 'No such groups among the {count} read',
      },
      // (b) One collection, one field. The simplest of the four.
      activitiesWithoutTeacher: {
        title: 'Activities with no teacher',
        population:
          'Covers every activity read: an activity with no entries in teachers[] has no ' +
          'duty teaching it.',
        empty: 'All {count} activities read have at least one teacher',
      },
      // (c) The rule is spelled out, because otherwise the number cannot be interpreted.
      personsWithoutEnrolmentOrDuty: {
        title: 'Persons with neither an enrolment nor a duty',
        population:
          'A Person in the contract does not say whether they are a pupil or staff. So only ' +
          'persons with neither an enrolment nor a duty are listed — anyone holding a duty ' +
          'is staff. Cancelled enrolments do not count.',
        empty: 'All {count} persons read have an enrolment or a duty',
      },
      // (d) The only check that is exact regardless of how deep the scan reached.
      danglingPersonReferences: {
        title: 'Duties and memberships pointing at a missing person',
        population:
          'Every person id referenced by the duties and group memberships that were read is ' +
          'resolved with POST /persons/lookup. That answer is exact, however many persons ' +
          'the check managed to read.',
        empty: 'No missing person references among the duties and groups read',
        // The row names the RECORD holding the reference, because that is where it is fixed.
        dutyRow: 'Duty: {role}',
        groupRow: 'Group: {name}',
        missing: 'missing person {id}',
      },
    },
    // UC-X-03 — the quiet entry to the quick-jump. A LINK, not a button: it navigates,
    // and the dashboard's one primary stays "Re-scan" (REQ-UX-18). The word "bounded" is
    // in the link itself, so the scope is known before the click.
    quickJump: 'Quick-jump between record types (bounded)',
  },
  // UC-X-03 — cross-entity quick-jump. Priority COULD, so it is NEVER in the app's chrome:
  // no left-nav item, no search box in the header. The screen is reached from one quiet
  // link on the dashboard, and the whole namespace obeys a single rule — it must never
  // look like a complete search of the database.
  //
  // That rule is harder here than anywhere else in the app, because the four collections
  // answer DIFFERENT questions: /persons declares three real search params in
  // src/main/resources/openapi/ingest/openapi/openapi.yml, while /groups, /duties and
  // /activities declare no text filter at all. The copy below is therefore split into two
  // groups with headings of their own, and the two are never blended. See
  // composables/useQuickJump.ts.
  quickJump: {
    title: 'Quick-jump',
    breadcrumb: 'Quick-jump',
    // The scope comes BEFORE the search box, not as a footnote after it. Anyone who reads
    // this sentence before searching already knows what an absent answer means.
    lead:
      'Quick-jump does not search the whole database. Persons are searched on the server, ' +
      'while groups, duties and activities have no free-text search in the API and are ' +
      'matched in the browser among the first {limit} records of each type.',
    // REQ-UX-12 / UC-PER-01: the honest search surface is each list screen's own. Said
    // plainly, so quick-jump is not mistaken for the complete search.
    leadPrimarySurface:
      'Use each list screen’s own search and filters when you need a complete search.',
    search: {
      label: 'Search for a record',
      helper:
        'Name, civic number or eduPersonPrincipalName for persons. Display name for groups ' +
        'and activities, role for duties.',
      placeholder: 'For example Matematik',
    },
    submit: 'Search',
    searching: 'Searching …',
    // Names what the results are for, using the query that ACTUALLY ran. The box may have
    // been edited since, and the heading must then say what is really on screen.
    resultsFor: 'Matches for “{query}”',
    // None of the four types matched. The sentence says what that means and what it does
    // not — otherwise zero matches reads as "the record does not exist".
    nothingAnywhere:
      'None of the four record types matched “{query}”. That does not mean the record is ' +
      'missing — only that it was not in what was searched above.',
    serverScope: {
      title: 'Searched on the server',
      lead: 'The gateway filtered. This answer covers the whole register, not a sample.',
    },
    loadedScope: {
      title: 'Matches in loaded records',
      // The weaker claim, written as a claim rather than as a disclaimer.
      lead:
        'These types have no free-text filter in the API, so the search sends no filter at ' +
        'all and matches in the browser among the records that were loaded. An answer here ' +
        'says something about those records only.',
    },
    sections: {
      persons: {
        title: 'Persons',
        // {param} names which of the three params the query became. Without it a query
        // that looks like a civic number silently changes meaning.
        scope: 'Searched on the server across the whole person register, by {param}.',
        // The server looked at everything, so this is a claim about the register.
        empty: 'No person matched the search on the server.',
      },
      groups: {
        title: 'Groups',
        scope:
          'Matches the display name among the {count} groups that were loaded — /groups has ' +
          'no free-text filter to ask for.',
        empty: 'No matches among the {count} groups that were loaded.',
      },
      duties: {
        title: 'Duties',
        // ⚠ A duty has no name at all (src/api/types.ts: person, dutyAt, dutyRole). The
        // role is its only own text, and the only text column
        // views/duties/duty-list-view.ts renders for it. Said plainly, or an absent match
        // looks like a defect.
        scope:
          'A duty has no name of its own, so the search matches the role among the {count} ' +
          'duties that were loaded — /duties has no free-text filter to ask for.',
        empty: 'No matches among the {count} duties that were loaded.',
      },
      activities: {
        title: 'Activities',
        scope:
          'Matches the display name among the {count} activities that were loaded — ' +
          '/activities has no free-text filter to ask for.',
        empty: 'No matches among the {count} activities that were loaded.',
      },
    },
    // Shown only when the response carried a pageToken, i.e. when more records provably
    // exist.
    truncated: {
      server: 'More than {count} persons matched. Showing the first {count}.',
      loaded:
        'There are more records of this type than the {count} that were loaded, so a match ' +
        'may be missing here.',
    },
    // The read did not go through. Replaces the empty state: we do not know whether there
    // are matches, and "no matches" is a claim we cannot make (UC-INF-29).
    failed: 'These records could not be loaded. We do not know whether this type has matches.',
    // The three §7.1 params composables/personSearch.ts can choose between, written as the
    // question the user asked rather than as the parameter name in the code.
    params: {
      nameContains: 'name',
      civicNo: 'civic number',
      eduPersonPrincipalName: 'eduPersonPrincipalName',
    },
  },
  shell: {
    skipToContent: 'Skip to content',
    primaryNav: 'Primary navigation',
    breadcrumb: 'Breadcrumb',
    toggleNav: 'Toggle menu',
  },
  /*
   * The language switcher — src/components/shell/language-switcher.ts.
   *
   * ⚠ `name` holds AUTONYMS: every language is named in its OWN language and is NEVER
   * translated into the language the UI is currently showing. That is why these values are
   * IDENTICAL to the ones in src/i18n/locales/sv-SE.ts. It looks like a copy-paste
   * mistake and is the entire point: a user who cannot read the current interface must
   * still be able to find their own language in the list. "Translating" them makes the
   * control useless to exactly the users it exists for, and fails
   * tests/LanguageSwitcher.spec.ts, which asserts the two catalogs carry the same autonyms.
   *
   * The keys under `name` ARE the locale keys in src/i18n/index.ts, because the switcher
   * looks up `language.name.<locale key>`. A third locale file therefore needs one line
   * here in BOTH catalogs. The switcher has no fallback to the raw code: the locale set is
   * app-owned and bounded, so a missing autonym is OUR bug and must fail the suite
   * (tests/LanguageSwitcher.spec.ts) rather than render a dotted path in the UI — the same
   * rule as category B in tests/i18nEnumCoverage.spec.ts.
   */
  language: {
    // The control's accessible name. It only ever displays the selected language's name,
    // and "English" on its own does not say what the control does.
    label: 'Language',
    name: {
      'sv-SE': 'Svenska',
      en: 'English',
      tlh: 'tlhIngan Hol',
    },
  },
  // The theme switcher — src/components/shell/theme-switcher.ts. One option per
  // THEME_PREFERENCES entry in src/theme/index.ts.
  theme: {
    label: 'Theme',
    option: {
      system: 'System theme',
      light: 'Light theme',
      dark: 'Dark theme',
    },
  },
  nav: {
    dashboard: 'Overview',
    organisations: 'School units',
    persons: 'Persons',
    groups: 'Groups',
    duties: 'Duties',
    activities: 'Activities',
    monitoring: 'Monitoring',
  },
  organisations: {
    title: 'School units',
    empty: 'No school units yet',
    emptyDescription: 'Create the first school unit to get started.',
    create: 'New school unit',
    loadMore: 'Load more',
    loadedCount: 'Showing {count} rows',
    // Sort scope (UC-INF-09 / D1) — same wording as the text filter's helper,
    // 'Filters loaded rows'.
    sortScope: 'Sorts loaded rows',
    columns: {
      displayName: 'Name',
      schoolUnitCode: 'School unit code',
      modified: 'Modified',
    },
    filters: {
      text: 'Filter',
      textPlaceholder: 'Name or school unit code',
      textHelper: 'Filters loaded rows',
      modifiedAfter: 'Modified after',
      clear: 'Clear filters',
    },
    detail: {
      metadata: 'Metadata',
      id: 'Id',
      created: 'Created',
      modified: 'Modified',
      notFound: 'The school unit could not be loaded',
      back: 'Back to school units',
      edit: 'Edit',
      delete: 'Delete',
    },
    deleteConfirm: {
      title: 'Delete school unit?',
      body: 'You are about to delete {name}. This action cannot be undone.',
      warning:
        'Persons, groups, duties and activities that reference this school unit may be ' +
        'left with dangling references.',
      label: 'Type {name} to confirm',
      helper: 'Type the school unit name exactly (case-sensitive) to enable deletion.',
      confirm: 'Delete',
      cancel: 'Cancel',
      deleted: 'The school unit was deleted',
    },
    createForm: {
      title: 'New school unit',
      breadcrumb: 'New school unit',
      displayName: 'Name',
      displayNamePlaceholder: 'Vasa skola',
      schoolUnitCode: 'School unit code',
      schoolUnitCodePlaceholder: 'SU-100',
      advanced: 'Advanced',
      id: 'Id',
      idHelper: 'Generated automatically (UUID). Edit only if you know what you are doing.',
      created: 'The school unit was created',
      errors: {
        displayNameRequired: 'Name is required.',
        schoolUnitCodeRequired: 'School unit code is required.',
        idFormat: 'Id must be a valid UUID (v4).',
      },
    },
    editForm: {
      title: 'Edit school unit',
      breadcrumb: 'Edit',
      displayName: 'Name',
      displayNamePlaceholder: 'Vasa skola',
      schoolUnitCode: 'School unit code',
      schoolUnitCodePlaceholder: 'SU-100',
      updated: 'The school unit was updated',
      errors: {
        displayNameRequired: 'Name is required.',
        schoolUnitCodeRequired: 'School unit code is required.',
      },
    },
    leaveConfirm: {
      title: 'Leave without saving?',
      body: 'You have unsaved changes. If you leave this page they will be lost.',
      confirm: 'Leave',
      cancel: 'Stay',
    },
  },
  persons: {
    title: 'Persons',
    empty: 'No persons yet',
    emptyDescription: 'Register the first person to get started.',
    create: 'New person',
    loadMore: 'Load more',
    loadedCount: 'Showing {count} rows',
    // Sort scope (UC-INF-09 / D1) — same wording as the text filter's helper,
    // 'Filters loaded rows'.
    sortScope: 'Sorts loaded rows',
    // UC-BULK-03 — row selection in the list. Two actions hang off it: the bulk delete
    // (UC-BULK-04a) and adding the selection to a group (UC-BULK-04b).
    bulk: {
      // Count AFTER the colon rather than 'X rows selected': this catalog uses no
      // pluralization (no `|` forms anywhere), and this form is correct for 1 as well
      // as for 100.
      selectedCount: 'Selected rows: {count}',
      clear: 'Clear selection',
      // Scope of the selection — same wording as sortScope above, and shown only while
      // pages remain to be fetched.
      scope: 'Selects loaded rows',
      // Per-row checkbox name; {name} is the given + family name (rowLabel in
      // views/persons/person-list-view.ts).
      selectPerson: 'Select {name}',
      // UC-BULK-04a — bulk delete of the selected rows. The count is in the button:
      // colour must never be the only signal (REQ-UX-17), and the scope is what
      // separates this action from deleting one record.
      delete: 'Delete selected ({count})',
      deleteConfirm: {
        title: 'Delete {count} selected persons?',
        // The same second sentence as the five single-record deletes, and without the
        // hedge: "HERE" was only ever true while the toast offered an undo. Without one
        // the word implies the action can be undone SOMEWHERE ELSE, which it cannot —
        // exactly the contradiction UC-INF-24 filed.
        body: 'You are about to delete {count} persons. This action cannot be undone.',
        warning:
          'The deletion propagates to DeletedEntities and subscribers. Duties and group ' +
          'memberships that reference these persons may be left with dangling references.',
        // {keyword} is interpolated from DELETE_KEYWORD in
        // views/persons/person-list-view.ts and is DELIBERATELY untranslated (D7): a fixed
        // token rather than prose, so switching language cannot strand a user mid-action.
        // The word therefore lives in one place only — not in this catalog.
        label: 'Type {keyword} to confirm',
        helper:
          'Type {keyword} exactly (case-sensitive) to enable the delete. The word is the ' +
          'same in every language.',
        confirm: 'Delete',
        cancel: 'Cancel',
        // ⚠ Must NOT claim all {count} persons were deleted. DELETE answers 202 Accepted
        // and a batch delete carries no per-record outcome — all we know is that the
        // request was accepted. The reloaded list is the evidence, and the second
        // sentence points at it instead of asserting a result we were never given.
        accepted: 'The deletion of {count} persons was accepted. The list has been reloaded.',
      },
      // UC-BULK-04b — add the selected persons to a group.
      //
      // ⚠ NONE OF THIS COPY MAY CLAIM THE PERSONS CHANGE. The action is ONE
      // PUT /groups extending the group's member list; no person record is written
      // (see onAddToGroupConfirm in views/persons/person-list-view.ts). That is why the
      // group is the subject of every sentence and why the list is not reloaded after.
      addToGroup: {
        // The count is in the button for the same reason as in `delete` above
        // (REQ-UX-17): the scope is what separates this from one single membership.
        trigger: 'Add to group ({count})',
        title: 'Add {count} persons to a group',
        body:
          "The selected persons are added to the group's member list. The person records " +
          'are not changed, and the list of persons is unaffected.',
        group: 'Group',
        // REQ-VAL-02 — the reference is chosen from the list, never free-typed.
        groupHelper: 'Choose the group from the list. References are never free-typed.',
        groupPlaceholder: 'Search groups',
        confirm: 'Add',
        cancel: 'Cancel',
        // {count} is the number ACTUALLY added and {group} is the name from the record
        // the server returned — never the picker's label, which may come from a page
        // fetch that has since gone stale.
        added:
          "{count} persons were added to {group}. It was the group's member list that was " +
          'extended — the person records were not changed.',
        // Same thing when some of the selection were already members: they are left out
        // of {count} and reported as {skipped} rather than quietly swallowed.
        addedSomeSkipped:
          '{count} persons were added to {group}. {skipped} were already members and were ' +
          "left untouched. It was the group's member list that was extended — the person " +
          'records were not changed.',
        // Everyone selected was already a member: nothing was sent, so nothing is
        // claimed. Shown as a quiet notice in the dialog, not as an error.
        alreadyMembers: 'Every selected person is already a member of {group}. Nothing was sent.',
      },
    },
    columns: {
      familyName: 'Family name',
      givenName: 'Given name',
      civicNo: 'Civic no',
      eppn: 'EPPN',
    },
    search: {
      label: 'Search',
      placeholder: 'Search by name, personnummer or EPPN',
      helper: 'Searches the server by name, personnummer or EPPN',
    },
    badges: {
      protected: 'Protected identity',
      student: 'Student',
    },
    // securityMarking enum VALUES stay exact Swedish literals (REQ-UX-13); only
    // these labels are localised.
    securityMarking: {
      Ingen: 'None',
      Sekretessmarkering: 'Confidentiality marking',
      'Skyddad folkbokföring': 'Protected registration',
    },
    // email.type enum labels (values stay exact literals).
    emailType: {
      Privat: 'Private',
      'Skola elev': 'School (student)',
      'Skola personal': 'School (staff)',
      'Arbete övrigt': 'Work (other)',
    },
    // SchoolTypesEnum labels (REQ-UX-13): the KEYS/VALUES stay the exact contract
    // literals; only these labels are localised.
    schoolType: {
      FS: 'Preschool',
      FKLASS: 'Preschool class',
      FTH: 'After-school centre',
      OPPFTH: 'Open after-school activities',
      GR: 'Compulsory school',
      GRS: 'Adapted compulsory school',
      TR: 'Training school',
      SP: 'Special needs school',
      SAM: 'Sami school',
      GY: 'Upper secondary school',
      GYS: 'Adapted upper secondary school',
      VUX: 'Municipal adult education',
      VUXSFI: 'Adult education in Swedish for immigrants',
      VUXGR: 'Adult education at compulsory level',
      VUXGY: 'Adult education at upper secondary level',
      VUXSARGR: 'Adapted adult education at compulsory level',
      VUXSARTR: 'Adapted adult education as training school',
      VUXSARGY: 'Adapted adult education at upper secondary level',
      SFI: 'Swedish for immigrants',
      SARVUX: 'Special adult education',
      SARVUXGR: 'Special adult education at compulsory level',
      SARVUXGY: 'Special adult education at upper secondary level',
      KU: 'Supplementary education',
      YH: 'Higher vocational education',
      FHS: 'Folk high school',
      STF: 'Study association',
      KKU: 'Art and culture education',
      HS: 'Higher education',
      ABU: 'Labour market training',
      AU: 'Other education',
    },
    createForm: {
      title: 'New person',
      breadcrumb: 'New person',
      givenName: 'Given name',
      givenNamePlaceholder: 'Anna',
      middleName: 'Middle name',
      familyName: 'Family name',
      familyNamePlaceholder: 'Andersson',
      eppn: {
        label: 'EPPN (eduPersonPrincipalName)',
        // Renders as anna@skola.se: `@` MUST stay escaped as {'@'} because a bare @ is
        // vue-i18n's link prefix, and the production compiler throws on it, blanking the
        // whole view (see tests/i18nMessageSyntax.spec.ts).
        placeholder: "anna{'@'}skola.se",
      },
      civicNo: {
        legend: 'Personnummer',
        value: 'Number',
        valuePlaceholder: 'YYYYMMDD-NNNN',
        nationality: 'Nationality',
        nationalityHelper: 'ISO 3166-1 alpha-2 (e.g. SE)',
      },
      emails: {
        legend: 'Email addresses',
        valueLabel: 'Email address',
        // Renders as anna@example.com: `@` MUST stay escaped as {'@'} because a bare @
        // is vue-i18n's link prefix, and the production compiler throws on it, blanking
        // the whole view (see tests/i18nMessageSyntax.spec.ts).
        valuePlaceholder: "anna{'@'}example.com",
        typeLabel: 'Type',
        typePlaceholder: 'Select type',
        add: 'Add email address',
        removeLabel: 'Remove email address',
      },
      enrolments: {
        legend: 'Enrolments',
        enroledAt: 'School unit',
        enroledAtPlaceholder: 'Select school unit',
        schoolType: 'School type',
        schoolTypePlaceholder: 'Select school type',
        schoolYear: 'School year',
        schoolYearPlaceholder: '1–10',
        educationCode: 'Education code',
        add: 'Add enrolment',
        removeLabel: 'Remove enrolment',
        errors: {
          enroledAtRequired: 'School unit is required.',
          schoolTypeRequired: 'School type is required.',
          schoolYearRange: 'School year must be an integer between 1 and 10.',
          schoolYearRequiredForGR: 'School year is required for the selected school type.',
          educationCodeRequiredForGY: 'Education code is required for the selected school type.',
        },
      },
      // UC-X-06. The fieldset LEGEND and the checkbox LABEL are read from
      // `persons.detail.externalIdentifiers` instead of being spelled again — see the
      // note on the edit form's copy of this block.
      externalIdentifiers: {
        contextLabel: 'Context',
        contextPlaceholder: 'AD',
        valueLabel: 'Identifier',
        valuePlaceholder: 'CN=anna,OU=students',
        add: 'Add external identifier',
        removeLabel: 'Remove external identifier',
        errors: {
          // The UI holding a line the VALIDATOR does not: person.schema.json requires the
          // keys to be present but puts no `minLength` on either string, so a
          // blank-but-present triplet is accepted 201 and stores junk.
          contextRequired: 'Context is required.',
          valueRequired: 'Identifier is required.',
        },
      },
      securityMarkingLabel: 'Security marking',
      advanced: 'Advanced',
      id: 'Id',
      idHelper: 'Generated automatically (UUID). Edit only if you know what you are doing.',
      created: 'The person was registered',
      errors: {
        givenNameRequired: 'Given name is required.',
        familyNameRequired: 'Family name is required.',
        // ONE EPPN per person: the old "at least one" no longer describes the
        // rule, and there is no second entry left to collide with.
        eppnRequired: 'EPPN is required.',
        eppnFormat:
          "EPPN must be of the form name{'@'}domain.tld and may only contain letters, digits and . _ & = -",
        eppnLength: 'EPPN must be at most {max} characters.',
        civicNoRequired: 'Personnummer is required.',
        civicNoFormat: 'Personnummer may only contain digits, "-" and "TF".',
        nationalityFormat: 'Nationality must be an ISO 3166-1 alpha-2 code (two letters).',
        civicNoWarning: 'Check the personnummer — invalid format or check digit',
        emailValueRequired: 'Email address is required.',
        emailFormat: 'Invalid email address.',
        emailTypeRequired: 'Type is required.',
        idFormat: 'Id must be a valid UUID (v4).',
      },
    },
    editForm: {
      title: 'Edit person',
      breadcrumb: 'Edit',
      givenName: 'Given name',
      givenNamePlaceholder: 'Anna',
      middleName: 'Middle name',
      familyName: 'Family name',
      familyNamePlaceholder: 'Andersson',
      eppn: {
        label: 'EPPN (eduPersonPrincipalName)',
        // Renders as anna@skola.se: `@` MUST stay escaped as {'@'} because a bare @ is
        // vue-i18n's link prefix, and the production compiler throws on it, blanking the
        // whole view (see tests/i18nMessageSyntax.spec.ts).
        placeholder: "anna{'@'}skola.se",
        // PRESERVATION RULE (PersonEditView): the record holds more EPPNs than the
        // single input shows, and they are kept on save. Plain {count} rather than
        // vue-i18n pluralisation, matching the house style for counted copy
        // (persons.import.preview.summary.*).
        preservedNotice:
          'This person has {count} additional EPPN(s) in the database. They are kept ' +
          'unchanged when you save.',
      },
      civicNo: {
        legend: 'Personnummer',
        // Replace-flow copy (POLICY): the raw personnummer is never prefilled.
        change: 'Change personnummer',
        newValue: 'New personnummer',
        valuePlaceholder: 'YYYYMMDD-NNNN',
        cancelChange: 'Cancel change',
        nationality: 'Nationality',
        nationalityHelper: 'ISO 3166-1 alpha-2 (e.g. SE)',
      },
      emails: {
        legend: 'Email addresses',
        valueLabel: 'Email address',
        // Renders as anna@example.com: `@` MUST stay escaped as {'@'} because a bare @
        // is vue-i18n's link prefix, and the production compiler throws on it, blanking
        // the whole view (see tests/i18nMessageSyntax.spec.ts).
        valuePlaceholder: "anna{'@'}example.com",
        typeLabel: 'Type',
        typePlaceholder: 'Select type',
        add: 'Add email address',
        removeLabel: 'Remove email address',
      },
      enrolments: {
        legend: 'Enrolments',
        enroledAt: 'School unit',
        enroledAtPlaceholder: 'Select school unit',
        schoolType: 'School type',
        schoolTypePlaceholder: 'Select school type',
        schoolYear: 'School year',
        schoolYearPlaceholder: '1–10',
        educationCode: 'Education code',
        cancelledLabel: 'Mark enrolment as cancelled',
        cancelledHint: 'Cancelled',
        // Soft, non-blocking: a person is a student OR staff. Client-side check only.
        dutyConflict:
          'This person has a duty. A person should not have both a duty and an active enrolment.',
        add: 'Add enrolment',
        removeLabel: 'Remove enrolment',
        removeHint:
          'Removes the enrolment from the person entirely. If the enrolment has ended or ' +
          'no longer applies, keep it and mark it as cancelled instead, so the history is kept.',
        errors: {
          enroledAtRequired: 'School unit is required.',
          schoolTypeRequired: 'School type is required.',
          schoolYearRange: 'School year must be an integer between 1 and 10.',
          schoolYearRequiredForGR: 'School year is required for the selected school type.',
          educationCodeRequiredForGY: 'Education code is required for the selected school type.',
        },
      },
      // UC-X-06. The fieldset LEGEND and the checkbox LABEL are deliberately NOT spelled
      // again here — the view reads them from `persons.detail.externalIdentifiers`, which
      // already names this collection and already words the globallyUnique flag for the
      // read-only surface. Two spellings of one concept on two screens is how a rename
      // half-lands. Only the strings a read-only view has no use for live here.
      externalIdentifiers: {
        contextLabel: 'Context',
        contextPlaceholder: 'AD',
        valueLabel: 'Identifier',
        valuePlaceholder: 'CN=anna,OU=students',
        add: 'Add external identifier',
        removeLabel: 'Remove external identifier',
        errors: {
          // These two are the UI holding a line the VALIDATOR does not: person.schema.json
          // requires the keys to be present but puts no `minLength` on either string, so a
          // blank-but-present triplet is accepted 201 and stores junk.
          contextRequired: 'Context is required.',
          valueRequired: 'Identifier is required.',
        },
      },
      securityMarkingLabel: 'Security marking',
      metadata: 'Metadata',
      id: 'Id',
      updated: 'The person was updated',
      errors: {
        givenNameRequired: 'Given name is required.',
        familyNameRequired: 'Family name is required.',
        // ONE EPPN per person: the old "at least one" no longer describes the
        // rule, and there is no second entry left to collide with.
        eppnRequired: 'EPPN is required.',
        eppnFormat:
          "EPPN must be of the form name{'@'}domain.tld and may only contain letters, digits and . _ & = -",
        eppnLength: 'EPPN must be at most {max} characters.',
        civicNoRequired: 'Personnummer is required.',
        civicNoFormat: 'Personnummer may only contain digits, "-" and "TF".',
        nationalityFormat: 'Nationality must be an ISO 3166-1 alpha-2 code (two letters).',
        civicNoWarning: 'Check the personnummer — invalid format or check digit',
        emailValueRequired: 'Email address is required.',
        emailFormat: 'Invalid email address.',
        emailTypeRequired: 'Type is required.',
      },
    },
    leaveConfirm: {
      title: 'Leave without saving?',
      body: 'You have unsaved changes. If you leave this page they will be lost.',
      confirm: 'Leave',
      cancel: 'Stay',
    },
    // UC-PER-07 — bulk import.
    import: {
      title: 'Import persons',
      breadcrumb: 'Import',
      link: 'Import',
      intro:
        'Import many persons from a CSV file: download the template, fill it in, ' +
        'upload it, map columns, run a validation and import in chunks.',
      assumption: 'CSV only. Export to CSV from your student information system.',
      template: {
        heading: '1. Download the template',
        description:
          'The template holds the header row and two example rows. Exactly one EPPN per ' +
          'person — a semicolon (;) in the EPPN cell makes the row an error.',
        download: 'Download CSV template',
      },
      upload: {
        heading: '2. Upload CSV file',
        label: 'Choose CSV file',
        selected: 'Selected file: {name}',
        parseError: 'The file could not be read as CSV.',
        empty: 'The file contains no data rows.',
      },
      mapping: {
        heading: '3. Map columns',
        description: 'Columns are mapped automatically when the headers match the template.',
        none: '—',
        required: 'Required',
        missingRequired: 'Map the required columns first: {fields}',
        validate: 'Run validation',
        fields: {
          givenName: 'Given name',
          middleName: 'Middle name',
          familyName: 'Family name',
          civicNo: 'Personnummer',
          nationality: 'Nationality',
          eduPersonPrincipalNames: 'EPPN',
          email: 'Email address',
          emailType: 'Email type',
          securityMarking: 'Security marking',
        },
      },
      preview: {
        heading: '4. Preview & validate',
        summary: {
          valid: 'Valid: {count}',
          warnings: 'Warnings: {count}',
          errors: 'Errors: {count}',
        },
        columns: {
          row: 'Row',
          name: 'Name',
          civicNo: 'Personnummer',
        },
      },
      status: {
        valid: 'Valid',
        warning: 'Warning',
        error: 'Error',
        imported: 'Imported',
        failed: 'Failed',
      },
      rowErrors: {
        givenNameRequired: 'Given name is required.',
        familyNameRequired: 'Family name is required.',
        eppnRequired: 'EPPN is required.',
        // Replaces the old eppnDuplicateInRow: with ONE EPPN per cell there is no
        // within-row pair to compare, so a ';' is REJECTED instead of split — the
        // first value is never silently kept (see EPPN_SEPARATOR in
        // src/utils/personImport.ts).
        eppnSingleOnly: 'Only one EPPN is allowed. Remove the semicolon (;) and any extra values.',
        eppnDuplicateInFile: 'EPPN is already used on an earlier row.',
        eppnLength: 'EPPN must be at most {max} characters.',
        eppnFormat:
          "EPPN must be of the form name{'@'}domain.tld and may only contain letters, digits and . _ & = -",
        civicNoRequired: 'Personnummer is required.',
        civicNoFormat: 'Personnummer may only contain digits, "-" and "TF".',
        nationalityFormat: 'Nationality must be an ISO 3166-1 alpha-2 code (two letters).',
        emailFormat: 'Invalid email address.',
        emailTypeRequired: 'Email type is required when an email is given.',
        emailTypeInvalid: 'Invalid email type.',
        securityMarkingInvalid: 'Invalid security marking.',
      },
      rowWarnings: {
        civicNo: 'Check the personnummer — invalid format or check digit.',
      },
      run: {
        heading: '5. Import',
        chunkSizeLabel: 'Persons per chunk',
        chunkSizeHelper: 'Between 10 and 500. Large imports are sent in chunks.',
        start: 'Import {count} persons',
        blockedByErrors: 'Fix all errors before importing.',
        progress: 'Sending chunk {current} of {total}…',
      },
      done: {
        heading: 'Import complete',
        summary: 'Created: {created} · Failed: {failed}',
        allImported: 'All persons were imported.',
        someFailed:
          'Some chunks failed. Fix the cause and resubmit the failed rows — the same ids ' +
          'are reused (safe retry).',
        resubmit: 'Resubmit failed rows',
        backToList: 'To persons',
      },
    },
    detail: {
      title: 'Person',
      breadcrumb: 'Person',
      notFound: 'The person could not be loaded',
      back: 'Back to persons',
      edit: 'Edit',
      delete: 'Delete',
      deleteConfirm: {
        title: 'Delete person?',
        body: 'You are about to delete {name}. This action cannot be undone.',
        warning:
          'The deletion is propagated to deleted entities and subscribers. Duties and ' +
          'group memberships that reference this person may be left with dangling references.',
        label: 'Type {name} to confirm',
        helper: "Type the person's full name exactly (case-sensitive) to enable deletion.",
        confirm: 'Delete',
        cancel: 'Cancel',
        deleted: 'The person was deleted',
      },
      securityMarking: {
        notice: 'Protected identity',
        body: 'This person has the security marking {marking}. The personnummer is always shown masked.',
      },
      civicNo: {
        title: 'Personnummer',
        reveal: 'Reveal',
        nationality: 'Nationality: {nationality}',
      },
      eppn: {
        title: 'EPPN',
        empty: 'No EPPN',
      },
      emails: {
        title: 'Email addresses',
        empty: 'No email addresses',
        // See the sv-SE catalog for WHY this key is not under `persons.emailType`.
        typeUnknown: 'Unknown type',
      },
      enrolments: {
        title: 'Enrolments',
        empty: 'No enrolments',
        schoolYear: 'Year {year}',
        cancelled: 'Cancelled',
        // D27 — the enrichment that names these rows (UC-INF-48, POST
        // /organisations/lookup). `missing` marks a single row whose school unit the
        // lookup was asked about but did not return (the record is gone); `lookupFailed`
        // is the quiet notice when the call itself failed and therefore says nothing about
        // any individual row. PLURAL, unlike the group screen's counterpart: one call here
        // names every row.
        missing: 'School unit not found',
        lookupFailed: 'The school unit names could not be loaded. They may show as ids.',
        // UC-PER-08: quiet per-row action to cancel a non-cancelled enrolment.
        cancel: 'Cancel enrolment',
        cancelConfirm: {
          title: 'Cancel enrolment?',
          body:
            'You are about to cancel the enrolment at {name}. The student will no longer ' +
            'be provisioned under that school unit for the digital national tests (DNP).',
          confirm: 'Cancel enrolment',
          // Distinct from the destructive confirm to avoid two "Cancel" buttons.
          cancel: 'Keep',
          cancelled: 'The enrolment was cancelled',
        },
        // Tooltips that spell out the difference between the two row actions.
        cancelHint: 'The enrolment stays on the person, marked as cancelled.',
        delete: 'Delete enrolment',
        deleteHint: 'The enrolment is removed from the person entirely.',
        deleteConfirm: {
          title: 'Delete enrolment?',
          body:
            'You are about to delete the enrolment at {name} from the person entirely. It ' +
            'will not remain as cancelled and will no longer show on the person.',
          difference:
            'Has the enrolment merely ended? Choose Cancel enrolment instead, so it stays ' +
            'on the record marked as cancelled.',
          confirm: 'Delete enrolment',
          cancel: 'Keep',
          deleted: 'The enrolment was deleted',
        },
      },
      externalIdentifiers: {
        title: 'External identifiers',
        empty: 'No external identifiers',
        globallyUnique: 'Globally unique',
        notGloballyUnique: 'Not globally unique',
      },
    },
  },
  groups: {
    title: 'Groups',
    // Soft, non-blocking, shared by the create and edit forms: Skolverket's open data lists
    // the school types of the chosen school unit, and the group's is not one of them.
    schoolTypeMismatch:
      'According to Skolverket, this school unit does not have the school type {schoolType}. ' +
      'It has: {schoolTypes}.',
    schoolTypesOfUnit: 'According to Skolverket, this school unit has: {schoolTypes}.',
    // Soft, non-blocking, shared by the create form and the members editor.
    membersNotEnrolled:
      'This group has the school type {schoolType}, but these persons have no enrolment in it: {persons}.',
    empty: 'No groups yet',
    emptyDescription: 'Create the first group to get started.',
    create: 'New group',
    loadMore: 'Load more',
    loadedCount: 'Showing {count} rows',
    // Sort scope (UC-INF-09 / D1) — same wording as the text filter's helper,
    // 'Filters loaded rows'.
    sortScope: 'Sorts loaded rows',
    columns: {
      displayName: 'Name',
      groupType: 'Group type',
      members: 'Members',
      modified: 'Modified',
    },
    // GroupTypesEnum labels (REQ-UX-13): the KEYS/VALUES stay the exact contract
    // literals; only these labels are localised.
    groupType: {
      Undervisning: 'Teaching group',
      Klass: 'Class',
      Mentor: 'Mentor group',
      Provgrupp: 'Test group',
      Schema: 'Schedule group',
      Avdelning: 'Department',
      Personalgrupp: 'Staff group',
      Övrigt: 'Other',
    },
    filters: {
      groupType: 'Group type',
      allTypes: 'All group types',
      text: 'Filter',
      textPlaceholder: 'Name',
      textHelper: 'Filters loaded rows',
      clear: 'Clear filters',
    },
    detail: {
      notFound: 'The group could not be loaded',
      back: 'Back to groups',
      edit: 'Edit',
      delete: 'Delete',
      organisation: 'School unit',
      // D27 — the organisation chip's enrichment (UC-INF-48, POST /organisations/lookup).
      // `organisationMissing` marks a reference the lookup was asked about but did not
      // return (the record is gone); `organisationLookupFailed` is the quiet notice when
      // the call itself failed. The same split as `members` below, and the same wording as
      // `duties.missingOrganisation` — a school unit is called the same thing on every
      // screen. The notice says "may show as an id", not "shows as an id": the reference
      // can still carry an embedded displayName, in which case the name stays.
      organisationMissing: 'School unit not found',
      organisationLookupFailed: 'The school unit name could not be loaded. It may show as an id.',
      metadata: 'Metadata',
      id: 'Id',
      created: 'Created',
      modified: 'Modified',
      members: {
        title: 'Members ({count})',
        empty: 'No members',
        // UC-GRP-03 — manage members inline in the memberships section.
        manage: 'Manage members',
        add: 'Add member',
        addPlaceholder: 'Search person',
        removeLabel: 'Remove {name}',
        duplicate: 'The person is already a member',
        save: 'Save members',
        cancel: 'Cancel',
        saved: 'The members were updated',
        // UC-GRP-06 — the member lookup (POST /persons/lookup) is enrichment:
        // `missing` marks a member whose person could not be retrieved (the lookup
        // omits ids it cannot find), `lookupFailed` is the quiet notice when the
        // whole lookup failed — the page still works.
        missing: 'Person not found',
        lookupFailed: 'Member details could not be loaded. The names below may be incomplete.',
        // UC-INF-80 — a membership that names NO person at all. A DIFFERENT claim from
        // `missing` above: `missing` means "we asked the lookup about a person and got
        // nothing back", this means "the record names no person".
        // src/main/resources/schema/group-membership.schema.json has no `required` array,
        // so `{}` is a contract-valid membership. The row shows an em dash for the name —
        // the same choice `personCell` in src/views/duties/duty-list-view.ts makes for a
        // duty with no holder — and this string says which of the two states it is.
        noPerson: 'No person given',
      },
    },
    createForm: {
      title: 'New group',
      breadcrumb: 'New group',
      displayName: 'Name',
      displayNamePlaceholder: 'Klass 7A',
      groupType: 'Group type',
      groupTypePlaceholder: 'Select a group type',
      schoolType: 'School type',
      // UC-INF-27: the school type is REQUIRED. The requirement lives in
      // src/main/resources/schema/group.schema.json — the file the gateway validates
      // against — while the ingest OpenAPI still says optional (correction C9). No empty
      // placeholder and no clear button: the empty state is no longer something that can
      // be saved.
      // UC-INF-31: the helper used to state the SYMPTOM ("rejected by the API"), which
      // read as an API quirk to apologise for. It now states the REASON (D5): the field is
      // required for DNP provisioning to Skolverket. Same text on the edit form.
      schoolTypeHelper:
        'Required for DNP provisioning to Skolverket. A group without a school type cannot be saved.',
      schoolTypePlaceholder: 'Select a school type',
      organisation: 'School unit',
      organisationPlaceholder: 'Search school unit',
      advanced: 'Advanced',
      id: 'Id',
      idHelper: 'Generated automatically (UUID). Edit only if you know what you are doing.',
      created: 'The group was created',
      errors: {
        displayNameRequired: 'Name is required.',
        groupTypeRequired: 'Group type is required.',
        schoolTypeRequired: 'School type is required.',
        organisationRequired: 'School unit is required.',
        idFormat: 'Id must be a valid UUID (v4).',
      },
    },
    editForm: {
      title: 'Edit group',
      breadcrumb: 'Edit',
      displayName: 'Name',
      displayNamePlaceholder: 'Klass 7A',
      groupType: 'Group type',
      groupTypePlaceholder: 'Select a group type',
      schoolType: 'School type',
      // UC-INF-27: same requirement as the create form (group.schema.json, C9). A group
      // loaded WITHOUT a school type opens invalid and cannot be saved until one is
      // chosen — the gateway would reject that PUT anyway, so the form says so up front.
      // UC-INF-31: verbatim the create form's helper — the reason, not the symptom.
      schoolTypeHelper:
        'Required for DNP provisioning to Skolverket. A group without a school type cannot be saved.',
      schoolTypePlaceholder: 'Select a school type',
      organisation: 'School unit',
      organisationPlaceholder: 'Search school unit',
      // UC-INF-31 — the form-level notice for a group that WAS LOADED without a school
      // type. It differs from the field's "School type is required." on three counts, all
      // needed: it says the gap came with the RECORD (not that the user emptied the
      // field), it says WHY the field is required (D5: DNP provisioning, not "the API
      // rejects it"), and it says the record must be completed before it can be saved.
      //
      // The second half of the first clause ("or by another system") is deliberate: the
      // record may have been written by another client AFTER the requirement landed, and
      // the notice must not claim what it cannot know. (This used to cite
      // `activities.editForm.parentActivityUnresolved` as the precedent for that stance;
      // that key is gone — its whole subject, an ambiguous parentActivity, no longer
      // exists — so the principle is stated here on its own rather than borrowed.)
      legacyIncomplete:
        'This group had no school type when it was loaded — it was created before the ' +
        'field became mandatory, or by another system. A school type is required for DNP ' +
        'provisioning to Skolverket, so you must choose one before the group can be saved.',
      updated: 'The group was updated',
      errors: {
        displayNameRequired: 'Name is required.',
        groupTypeRequired: 'Group type is required.',
        schoolTypeRequired: 'School type is required.',
        organisationRequired: 'School unit is required.',
      },
    },
    deleteConfirm: {
      title: 'Delete the group?',
      body: 'You are about to delete {name}. This action cannot be undone.',
      warning:
        'The deletion propagates to DeletedEntities and subscribers. Activities that ' +
        'reference this group may be left with dangling references.',
      label: 'Type {name} to confirm',
      helper: 'Type the group name exactly (case-sensitive) to enable deletion.',
      confirm: 'Delete',
      cancel: 'Cancel',
      deleted: 'The group was deleted',
    },
    leaveConfirm: {
      title: 'Leave without saving?',
      body: 'You have unsaved changes. If you leave this page they will be lost.',
      confirm: 'Leave',
      cancel: 'Stay',
    },
  },
  duties: {
    title: 'Duties',
    empty: 'No duties yet',
    emptyDescription: 'Create the first duty to get started.',
    create: 'New duty',
    loadMore: 'Load more',
    loadedCount: 'Showing {count} rows',
    // Sort scope (UC-INF-09 / D1) — same wording as the text filter's helper,
    // 'Filters loaded rows'.
    sortScope: 'Sorts loaded rows',
    columns: {
      person: 'Person',
      dutyAt: 'School unit',
      dutyRole: 'Role',
      modified: 'Modified',
    },
    // DutyRoleEnum labels (REQ-UX-13): the KEYS/VALUES stay the exact contract
    // literals (they are Swedish); only these labels are localised.
    dutyRole: {
      Rektor: 'Principal',
      Lärare: 'Teacher',
      Förskollärare: 'Preschool teacher',
      Barnskötare: 'Childminder',
      Bibliotekarie: 'Librarian',
      Lärarassistent: 'Teaching assistant',
      Fritidspedagog: 'After-school educator',
      'Annan personal': 'Other staff',
      'Studie- och yrkesvägledare': 'Study and careers counsellor',
      Förstelärare: 'Lead teacher',
      Kurator: 'School counsellor',
      Skolsköterska: 'School nurse',
      Skolläkare: 'School doctor',
      Skolpsykolog: 'School psychologist',
      'Speciallärare/specialpedagog': 'Special needs teacher',
      Skoladministratör: 'School administrator',
      'Övrig arbetsledning': 'Other management',
      'Övrig pedagogisk personal': 'Other teaching staff',
      Förskolechef: 'Preschool manager',
    },
    filters: {
      dutyRole: 'Role',
      allRoles: 'All roles',
      text: 'Filter',
      textPlaceholder: 'Person or school unit',
      textHelper: 'Filters loaded rows',
      clear: 'Clear filters',
    },
    // A reference the lookup was asked about but did not return (the record is
    // deleted) — marked so a dangling reference never passes for an ordinary row.
    // `unresolved` is the list's variant (a table cell holds text only); the two
    // `missing*` keys are the detail page's own markers beside the link.
    unresolved: '{value} (not found)',
    // Quiet placeholder while the lookup could still turn an id into a name. Shown
    // INSTEAD of the id: a UUID means nothing to the reader and is indistinguishable
    // from `unresolved` above, which means the name never resolved at all.
    resolving: 'Loading…',
    missingPerson: 'Person not found',
    missingOrganisation: 'School unit not found',
    noPerson: 'No person',
    // Quiet notice when the lookup (POST /persons|organisations/lookup) failed: the
    // rows still render, but the names may be ids.
    lookupFailed: 'The names could not be loaded. Person and school unit may show as ids.',
    // Soft, non-blocking, shared by the create and edit forms (see
    // persons.editForm.enrolments.dutyConflict for the opposite direction).
    personEnrolled:
      'This person has an active enrolment. A person should not have both an enrolment and a duty.',
    detail: {
      notFound: 'The duty could not be loaded',
      back: 'Back to duties',
      // UC-DUT-03 — the screen's ONE primary action (REQ-UX-18).
      edit: 'Edit',
      // UC-DUT-04 — a quiet secondary; the destructive weight lives in the dialog.
      delete: 'Delete',
      person: 'Person',
      organisation: 'School unit',
      metadata: 'Metadata',
      id: 'Id',
      created: 'Created',
      modified: 'Modified',
    },
    createForm: {
      title: 'New duty',
      breadcrumb: 'New duty',
      dutyAt: 'School unit',
      dutyAtPlaceholder: 'Search school unit',
      dutyRole: 'Role',
      dutyRolePlaceholder: 'Select a role',
      person: 'Person',
      personPlaceholder: 'Search person',
      // UC-INF-27: `person` is REQUIRED. The requirement lives in
      // src/main/resources/schema/duty.schema.json — the file the gateway validates
      // against — while the ingest OpenAPI omits it (correction C9). The soft "role with
      // no holder" nudge is GONE: it described a record the gateway refuses to create, so
      // it only ushered the user into a 400.
      personHelper: 'Required. A duty without a person is rejected by the API.',
      advanced: 'Advanced',
      id: 'Id',
      idHelper: 'Generated automatically (UUID). Edit only if you know what you are doing.',
      created: 'The duty was created',
      errors: {
        dutyAtRequired: 'School unit is required.',
        dutyRoleRequired: 'Role is required.',
        personRequired: 'Person is required.',
        idFormat: 'Id must be a valid UUID (v4).',
      },
    },
    editForm: {
      title: 'Edit duty',
      breadcrumb: 'Edit',
      dutyAt: 'School unit',
      dutyAtPlaceholder: 'Search school unit',
      dutyRole: 'Role',
      dutyRolePlaceholder: 'Select a role',
      person: 'Person',
      personPlaceholder: 'Search person',
      // UC-INF-27: same requirement as the create form (duty.schema.json, C9). On edit the
      // picker's clear control is now a way to CHANGE the person, not to remove them — a
      // cleared field blocks Save. The cleared-person notice is gone: it described a save
      // state the gateway rejects.
      personHelper: 'Required. A duty without a person is rejected by the API.',
      // UC-INF-31 — the form-level notice for a duty that WAS LOADED without a person.
      // See groups.editForm.legacyIncomplete for the reasoning: it says the gap came with
      // the RECORD, WHY the field is required (D5: DNP provisioning, not "the API rejects
      // it") and that the record must be completed before it can be saved — three things
      // the field's "Person is required." does not say.
      legacyIncomplete:
        'This duty had no person when it was loaded — it was created before the field ' +
        'became mandatory, or by another system. A person is required for DNP provisioning ' +
        'to Skolverket, so you must choose one before the duty can be saved.',
      updated: 'The duty was updated',
      errors: {
        dutyAtRequired: 'School unit is required.',
        dutyRoleRequired: 'Role is required.',
        personRequired: 'Person is required.',
      },
    },
    // UC-DUT-04 — the same typed-confirmation gate as the organisation/person/group
    // deletes (REQ-UX-15), except a duty has NO displayName to type. The gate
    // therefore matches the ROLE LABEL (`{role}`), which is this screen's own title
    // and breadcrumb, derived from the required `dutyRole` with no lookup. The role
    // is not unique, but the gate exists for DELIBERATENESS; IDENTIFYING the record
    // is the body's job.
    deleteConfirm: {
      title: 'Delete the duty?',
      // The body says WHICH duty: person and organisation as displayed on the page
      // (the same fallback order — lookup → embedded name → id), plus the role. Two
      // variants because `person` is optional on a Duty (§5) — a role with no holder
      // is a legal record and must not read as a missing name.
      body: 'You are about to delete {role} for {person} at {organisation}. This action cannot be undone.',
      bodyNoPerson:
        'You are about to delete {role} with no holder at {organisation}. ' +
        'This action cannot be undone.',
      warning:
        'The deletion propagates to DeletedEntities and subscribers. Activities that ' +
        'reference this duty as a teacher may be left with dangling references.',
      label: 'Type {role} to confirm',
      helper: 'Type the role exactly (case-sensitive) to enable deletion.',
      confirm: 'Delete',
      cancel: 'Cancel',
      deleted: 'The duty was deleted',
    },
    leaveConfirm: {
      title: 'Leave without saving?',
      body: 'You have unsaved changes. If you leave this page they will be lost.',
      confirm: 'Leave',
      cancel: 'Stay',
    },
  },
  activities: {
    title: 'Activities',
    empty: 'No activities yet',
    // Dependency order (UC-X-01): an activity needs at least one group and an
    // organisation. The form's pickers name whichever prerequisite is missing.
    emptyDescription: 'An activity needs at least one group and a school unit. Create those first.',
    // UC-ACT-02 — the list's ONE primary action (REQ-UX-18).
    create: 'New activity',
    loadMore: 'Load more',
    loadedCount: 'Showing {count} rows',
    // Sort scope (UC-INF-09 / D1) — same wording as the text filter's helper,
    // 'Filters loaded rows'.
    sortScope: 'Sorts loaded rows',
    columns: {
      displayName: 'Name',
      activityType: 'Type',
      organisation: 'School unit',
      // COUNTS, not names: the list shows how many groups and teachers an activity
      // has. A teacher name costs two SEQUENTIAL lookups (a teacher is a duty → a
      // person), so those names are resolved on the detail page only.
      groups: 'Groups',
      teachers: 'Teachers',
      modified: 'Modified',
    },
    // ActivityTypeEnum labels (REQ-UX-13): the KEYS/VALUES stay the exact contract
    // literals (they are Swedish); only these labels are localised.
    activityType: {
      Undervisning: 'Teaching',
      Elevaktivitet: 'Student activity',
      Provaktivitet: 'Assessment activity',
      Läraraktivitet: 'Teacher activity',
      Övrigt: 'Other',
    },
    filters: {
      organisation: 'School unit',
      allOrganisations: 'All school units',
      text: 'Filter',
      textPlaceholder: 'Name or school unit',
      textHelper: 'Filters loaded rows',
      clear: 'Clear filters',
    },
    // A reference the lookup was asked about but did not return (the record is
    // deleted) — marked so a dangling reference never passes for an ordinary row.
    // `unresolved` is the list's variant (a table cell holds text only); the detail
    // page's own markers live under `detail`.
    unresolved: '{value} (not found)',
    // Quiet placeholder while the lookup could still turn an id into a name. Shown
    // INSTEAD of the id: a UUID means nothing to the reader and is indistinguishable
    // from `unresolved` above, which means the name never resolved at all.
    resolving: 'Loading…',
    // Quiet notice when a lookup (POST /…/lookup) failed: the rows still render, but
    // the names may be ids.
    lookupFailed: 'The names could not be loaded. References may show as ids.',
    // Skolverket's live open-data list of test activities (fetched by the browser), shared
    // by the create and edit forms. The picker fills the Skolverket activity id; the id that
    // is not in the list is a soft warning, never a blocking error.
    skolverket: {
      search: 'Skolverket test activity',
      searchPlaceholder: 'Search by code, e.g. GRGRMAT01_9',
      searchHelper:
        'From Skolverket open data, refreshed at most once a day. Picking one fills in the id below.',
      // The browser's choice of Skolverket environment (localStorage), switched in the shell.
      // PROD is the default. `environment` is the control's aria-label; each option names
      // Skolverket because the trigger shows nothing but the selected option.
      environment: 'Skolverket open-data environment',
      environments: {
        prod: 'Skolverket: production',
        test: 'Skolverket: test',
        dev: 'Skolverket: development',
        custom: 'Skolverket: custom URL',
      },
      // The address the `custom` environment reads from (the field's aria-label), and what is
      // said when the text typed is not a usable one.
      customUrl: 'Custom URL for Skolverket open data',
      customUrlInvalid: 'Enter a full address starting with https:// or http://.',
      unknownId: "This id is not in Skolverket's list of test activities. It is still saved.",
      schoolUnitMismatch:
        'This test activity is for the school type {schoolType}, but according to Skolverket the ' +
        'school unit has: {schoolTypes}.',
      groupsMismatch:
        'This test activity is for the school type {schoolType}, but these groups have another: {groups}.',
    },
    // UC-INF-10 — an activity may not reference a group or a duty belonging to a DIFFERENT
    // organisation than its own (product ruling: "there can not be inter-organisation
    // references"). SHARED between the create and edit forms, unlike the error messages
    // under `createForm`/`editForm`: this is ONE rule whose wording is identical on both
    // screens, so two copies could only drift apart. Same call as `lookupFailed` above.
    //
    // ⚠ The rule is CLIENT-SIDE ONLY. The gateway validates that references EXIST, never
    // that they share an organisation (`validateActivityRelationships`), so none of this
    // copy may imply the server prevents anything.
    orgScope: {
      // Helper text while the group/teacher picker is locked. Names the field, because
      // Organisation sits BELOW Groups in the form — the user has to jump ahead to it.
      pickOrganisationFirst: 'Choose a school unit first. Groups and teachers come from it.',
      // Lead sentence when an organisation change emptied the lists. States WHAT happened
      // and WHY, without claiming anything went wrong.
      cleared:
        'The school unit changed. An activity can only reference groups and duties in ' +
        'its own school unit, so the previous picks were removed.',
      // One line per list that was ACTUALLY emptied — never both when only one had rows.
      clearedGroups: 'The selected groups were removed. Pick at least one in the new school unit.',
      clearedTeachers: 'The selected teachers were removed. Add them again if they still apply.',
    },
    detail: {
      notFound: 'The activity could not be loaded',
      back: 'Back to activities',
      // UC-ACT-04 — this screen's ONE primary action (REQ-UX-18).
      edit: 'Edit',
      // UC-ACT-05 — a quiet secondary; the destructive weight lives in the dialog.
      delete: 'Delete',
      organisation: 'School unit',
      missingOrganisation: 'School unit not found',
      // ⚠ THE HEADING WAS 'Parent activity' AND THAT WAS WRONG. `parentActivity` is no
      // hierarchy: the id comes from Skolverket and is defined in an external system, so
      // an activity here never has a parent activity here. The heading now says what the
      // value IS. The wire field's name is unchanged (REQ-API-00).
      parentActivity: 'Skolverket activity id',
      // The caption under the id. ALWAYS shown, not only sometimes: this system can never
      // resolve the value, so a note that appeared conditionally would imply the other
      // times were a successful lookup. It says where the id comes from and that it is
      // not looked up here — the reader must not expect the page to fetch more about it.
      parentActivityExternal:
        'The id is issued by Skolverket and describes an activity in the Skolverket ' +
        'system. The code beside it, when shown, comes from Skolverket open data.',
      groups: {
        title: 'Groups ({count})',
        // A READ-path state. Since D33 the gateway refuses to WRITE an activity without
        // groups (src/main/resources/schema/activity.schema.json carries `minItems: 1`),
        // but a record stored before that, or by another client, may still read back
        // with none, so the detail page names the state plainly rather than as an error.
        empty: 'No groups',
        missing: 'Group not found',
      },
      teachers: {
        title: 'Teachers ({count})',
        empty: 'No teachers',
        // The last step of the teacher name precedence: with the duty unresolved there
        // is no human name at all. The chip says so in words — the id is a DUTY's id
        // and would be a bare UUID where a person's name is expected (the id is still
        // in the link).
        unknown: 'Unknown teacher',
        // Three distinct answers to why a teacher name is unavailable — a dangling
        // duty reference, a duty with no holder (a legal record) and a deleted person
        // are not the same claim.
        missingDuty: 'Duty not found',
        noPerson: 'No holder',
        missingPerson: 'Person not found',
      },
      metadata: 'Metadata',
      id: 'Id',
      created: 'Created',
      modified: 'Modified',
    },
    createForm: {
      title: 'New activity',
      breadcrumb: 'New activity',
      displayName: 'Name',
      displayNamePlaceholder: 'E.g. Mathematics 7A',
      // The multi-reference editor (the UC-GRP-03 shape): the picker adds ONE group
      // at a time and the rows below it are what gets sent.
      groups: 'Groups',
      groupsPlaceholder: 'Search for a group',
      // D33 — at least one group is REQUIRED (supersedes D26, under which an empty list
      // only warned). The helper states the rule because the code enforces it:
      // `errors.groupsRequired` below gates Save, and the gateway rejects `groups: []`
      // since `src/main/resources/schema/activity.schema.json` carries `minItems: 1`.
      // D34 — and only `Undervisning` groups may be linked: the picker is scoped to that
      // type server-side (`ACTIVITY_GROUP_TYPE` in the view), so the helper says why the
      // dropdown holds nothing else.
      groupsHelper:
        'Only teaching groups (Undervisning) can be linked. At least one group is required. Add groups one at a time.',
      groupsDuplicate: 'That group is already added.',
      groupsRemoveLabel: 'Remove {name}',
      organisation: 'School unit',
      organisationPlaceholder: 'Search for a school unit',
      activityType: 'Type',
      activityTypePlaceholder: 'Choose a type',
      // UC-INF-27: the type is REQUIRED. The requirement lives in
      // src/main/resources/schema/activity.schema.json — the file the gateway validates
      // against — while the ingest OpenAPI says optional (correction C9). The clear button
      // is gone: an empty field is no longer a saveable state.
      activityTypeHelper: 'Required. An activity without a type is rejected by the API.',
      // A teacher is a reference to a DUTY, not to a person (`teachers` is
      // DutyAssignment[]). The helper says so, because the picker's rows are named
      // after the duty's holder.
      teachers: 'Teachers',
      teachersPlaceholder: 'Search for a duty',
      teachersHelper: 'Optional. A teacher is a duty, not a person.',
      teachersDuplicate: 'That duty is already added.',
      teachersRemoveLabel: 'Remove {name}',
      // ⚠ THE COPY DESCRIBED TWO MEANINGS AND TWO INPUT PATHS. That was wrong.
      // `parentActivity` comes from Skolverket and is an id defined in an EXTERNAL
      // system — it never points at an activity in this one. So there is no picker, no
      // "Choose an activity instead", no reveal button and no "external" qualifier
      // separating one path from another: one field, one piece of copy.
      //
      // The field is REQUIRED (src/main/resources/schema/activity.schema.json, which the
      // ingest OpenAPI contradicts — C9), and the id is a UUID. That second fact is not a
      // hedge of ours but a property of Skolverket's ids, and the gateway demands
      // `format: "uuid"` (object-reference.schema.json) — it answers 400 for anything
      // else. The helper states both plainly, plus what is NOT checked.
      parentActivity: 'Skolverket activity id',
      parentActivityPlaceholder: 'Paste the id (UUID)',
      parentActivityHelper:
        'Required. The id is issued by Skolverket and is a UUID. Pick the activity in the ' +
        'search above, or paste the id. An id that is not in the Skolverket list is still ' +
        'saved, with a warning when the list could be fetched.',
      advanced: 'Advanced',
      id: 'Id',
      idHelper: 'Generated automatically (UUID). Edit only if you know what you are doing.',
      created: 'The activity was created',
      errors: {
        displayNameRequired: 'Name is required.',
        groupsRequired: 'At least one group is required.',
        organisationRequired: 'School unit is required.',
        activityTypeRequired: 'Type is required.',
        // ⚠ THE MESSAGE NAMED TWO ROUTES ("Choose an activity from the list, or enter
        // the id of …"). There is only one, and the list never existed.
        parentActivityRequired: 'A Skolverket activity id is required.',
        idFormat: 'Id must be a valid UUID (v4).',
        // NOT v4 — unlike `idFormat` above. That id is one we generate ourselves
        // (newUuid in utils/uuid.ts, always v4); this one comes from Skolverket and the contract
        // only requires `format: uuid` for ObjectReference.id, with no version constraint —
        // both src/main/resources/schema/object-reference.schema.json (the file the gateway
        // validates against) and the ingest OpenAPI agree on that. The key was
        // `parentActivityExternalFormat` while the field had two input paths; the suffix
        // told one from the other and has nothing left to distinguish.
        parentActivityFormat: 'The id must be a valid UUID.',
      },
    },
    editForm: {
      title: 'Edit activity',
      breadcrumb: 'Edit',
      displayName: 'Name',
      displayNamePlaceholder: 'E.g. Mathematics 7A',
      groups: 'Groups',
      groupsPlaceholder: 'Search for a group',
      // D33 — at least one group is REQUIRED (supersedes D26, under which an empty list
      // only warned). Removing the last group blocks saving until one is added back;
      // `errors.groupsRequired` below says so at that moment, and the gateway rejects
      // `groups: []` since `src/main/resources/schema/activity.schema.json` carries
      // `minItems: 1`.
      // D34 — and only `Undervisning` groups may be linked; see the create form's copy.
      groupsHelper:
        'Only teaching groups (Undervisning) can be linked. At least one group is required. Add groups one at a time.',
      groupsDuplicate: 'That group is already added.',
      groupsRemoveLabel: 'Remove {name}',
      organisation: 'School unit',
      organisationPlaceholder: 'Search for a school unit',
      activityType: 'Type',
      activityTypePlaceholder: 'Choose a type',
      // UC-INF-27: same requirement as the create form (activity.schema.json, C9). The
      // helper used to point at the clear affordance; there is no clear affordance now,
      // because an activity without a type cannot be saved. An activity loaded WITHOUT a
      // type opens invalid and cannot be saved until one is chosen — the gateway would
      // reject it anyway.
      activityTypeHelper: 'Required. An activity without a type is rejected by the API.',
      teachers: 'Teachers',
      teachersPlaceholder: 'Search for a duty',
      teachersHelper:
        'Optional. A teacher is a duty, not a person. Remove every row to save the activity with no teachers.',
      teachersDuplicate: 'That duty is already added.',
      teachersRemoveLabel: 'Remove {name}',
      // The same single field as the create form, the same requirement (UC-INF-27,
      // activity.schema.json — C9). ⚠ There used to be a picker here, a reveal button, a
      // separate "external" label and a notice (`parentActivityUnresolved`) describing a
      // loaded id as AMBIGUOUS — "an external reference or a dangling local one, the
      // system cannot tell which". The ambiguity never existed: the id is Skolverket's,
      // full stop. All of it is gone. The last sentence below is what the user needs
      // instead: an untouched id goes back unchanged.
      parentActivity: 'Skolverket activity id',
      parentActivityPlaceholder: 'Paste the id (UUID)',
      parentActivityHelper:
        'Required. The id is issued by Skolverket and is a UUID. An id that is not in the ' +
        'Skolverket list is still saved, with a warning when the list could be fetched. ' +
        'Leave the field alone and the id is sent back unchanged.',
      // UC-INF-31 — the form-level notice for an activity that WAS LOADED without
      // `activityType` and/or `parentActivity`. See groups.editForm.legacyIncomplete for the
      // reasoning. The opening is field-neutral because one or two fields may be missing;
      // the lines below name them. "one or more" is deliberate: the notice has to read
      // correctly in both cases without three text variants.
      legacyIncomplete:
        'This activity was missing one or more mandatory fields when it was loaded — it ' +
        'was created before those fields became mandatory, or by another system. They are ' +
        'required for DNP provisioning to Skolverket, so they must be completed before the ' +
        'activity can be saved.',
      legacyActivityType: 'Type: choose a type below.',
      // ⚠ The line used to quote the reveal button's label verbatim, because the field's
      // other input path — a picker over local activities — could offer nothing in a
      // system holding one activity. That button and that picker are gone, so the line
      // just says where the id comes from. The C6 warning stands: the shape is checked,
      // the content is not.
      legacyParentActivity:
        'Skolverket activity id: take the id from Skolverket open data and paste it ' +
        'below. Only the shape is checked, so a wrong id is saved without warning.',
      updated: 'The activity was updated',
      errors: {
        displayNameRequired: 'Name is required.',
        groupsRequired: 'At least one group is required.',
        // D34 — raised on EDIT only, for a LOADED group whose type the batch lookup resolved
        // to anything but Undervisning; the picker cannot add one. `{names}` is the
        // comma-joined labels of the offending rows, so the user knows what to remove.
        groupsWrongType: 'Only teaching groups (Undervisning) can be linked. Remove {names}.',
        organisationRequired: 'School unit is required.',
        activityTypeRequired: 'Type is required.',
        parentActivityRequired: 'A Skolverket activity id is required.',
        parentActivityFormat: 'The id must be a valid UUID.',
      },
    },
    // UC-ACT-05 — the same typed-confirmation gate as the organisation/person/group
    // deletes (REQ-UX-15). An Activity HAS a `displayName`, so the gate matches the
    // name exactly as the group's does — none of the compromise the duty's role
    // label needed.
    deleteConfirm: {
      title: 'Delete the activity?',
      // The body says WHICH activity: the name (the activity's own field) plus the
      // organisation as the page already displays it (the same fallback order —
      // lookup → embedded name → id), so a failed lookup degrades to the same id the
      // chip above shows instead of blocking the delete.
      body: 'You are about to delete {name} at {organisation}. This action cannot be undone.',
      // ⚠ THE SECOND SENTENCE IS GONE, and it was the only thing separating this warning
      // from the others: "Activities that have this activity as their parent activity may
      // be left with dangling references." No activity can have that — `parentActivity`
      // is Skolverket's id, not a pointer to an activity here, and groups and duties do
      // not reference back (they are referenced BY the activity). Nothing in this
      // database points at an activity, so there was no dangling reference to warn about.
      warning: 'The deletion propagates to DeletedEntities and subscribers.',
      label: 'Type {name} to confirm',
      helper: 'Type the activity name exactly (case-sensitive) to enable deletion.',
      confirm: 'Delete',
      cancel: 'Cancel',
      deleted: 'The activity was deleted',
    },
    leaveConfirm: {
      title: 'Leave without saving?',
      body: 'You have unsaved changes. Leaving this page will discard them.',
      confirm: 'Leave',
      cancel: 'Stay',
    },
  },
  // UC-INF-29 — the MISSING THIRD state (REQ-UX-06: loading / empty / error) for all
  // SEVEN list views: organisations, persons, groups, duties, activities, log and
  // statistics. It was eight until UC-INF-33 removed the deleted-entities list.
  //
  // ONE set of words for all seven, for the same reason `relations.failed` and
  // `staleEdit` are shared: the failure is a property of the REQUEST, not of the
  // entity, and the user already knows which list they are on (title, breadcrumb, nav).
  // Seven variants would be seven ways of saying one thing — exactly what REQ-UX-22
  // (consistent state patterns across entities) exists to stop. Only copy that NAMES a
  // record belongs per entity, and none of these does.
  //
  // ⚠ The wording must claim NOTHING about what exists. That was the whole defect: a
  // failed request rested on 'Nothing has been deleted yet' while two tombstones did
  // exist. (That screen is gone — UC-INF-33 — but the seven that remain fail the same way.)
  // So the sentences say only what WE do not know, and `loadFailedDescription`
  // says the one thing the user cannot work out for themselves — that this is not an
  // empty list. No cause is guessed at: the status code was in the toast.
  lists: {
    loadFailed: 'The list could not be loaded',
    loadFailedDescription: 'We do not know what is here. That is not the same as an empty list.',
    retry: 'Try again',
  },
  // UC-DUT-05 + UC-ORG-05 + UC-PER-09 / REQ-REL-01 — the relation panels on the detail
  // screens, all seven built on the SAME component (components/related-entities-panel.ts).
  //
  // `scope` and `failed` describe the panel's OWN behaviour and are therefore shared:
  // every panel fetches one page and degrades the same way, so they must say so in exactly
  // the same words. Only the title and the empty state are per panel, because only
  // those name which relation it is. The same split as `logs.related`.
  //
  // The exception is UC-PER-09's two client-filtered panels: they say something no
  // server-filtered panel can say (what the search did not look at), so they carry their
  // own `scanScope`/`emptyScanned` — see the comment at `personGroups`.
  relations: {
    // The bound's scope — shown only when the response carried a `pageToken`, i.e.
    // when there ARE more. The same voice as the lists' 'Filters/Sorts loaded rows':
    // claim first, reason second. Deliberately names no list view to go to: the list
    // views' filters are component state, not URL params, so a link there would show
    // the UNFILTERED list — a promise that does not hold.
    scope:
      'Showing the first {count} — the panel fetches one page only, so there may be ' +
      "more. The order is the server's; there is no sort to ask for.",
    // Quiet notice for a failed read: it REPLACES the empty state, because we do not
    // know whether the record has relations. No toast (the panel is secondary — the
    // record is the page, and it still works).
    failed: 'These entries could not be loaded. This panel may be missing related records.',
    // UC-DUT-05 — the activities this duty teaches
    // (GET /activities?teacher={dutyId}).
    dutyActivities: {
      title: 'Activities taught',
      empty: 'This duty teaches no activities',
    },
    // UC-ORG-05 — the three panels under an organisation. Each is ONE standard filter
    // (`?organisation={id}`) and loads independently of the others.
    organisationGroups: {
      title: 'Groups',
      empty: 'No groups in this school unit',
    },
    organisationDuties: {
      title: 'Duties',
      empty: 'No duties in this school unit',
    },
    organisationActivities: {
      title: 'Activities',
      empty: 'No activities in this school unit',
    },
    // Fourth panel: the persons ENROLLED at the school unit, via the standard's
    // `relationship.organisation` with `relationship.entity.type=enrolment` — a server
    // filter, so no rows really does mean none. Staff are reached through the duties panel.
    organisationEnrolments: {
      title: 'Enrolled pupils',
      empty: 'No enrolled pupils in this school unit',
    },
    // UC-PER-09 — the three panels under a person. ONLY the first is a server filter:
    // `?member=` does not exist in the ingest contract and /persons/{id} takes no query
    // params at all (correction C4), so the other two fetch one page and filter in the
    // client (decision D2). See person-detail-view.ts for the full reasoning.
    personDuties: {
      title: 'Duties',
      // Server-filtered (`?person={id}`): no rows really does mean none, so this is a
      // claim about the PERSON — and the panel carries no scan caveat.
      empty: 'This person holds no duties',
    },
    // ⚠ `emptyScanned` and `scanScope` exist ONLY on the two client-filtered panels, and
    // they are per panel — not shared like `scope`/`failed` — because each has to name the
    // server filter ITS collection is missing. The number they report is records EXAMINED,
    // not rows rendered: how many survived our filter says nothing about what we never
    // looked at.
    personGroups: {
      title: 'Group memberships',
      // The scan reached the end of /groups: this person is in no group.
      empty: 'This person has no group memberships',
      // The scan was bounded: the only honest claim is about the window we looked in.
      // Using `empty` here would be a lie.
      emptyScanned: 'No group memberships among the {count} groups fetched',
      scanScope:
        'Searching only the {count} groups fetched — /groups has no person filter, so ' +
        'there may be more memberships.',
    },
    personActivities: {
      title: 'Activities',
      // Names the BASIS (the person's groups), because that is the only route the contract
      // offers from a person to an activity. Activities this person TEACHES are reached
      // through the duty (UC-DUT-05), not from here.
      empty: 'No activities in this person’s groups',
      // Two bounds can hide a match here: the page of /activities AND the page of /groups
      // the panel above searched. {count} is activities fetched — 0 when no groups were
      // found and the panel therefore skipped the call entirely.
      emptyScanned:
        'No activities in the groups found — the search covered {count} fetched activities',
      scanScope:
        'Searching only the groups the panel above found, and {count} fetched activities ' +
        '— /activities has no person filter, so there may be more.',
    },
  },
  // UC-INF-41 — labels for contract enums that are shared vocabulary, not any one
  // feature's copy. Both catalogs below are read from three areas at once (Monitoring's
  // log and statistics screens, the shell's error-inbox badge, and the related-logs
  // panel on the five detail views), so a feature namespace would have made an edit to
  // "the logs labels" silently change the shell badge.
  //
  // In BOTH catalogs the KEYS are the wire literals, verbatim, and only the labels are
  // localised (REQ-UX-13) — the same rule as `duties.dutyRole` and
  // `activities.activityType`, which stay put because each has a single owning feature.
  // The literals come from src/main/resources/openapi/ingest/openapi/openapi.yml —
  // `EndPointsEnum` for the resource types, and `LogEntry.severityLevel`'s inline enum for
  // the levels. Not "the schema the gateway validates against" (header of src/api/params.ts):
  // for these BODY fields that is src/main/resources/schema/log.schema.json, which declares
  // the SAME severityLevel enum ["Info","Warning","Error"] but leaves `resourceType` an
  // unconstrained string — so the yml is the only source for the resource-type list, which is
  // also why `enumLabel` has to tolerate an unlisted one (UC-INF-45). Renaming a key here is not a
  // rename — it is a lookup that misses and renders the raw key path.
  enums: {
    severityLevel: {
      Info: 'Info',
      Warning: 'Warning',
      Error: 'Error',
    },
    resourceType: {
      Activity: 'Activity',
      Duty: 'Duty',
      Group: 'Group',
      Person: 'Person',
      Organisation: 'School unit',
    },
  },
  // UC-MON-01 — provisioning logs (Epic F). A read-only screen: no writes, and so
  // no primary button at all (REQ-UX-18 → zero here).
  logs: {
    title: 'Provisioning logs',
    empty: 'No log entries yet',
    emptyDescription: "Log entries appear once Skolverket's client reports provisioning events.",
    // The filter hid every LOADED row — a different thing from an empty log.
    noMatches: 'No log entries match the filter',
    loadMore: 'Load more',
    loadedCount: 'Showing {count} rows',
    // Sort scope (UC-INF-09 / D1) — same wording as the filter's helper,
    // 'Filters loaded rows'.
    sortScope: 'Sorts loaded rows',
    // Filter scope, with the reason: /log takes only `limit` and `pageToken`, so
    // there IS no server-side severity filter to ask.
    filterScope:
      'Filters loaded rows — /log has no severity filter, so more matches may exist on ' +
      'pages that have not been loaded yet.',
    columns: {
      severityLevel: 'Level',
      message: 'Message',
      resourceType: 'Resource type',
      resourceId: 'Resource id',
      // The key keeps the contract's misspelling (`timeOfOccurance`) on purpose —
      // it is the field name in src/main/resources/openapi/ingest/openapi/openapi.yml.
      // Not "the schema the gateway validates against": the JSON schemas omit this
      // server-stamped field — see `sortValue` in composables/useLogList.ts.
      timeOfOccurance: 'Time',
    },
    filters: {
      severityLevel: 'Level',
      allLevels: 'All levels',
      severityHelper: 'Filters loaded rows',
      clear: 'Clear filter',
    },
    // UC-MON-04 / REQ-REL-03 — the "Related log entries" panel on all five detail
    // views. It lives under `logs` because the panel's subject IS the log; its severity
    // labels come from the shared `enums.severityLevel.*` (UC-INF-41).
    related: {
      title: 'Related log entries',
      // The scan reached the end of the log (no `pageToken`): the record HAS no
      // entries. The exact wording UC-MON-04's acceptance criterion asks for.
      empty: 'No related log entries',
      // The scan was bounded: the only honest claim is about the window we looked
      // in, not about the record. Using `empty` here would be the dishonest version.
      emptyBounded: 'No related log entries among the {count} most recent log entries',
      // Scan scope, with the reason — the same voice as the lists' 'Filters/Sorts
      // loaded rows'. /log takes only `limit` and `pageToken`, so there IS no
      // server-side resourceId filter to ask. Deliberately does NOT name Monitoring:
      // the `viewAll` link below is the way there, and one panel must not say the
      // same thing twice.
      scanScope:
        'Searches only the {count} most recent log entries — /log has no resourceId ' +
        'filter, so older matches may exist.',
      // REQ-REL-03: the link to the full log. Targets `monitoring` with no `?tab=`,
      // because the logs tab is the default one (see monitoring-view.ts).
      viewAll: 'View all log entries in Monitoring',
      // Quiet notice for a failed read: it REPLACES the empty state, because we do
      // not know whether the record has entries. No toast (the panel is secondary).
      failed: 'The log entries could not be loaded. This panel may be missing related entries.',
    },
    // UC-MON-05 — the nav badge and inbox for new Error entries. It lives under `logs`
    // for the same reason `related` does — the subject is the log — and it renders the
    // shared `enums.severityLevel.*` and `enums.resourceType.*` labels.
    inbox: {
      // The word beside the number in the badge. The count is carried as TEXT, never
      // by colour alone.
      badge: 'new errors',
      // The badge's accessible name: it says what the number means and CONTAINS the
      // visible text ('{count} new errors'), so the two can never disagree.
      badgeLabel: '{count} new errors in the provisioning log',
      title: 'New provisioning errors',
      // Only reachable if the window empties while the panel is open (an unseen entry
      // can be pushed out by newer ones) — hence this wording and not 'no errors'.
      empty: 'No unread errors left in the watched window',
      // Window scope, with the reason — the same voice as the lists' 'Filters loaded
      // rows'. /log has no severity filter, so the {count} most recent entries cover
      // ALL levels and older errors may exist.
      scanScope:
        'Watches only the {count} most recent log entries — /log has no severity ' +
        'filter, so older errors may exist.',
      // Failed poll: the count stays at its last known value. No toast — this read
      // repeats on a timer, so a toast per failure would be a toast storm.
      failed: 'The log entries could not be loaded. The count may be out of date.',
      // The way to the full log. The same wording as `related.viewAll` but a key of its
      // own: the catalog is namespaced per surface, and the nav badge's copy must not
      // change because the detail panel's did.
      viewAll: 'View all log entries in Monitoring',
    },
  },
  // The Monitoring (Epic F) tab shell. One nav item per epic (REQ-UX-10), so the
  // epic's second view lives in a tab inside that item, not in a nav item of its own.
  monitoring: {
    tabsLabel: 'Monitoring views',
    tabs: {
      logs: 'Logs',
      statistics: 'Statistics',
      // No `deleted` tab. UC-MON-03 is withdrawn (UC-INF-33) — see monitoring-view.ts.
    },
  },
  statistics: {
    title: 'Synchronisation statistics',
    empty: 'No statistics yet',
    emptyDescription: "Statistics appear once Skolverket's client reports a synchronisation.",
    loadMore: 'Load more',
    loadedCount: 'Showing {count} rows',
    // Sort scope (UC-INF-09 / D1) — same wording as the log list.
    sortScope: 'Sorts loaded rows',
    // Chart scope, for the same reason: /statistics takes only `limit` and
    // `pageToken`, so there is no server-side total to ask for.
    chartScope: 'The chart totals loaded rows only.',
    columns: {
      resourceType: 'Resource type',
      newCount: 'New',
      updatedCount: 'Updated',
      deletedCount: 'Deleted',
      // The key keeps the contract's misspelling (`timeOfOccurance`) on purpose —
      // it is the field name in src/main/resources/openapi/ingest/openapi/openapi.yml.
      // Not "the schema the gateway validates against": the JSON schemas omit this
      // server-stamped field — see `sortValue` in composables/useLogList.ts.
      timeOfOccurance: 'Time',
    },
    chart: {
      title: 'Totals per resource type',
      // Bar labels — the same words as the column headers, because they are the same
      // three fields. The keys ARE the contract field names.
      kind: {
        newCount: 'New',
        updatedCount: 'Updated',
        deletedCount: 'Deleted',
      },
      window: 'Totals loaded rows, {from} – {to}.',
      windowUnknown: 'Totals loaded rows. None of them has a time.',
      // `timeOfOccurance` is optional in the contract. Rows without one ARE counted
      // in the totals (their counts are real) but cannot sit in the span above, so
      // the number is stated rather than letting the span sound like it covers them.
      untimed: 'Rows without a time: {count}. They are in the totals but not in the time span.',
    },
  },
  picker: {
    open: 'Open the list',
    clear: 'Clear the selection',
    searching: 'Searching…',
    noHits: 'No matches',
    loadMore: 'Load more',
    failed: 'Could not load options.',
    retry: 'Try again',
    // UC-INF-22 — a value IS selected but its name is unknown, so the id is shown
    // instead of nothing. The text CLAIMS nothing about why, because this picker serves
    // every reference field and a lookup can miss for several reasons (see
    // reference-picker.ts's `unresolvedId`) — so it can neither say "not found" nor name
    // any one cause. ⚠ It used to cite UC-ACT-03/C7's external-vs-dangling ambiguity as
    // the example; `parentActivity` has no picker any more, so that case is not one of
    // this control's.
    unresolvedSelection:
      'A value is selected, but its name could not be retrieved. The id is shown instead so it can be checked.',
    prerequisite: {
      organisation: 'Create a school unit first.',
      person: 'Create a person first.',
      group: 'Create a group first.',
      duty: 'Create a duty first.',
      // Still no `activity` key, and now for a simpler reason than before: there is no
      // activity picker left to give an empty state to. `activitySource()` in
      // src/components/pickerSources.ts served only `parentActivity`, and that field holds
      // a Skolverket id no picker could ever offer — both the source and the circularity
      // argument ("create an activity first" would need another activity) went with it.
      // The requirement is stated on the FIELD (activities.*.parentActivityHelper and
      // errors.parentActivityRequired).
    },
    create: {
      organisation: 'Create school unit',
      person: 'Create person',
      group: 'Create group',
      duty: 'Create duty',
    },
  },
  errors: {
    generic: 'Something went wrong. Please try again.',
    withStatus: 'The action failed (HTTP {status}).',
    // UC-INF-26 — the server never answered within the client deadline. TWO keys, not
    // one: a read changed nothing, so "try again" is harmless advice. A timed-out
    // WRITE is ambiguous — aborting the request does not undo what the server may
    // already have applied — so its copy must neither promise the change was saved nor
    // claim it was lost, and must not invite a blind retry that could apply the same
    // write twice.
    timeout: 'The server did not answer in time. Please try again.',
    timeoutWrite:
      'The server did not answer in time. The change may already have been applied — ' +
      'reload the page and check before trying again.',
  },
  // UC-INF-46 — the app's GENERIC "this page does not exist", app-level and not per
  // entity.
  //
  // ⚠ The five `<entity>.detail.notFound` strings CANNOT be reused here, and that is
  // not a detail: they are about a RECORD that could not be loaded ("The school unit
  // could not be loaded") and there is one per entity. This is about an ADDRESS that
  // matches no page at all. Neither can stand in for the other without misreporting
  // what happened.
  //
  // ⚠ Must not claim more than we know. All the router knows is that no route matched;
  // it cannot tell a typo from a bookmark to a withdrawn screen, nor from a deleted
  // record. So the copy never says the page was deleted — it states what is true (the
  // address matches no page) and offers the way on.
  notFound: {
    message: 'This page does not exist',
    description:
      'The address does not match any page in this interface. It may be misspelled, ' +
      'or point at a screen that is no longer there.',
    // Names the destination, exactly as the detail views' 'Back to school units' does.
    back: 'Back to the overview',
  },
  // UC-X-04 — shared copy for all five edit views (StaleEditDialog). NOT per
  // entity: the message is about the record having moved, not about which kind of
  // record it is. The wording promises nothing — it states what was found and what
  // saving would do. Never "your change cannot be overwritten": the check narrows
  // the race, it does not close it.
  staleEdit: {
    title: 'The record has changed',
    body: 'Someone else has saved this record since you opened it. Saving now replaces their changes with yours.',
    reload: 'Load the server version',
    reloadHelper: 'Your changes in the form are discarded.',
    keepEditing: 'Keep editing',
    saveAnyway: 'Save anyway',
    caveat:
      'The check runs immediately before saving and cannot detect a change made in the seconds that follow.',
  },
  kit: {
    cancel: 'Cancel',
    confirm: 'Confirm',
    save: 'Save',
    close: 'Close',
    table: {
      empty: 'There is nothing to show here yet.',
      actions: 'Actions',
      // Names for the selection-column checkboxes (UC-BULK-02). AppCheckbox is
      // control-only, so the accessible name has to come from aria-label.
      // "shown", not "all": the table can only select the rows loaded right now —
      // see onSelectAll in data-table.ts.
      selectAll: 'Select all rows shown',
      selectRow: 'Select row',
      // D27 — fallback name for the row link (`rowTo`) and ONLY when the first cell is
      // empty: an <a> with no text has an EMPTY accessible name, so a screen reader
      // announces "link" and nothing else. See rowLinkLabel in
      // components/kit/data-table.ts for why the name is withheld when there IS text —
      // aria-label replaces the element's text content. Deliberately neutral: the cell can
      // be empty because the record has no name, because a reference has not resolved yet,
      // or because a lookup failed, and this name asserts none of them.
      unnamedRow: 'Row without a name',
    },
    toast: {
      // Read out before each toast by the screen reader, hence singular.
      announce: 'Notification',
      // Landmark label. {hotkey} is filled in by reka (F8), not hardcoded here.
      region: 'Notifications (shortcut {hotkey})',
    },
  },
}

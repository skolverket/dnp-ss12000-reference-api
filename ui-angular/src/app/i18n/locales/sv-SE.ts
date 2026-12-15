// Primary message catalog — sv-SE (REQ-UX-13).
export default {
  // UC-X-02 — provisioneringsöversikten, appens startsida (REQ-UX-10).
  //
  // Hela namnrymden lyder under EN regel: sidan får aldrig säga att något är klart.
  // Genomsökningen är begränsad (beslut D4), så varje påstående handlar om de poster som
  // faktiskt lästes — samma tonläge som relationspanelernas `scanScope` och listornas
  // 'Filtrerar hämtade rader'. Orden "redo" och "klar" förekommer bara i förnekad form,
  // och det är avsiktligt: ett godkännande är det enda den här sidan inte kan ge.
  dashboard: {
    title: 'Provisioneringsöversikt',
    // Sidans ENDA primärknapp (REQ-UX-18). Heter "sök igenom" och inte "uppdatera",
    // eftersom det är vad den kostar: samma tjugo anrop som vid första besöket.
    refresh: 'Sök igenom på nytt',
    scanning: 'Söker igenom …',
    // Räckvidden, alltid synlig — inte bara när något saknas. Gränsen är sidans
    // förutsättning, inte ett undantag.
    scope:
      'Kontrollen läser högst {records} poster per samling ({pages} sidor à {pageSize}) och ' +
      'räknar på dem. Den säger vad som hittades bland just de posterna — inte att allt är ' +
      'klart inför provperioden.',
    // ⚠ Avgränsningen som inte finns — och inte kommer att finnas. UC-X-02 säger "för den
    // valda organisationen", men UC-AUTH-01 är tillbakadragen: autentiseringen sker i en
    // omvänd proxy framför ingest-tjänsten (UC-INF-34), så gränssnittet vet aldrig vem
    // användaren är och har ingen organisation att avgränsa mot. /persons har dessutom inget
    // organisation-filter alls. Texten redovisar därför sin verkliga räckvidd i stället för
    // att antyda en avgränsning som är på väg — den säger inte längre "inte ännu", och den
    // nämner inte längre någon väljare i sidhuvudet (UC-INF-34 tog bort attrappen).
    orgScope: 'Kontrollen omfattar hela installationen. Den kan inte avgränsas per skolenhet.',
    snapshotAt: 'Ögonblicksbild från {time}',
    // Färskhetssonden (beslut D4): fem anrop som svarar "hämta om", aldrig ett nytt tal.
    // Nämner INTE längre borttagningar — sonden frågar inte om dem (UC-INF-33 tog bort
    // /deletedEntities-frågan, som ändå svarade 404 här), och en text som räknar upp
    // borttagningar bland det sonden hittar skulle utlova en bevakning som inte finns.
    stale:
      'Något har ändrats sedan ögonblicksbilden togs. Sök igenom på nytt för att se aktuella problem.',
    // ⚠ Sonden svarade "inget ändrat" — och det är ett SVAGARE besked än "aktuell".
    // /deletedEntities är expose-only och svarar 404 på den här gatewayen (UC-INF-28), så
    // sonden frågar inte om borttagningar alls, och en borttagning syns aldrig i en
    // meta.modified-fråga. Meningen säger därför vilken fråga som ställdes och vad den inte
    // kan veta, i stället för att tiga och låta läsaren tro att ingenting har hänt.
    stalenessUnchanged:
      'Ingen post har skapats eller ändrats sedan ögonblicksbilden togs. Kontrollen frågar ' +
      'inte om borttagningar, så en post som tagits bort kan fortfarande visas här.',
    // Sonden gick inte att genomföra. Vi säger INTE "aktuell" — vi vet inte.
    stalenessUnknown: 'Kunde inte kontrollera om ögonblicksbilden fortfarande stämmer.',
    issuesTitle: 'Att åtgärda',
    // Tomtillståndet, i två meningar av samma skäl: den första säger vad vi hittade, den
    // andra vad det inte betyder. Att bara skriva "inga problem" vore ett godkännande.
    noIssues: 'Ingen av de fyra kontrollerna hittade något bland de {count} poster som lästes.',
    noIssuesCaveat:
      'Det är inget besked om att skolenheten är klar — bara att just dessa fyra fel inte ' +
      'fanns bland de lästa posterna.',
    // Ingen samling kunde läsas: då finns det inget att påstå alls, inte ens noll.
    allFailed: 'Ingen av samlingarna kunde läsas, så inga kontroller kunde göras.',
    // Antal rader listan visar av totalen. Antalet står alltid vid rubriken, så
    // avkapningen döljer problemets storlek men aldrig dess omfattning.
    issuePreview: 'Visar de {shown} första av {count}.',
    withheld: {
      failed: 'Kontrollen visas inte: {collections} kunde inte hämtas, så svaret är okänt.',
      // Den enda avstängningen som är ett aktivt val: en ofullständig läsning här skulle
      // peka ut poster som inte är fel, och en lista med falska träffar slutar man läsa.
      falsePositives:
        'Kontrollen visas inte: {collections} lästes inte färdigt, och en ofullständig ' +
        'läsning skulle peka ut poster som inte är fel.',
    },
    partial: 'Ofullständig: {collections} lästes inte färdigt, så fler kan finnas.',
    // ⚠ Kontroll (d):s ANDRA sätt att missa något, och det har inget med en samlings gräns
    // att göra — därför en egen mening. Att lägga det i {collections} ovan skulle skriva
    // "personerna lästes inte färdigt" även när personerna lästes färdigt, vilket vore
    // precis samma sorts fel som kontrollen försöker undvika.
    partialCapped:
      'Ofullständig: kontrollen slår upp högst {count} person-id per genomsökning, och ' +
      'referenserna var fler än så.',
    // Formen mitt i en mening (bestämd form, gemener). Rubrikformen återanvänds från
    // nav.* i stället för att dubbleras här.
    collections: {
      organisations: 'skolenheterna',
      persons: 'personerna',
      groups: 'grupperna',
      duties: 'tjänstgöringarna',
      activities: 'aktiviteterna',
    },
    // §6.5: räknarna är tysta sekundära rutor — listan ovan är det sidan handlar om.
    counts: {
      title: 'Lästa poster',
      // "minst 400": vi vet att det finns fler, men inte hur många. Det finns varken en
      // count-endpoint eller ett totalfält i openapi.yml, så ett exakt tal går inte att
      // hämta utan att sidbläddra hela samlingen.
      atLeast: 'minst {count}',
      failed: 'kunde inte hämtas',
      caveat:
        'Talen är hur många poster kontrollen läste, inte hur många som finns. Kontraktet ' +
        'har varken en count-endpoint eller ett totalfält.',
    },
    flags: {
      // (a) Beslut D3:s koppling — och allt den kan kontrollera. Se C6/C7.
      groupsWithoutTestActivity: {
        title: 'Undervisningsgrupper utan kopplad provaktivitet',
        population: 'Endast grupper av typen Undervisning kontrolleras.',
        // ⚠ Sista ledet sa "fältet valideras inte", vilket är för grovt: gatewayen kräver
        // `format: "uuid"` (object-reference.schema.json) och svarar 400 på allt annat.
        // Det som INTE kontrolleras är innehållet — att id:t motsvarar ett prov hos
        // Skolverket — och det är precis vad förbehållet handlar om.
        caveat:
          'Kontrollen ser bara ATT någon aktivitet i gruppen har ett parentActivity ifyllt. ' +
          'Om id:t verkligen är ett prov hos Skolverket kan varken vi eller gatewayen ' +
          'avgöra — bara id:ts form kontrolleras, aldrig vad det pekar på.',
        empty: 'Inga sådana grupper bland de {count} som lästes',
      },
      // (b) En samling, ett fält. Den enklaste av de fyra.
      activitiesWithoutTeacher: {
        title: 'Aktiviteter utan lärare',
        population:
          'Gäller alla lästa aktiviteter: en aktivitet utan poster i teachers[] har ingen ' +
          'tjänstgöring som undervisar den.',
        empty: 'Alla de {count} lästa aktiviteterna har minst en lärare',
      },
      // (c) Regeln står i klartext, för annars går talet inte att tolka.
      personsWithoutEnrolmentOrDuty: {
        title: 'Personer utan både inskrivning och tjänstgöring',
        population:
          'En Person i kontraktet säger inte om hon är elev eller personal. Därför listas ' +
          'bara personer som varken har en inskrivning eller innehar en tjänstgöring — den ' +
          'som har en tjänstgöring är personal. Avbrutna inskrivningar räknas inte.',
        empty: 'Alla de {count} lästa personerna har en inskrivning eller en tjänstgöring',
      },
      // (d) Den enda kontrollen som är exakt oavsett hur djupt genomsökningen nådde.
      danglingPersonReferences: {
        title: 'Tjänstgöringar och medlemskap som pekar på en saknad person',
        population:
          'Varje person-id som de lästa tjänstgöringarna och gruppmedlemskapen pekar på ' +
          'slås upp med POST /persons/lookup. Svaret gäller exakt, oavsett hur många ' +
          'personer kontrollen hann läsa.',
        empty: 'Inga saknade personreferenser bland de lästa tjänstgöringarna och grupperna',
        // Raden namnger POSTEN som håller referensen, för det är där felet rättas.
        dutyRow: 'Tjänstgöring: {role}',
        groupRow: 'Grupp: {name}',
        missing: 'saknad person {id}',
      },
    },
    // UC-X-03 — den tysta ingången till snabbhoppet. En LÄNK, inte en knapp: den
    // navigerar, och översiktens enda primärknapp ska förbli "Sök igenom på nytt"
    // (REQ-UX-18). Ordet "avgränsat" står i själva länken, så räckvidden är känd redan
    // innan man klickar.
    quickJump: 'Snabbhopp mellan posttyper (avgränsat)',
  },
  // UC-X-03 — snabbhopp mellan posttyper. Prioritet COULD, och därför ALDRIG i appens
  // ramverk: ingen post i vänsternavigeringen, inget sökfält i sidhuvudet. Sidan nås från
  // en tyst länk på översikten, och hela namnrymden lyder under en enda regel —
  // sidan får aldrig se ut som en fullständig sökning i databasen.
  //
  // Den regeln är svårare här än någon annanstans i appen, eftersom de fyra samlingarna
  // svarar på OLIKA frågor: /persons har tre riktiga sökparametrar i
  // src/main/resources/openapi/ingest/openapi/openapi.yml, medan /groups, /duties och
  // /activities inte har något fritextfilter alls. Texterna nedan är därför delade i två
  // grupper med var sin rubrik, och de blandas aldrig ihop. Se composables/useQuickJump.ts.
  quickJump: {
    title: 'Snabbhopp',
    breadcrumb: 'Snabbhopp',
    // Räckvidden först, före sökrutan — inte som en fotnot efteråt. Den som läser den här
    // meningen innan hen söker vet redan vad ett uteblivet svar betyder.
    lead:
      'Snabbhoppet söker inte i hela databasen. Personer söks på servern, medan grupper, ' +
      'tjänstgöringar och aktiviteter saknar fritextsökning i API:et och i stället matchas ' +
      'i webbläsaren bland de {limit} första posterna av varje typ.',
    // REQ-UX-12 / UC-PER-01: den ärliga sökytan är listvyernas egen. Sagt rakt ut, så att
    // snabbhoppet inte tas för den fullständiga sökningen.
    leadPrimarySurface:
      'Använd listvyernas egna sökningar och filter när du behöver en fullständig sökning.',
    search: {
      label: 'Sök efter en post',
      helper:
        'Namn, personnummer eller eduPersonPrincipalName för personer. Visningsnamn för ' +
        'grupper och aktiviteter, roll för tjänstgöringar.',
      placeholder: 'Till exempel Matematik',
    },
    submit: 'Sök',
    searching: 'Söker …',
    // Namnger vad resultaten gäller, med den sökning som FAKTISKT kördes. Rutan kan ha
    // ändrats sedan dess, och då ska rubriken säga vad som verkligen visas.
    resultsFor: 'Träffar för ”{query}”',
    // Ingen av de fyra typerna gav en träff. Meningen säger vad det betyder och vad det
    // inte betyder — annars läses noll träffar som "posten finns inte".
    nothingAnywhere:
      'Ingen av de fyra posttyperna gav en träff för ”{query}”. Det betyder inte att posten ' +
      'saknas — bara att den inte fanns i det som söktes igenom ovan.',
    serverScope: {
      title: 'Sökt på servern',
      lead: 'Gatewayen har filtrerat. Svaret gäller hela registret, inte ett urval.',
    },
    loadedScope: {
      title: 'Träffar bland inlästa poster',
      // Den svagare utsagan, formulerad som en utsaga och inte som en reservation.
      lead:
        'De här typerna har inget fritextfilter i API:et, så sökningen skickar inget filter ' +
        'alls och matchar i stället i webbläsaren bland de poster som hämtades. Ett svar ' +
        'här säger bara något om just de posterna.',
    },
    sections: {
      persons: {
        title: 'Personer',
        // {param} namnger vilken av de tre parametrarna frågan blev. Utan den byter en
        // sökning som ser ut som ett personnummer tyst betydelse.
        scope: 'Sökt på servern i hela personregistret via {param}.',
        // Servern har tittat på allt, så det här är ett påstående om registret.
        empty: 'Ingen person matchade sökningen på servern.',
      },
      groups: {
        title: 'Grupper',
        scope:
          'Matchar visningsnamn bland de {count} grupper som hämtades — /groups har inget ' +
          'fritextfilter att fråga.',
        empty: 'Inga träffar bland de {count} grupper som hämtades.',
      },
      duties: {
        title: 'Tjänstgöringar',
        // ⚠ En tjänstgöring har inget namn alls (src/api/types.ts: person, dutyAt,
        // dutyRole). Rollen är den enda egna texten, och den enda textkolumnen
        // views/duties/duty-list-view.ts visar. Sagt rakt ut, annars ser en utebliven
        // träff ut som ett fel.
        scope:
          'En tjänstgöring har inget eget namn, så sökningen matchar rollen bland de ' +
          '{count} tjänstgöringar som hämtades — /duties har inget fritextfilter att fråga.',
        empty: 'Inga träffar bland de {count} tjänstgöringar som hämtades.',
      },
      activities: {
        title: 'Aktiviteter',
        scope:
          'Matchar visningsnamn bland de {count} aktiviteter som hämtades — /activities har ' +
          'inget fritextfilter att fråga.',
        empty: 'Inga träffar bland de {count} aktiviteter som hämtades.',
      },
    },
    // Visas bara när svaret bar en pageToken, dvs. när det bevisligen finns fler poster.
    truncated: {
      server: 'Fler än {count} personer matchade. Visar de {count} första.',
      loaded:
        'Det finns fler poster av den här typen än de {count} som hämtades, så en träff kan ' +
        'saknas här.',
    },
    // Läsningen gick inte igenom. Ersätter tomtillståndet: vi vet inte om det finns
    // träffar, och "inga träffar" vore ett påstående vi inte kan göra (UC-INF-29).
    failed: 'Posterna kunde inte hämtas. Vi vet inte om den här typen har några träffar.',
    // Namnen på de tre §7.1-parametrar composables/personSearch.ts kan välja mellan.
    // Skrivna som frågan användaren ställde, inte som parameternamn i koden.
    params: {
      nameContains: 'namn',
      civicNo: 'personnummer',
      eduPersonPrincipalName: 'eduPersonPrincipalName',
    },
  },
  shell: {
    skipToContent: 'Hoppa till innehåll',
    primaryNav: 'Huvudnavigering',
    breadcrumb: 'Sidsökväg',
    toggleNav: 'Visa/dölj meny',
  },
  /*
   * Språkväljaren — src/components/shell/language-switcher.ts.
   *
   * ⚠ `name` innehåller AUTONYMER: varje språk står med sitt EGET namn och översätts
   * ALDRIG till det språk gränssnittet visar just nu. Därför är de här värdena IDENTISKA
   * med dem i src/i18n/locales/en.ts. Det ser ut som ett klipp-och-klistra-fel men är
   * hela poängen: den som inte kan läsa det aktuella språket måste ändå kunna hitta sitt
   * eget i listan. En "översättning" av dem gör kontrollen oanvändbar för exakt de
   * användare den finns för, och misslyckas i tests/LanguageSwitcher.spec.ts, som hävdar
   * att de två katalogerna har samma autonymer.
   *
   * Nycklarna under `name` ÄR lokalnycklarna i src/i18n/index.ts, eftersom väljaren slår
   * upp `language.name.<lokalnyckel>`. En tredje lokalfil kräver alltså en rad här i
   * BÅDA katalogerna. Väljaren har ingen reserv till den råa koden: lokaluppsättningen
   * är appens egen och begränsad, så en saknad autonym är vårt fel och ska smälla i
   * sviten (tests/LanguageSwitcher.spec.ts) i stället för att rendera en punktnyckel i
   * gränssnittet — samma regel som kategori B i tests/i18nEnumCoverage.spec.ts.
   */
  language: {
    // Kontrollens tillgängliga namn. Den visar bara det valda språkets namn, och
    // "Svenska" i sig säger inte vad kontrollen gör.
    label: 'Språk',
    name: {
      'sv-SE': 'Svenska',
      en: 'English',
      tlh: 'tlhIngan Hol',
    },
  },
  // Temaväljaren — src/components/shell/theme-switcher.ts. Ett alternativ per post i
  // THEME_PREFERENCES i src/theme/index.ts.
  theme: {
    label: 'Tema',
    option: {
      system: 'Systemtema',
      light: 'Ljust tema',
      dark: 'Mörkt tema',
    },
  },
  nav: {
    dashboard: 'Översikt',
    organisations: 'Skolenheter',
    persons: 'Personer',
    groups: 'Grupper',
    duties: 'Tjänstgöringar',
    activities: 'Aktiviteter',
    monitoring: 'Övervakning',
  },
  organisations: {
    title: 'Skolenheter',
    empty: 'Inga skolenheter ännu',
    emptyDescription: 'Skapa den första skolenheten för att komma igång.',
    create: 'Ny skolenhet',
    loadMore: 'Hämta fler',
    loadedCount: 'Visar {count} rader',
    // Sorteringens räckvidd (UC-INF-09 / D1) — samma formulering som textfiltrets
    // hjälptext 'Filtrerar hämtade rader'.
    sortScope: 'Sorterar hämtade rader',
    columns: {
      displayName: 'Namn',
      schoolUnitCode: 'Skolenhetskod',
      modified: 'Ändrad',
    },
    filters: {
      text: 'Filtrera',
      textPlaceholder: 'Namn eller skolenhetskod',
      textHelper: 'Filtrerar hämtade rader',
      modifiedAfter: 'Ändrad efter',
      clear: 'Rensa filter',
    },
    detail: {
      metadata: 'Metadata',
      id: 'Id',
      created: 'Skapad',
      modified: 'Ändrad',
      notFound: 'Skolenheten kunde inte hämtas',
      back: 'Tillbaka till skolenheter',
      edit: 'Redigera',
      delete: 'Ta bort',
    },
    deleteConfirm: {
      title: 'Ta bort skolenheten?',
      body: 'Du håller på att ta bort {name}. Åtgärden kan inte ångras.',
      warning:
        'Personer, grupper, tjänstgöringar och aktiviteter som refererar till den här ' +
        'skolenheten kan bli hängande referenser.',
      label: 'Skriv {name} för att bekräfta',
      helper: 'Skriv skolenhetens namn exakt (skiftlägeskänsligt) för att aktivera borttagning.',
      confirm: 'Ta bort',
      cancel: 'Avbryt',
      deleted: 'Skolenheten togs bort',
    },
    createForm: {
      title: 'Ny skolenhet',
      breadcrumb: 'Ny skolenhet',
      displayName: 'Namn',
      displayNamePlaceholder: 'Vasa skola',
      schoolUnitCode: 'Skolenhetskod',
      schoolUnitCodePlaceholder: 'SU-100',
      advanced: 'Avancerat',
      id: 'Id',
      idHelper: 'Genereras automatiskt (UUID). Redigera endast om du vet vad du gör.',
      created: 'Skolenheten skapades',
      errors: {
        displayNameRequired: 'Namn krävs.',
        schoolUnitCodeRequired: 'Skolenhetskod krävs.',
        idFormat: 'Id måste vara ett giltigt UUID (v4).',
      },
    },
    editForm: {
      title: 'Redigera skolenhet',
      breadcrumb: 'Redigera',
      displayName: 'Namn',
      displayNamePlaceholder: 'Vasa skola',
      schoolUnitCode: 'Skolenhetskod',
      schoolUnitCodePlaceholder: 'SU-100',
      updated: 'Skolenheten uppdaterades',
      errors: {
        displayNameRequired: 'Namn krävs.',
        schoolUnitCodeRequired: 'Skolenhetskod krävs.',
      },
    },
    leaveConfirm: {
      title: 'Lämna utan att spara?',
      body: 'Du har osparade ändringar. Om du lämnar sidan går de förlorade.',
      confirm: 'Lämna',
      cancel: 'Stanna kvar',
    },
  },
  persons: {
    title: 'Personer',
    empty: 'Inga personer ännu',
    emptyDescription: 'Registrera den första personen för att komma igång.',
    create: 'Ny person',
    loadMore: 'Hämta fler',
    loadedCount: 'Visar {count} rader',
    // Sorteringens räckvidd (UC-INF-09 / D1) — samma formulering som textfiltrets
    // hjälptext 'Filtrerar hämtade rader'.
    sortScope: 'Sorterar hämtade rader',
    // UC-BULK-03 — radmarkering i listan. Två åtgärder hänger på den:
    // massborttagningen (UC-BULK-04a) och att lägga de markerade i en grupp
    // (UC-BULK-04b).
    bulk: {
      // Antalet EFTER kolon i stället för 'X markerade rader': katalogen använder
      // ingen pluralisering (inga `|`-former någonstans), och den här formen är
      // korrekt för 1 likaväl som för 100.
      selectedCount: 'Markerade rader: {count}',
      clear: 'Rensa markering',
      // Markeringens räckvidd — samma formulering som sortScope ovan, och visas bara
      // så länge det finns fler sidor att hämta.
      scope: 'Markerar hämtade rader',
      // Kryssrutans namn per rad; {name} är för- och efternamn (rowLabel i
      // views/persons/person-list-view.ts).
      selectPerson: 'Markera {name}',
      // UC-BULK-04a — massborttagning av de markerade raderna. Antalet står i
      // knappen: färg får aldrig vara enda signalen (REQ-UX-17), och det är
      // omfattningen som skiljer den här åtgärden från borttagning av en post.
      delete: 'Ta bort markerade ({count})',
      deleteConfirm: {
        title: 'Ta bort {count} markerade personer?',
        // Samma andra mening som de fem enskilda borttagningarna, och utan hedgen:
        // 'HÄR' fanns bara så länge aviseringen erbjöd ett ångra. Utan det skulle
        // ordet antyda att åtgärden går att ångra någon ANNANSTANS, vilket den inte
        // gör — precis den motsägelsen UC-INF-24 anmälde.
        body: 'Du håller på att ta bort {count} personer. Åtgärden kan inte ångras.',
        warning:
          'Borttagningen sprids till DeletedEntities och prenumeranter. Tjänstgöringar ' +
          'och gruppmedlemskap som refererar till de här personerna kan bli hängande ' +
          'referenser.',
        // {keyword} interpoleras från DELETE_KEYWORD i views/persons/person-list-view.ts
        // och är AVSIKTLIGT oöversatt (D7): ett fast token, inte prosa, så
        // ett språkbyte kan inte lämna användaren mitt i en åtgärd. Ordet finns därför
        // bara på ett ställe — inte i den här katalogen.
        label: 'Skriv {keyword} för att bekräfta',
        helper:
          'Skriv {keyword} exakt (skiftlägeskänsligt) för att aktivera borttagning. ' +
          'Ordet är detsamma i alla språk.',
        confirm: 'Ta bort',
        cancel: 'Avbryt',
        // ⚠ Får INTE påstå att alla {count} personer togs bort. DELETE svarar 202
        // Accepted, och en massborttagning ger inget svar per post — vi vet bara att
        // begäran togs emot. Den omlästa listan är beviset, och andra meningen pekar
        // på den i stället för att påstå ett resultat vi inte fått.
        accepted: 'Borttagningen av {count} personer togs emot. Listan har lästs in på nytt.',
      },
      // UC-BULK-04b — lägg de markerade personerna i en grupp.
      //
      // ⚠ INGEN AV TEXTERNA HÄR FÅR PÅSTÅ ATT PERSONERNA ÄNDRAS. Åtgärden är EN
      // PUT /groups som utökar gruppens medlemslista; ingen personpost skrivs
      // (se onAddToGroupConfirm i views/persons/person-list-view.ts). Därför står
      // gruppen som objekt i varje mening och listan läses inte om efteråt.
      addToGroup: {
        // Antalet står i knappen av samma skäl som i `delete` ovan (REQ-UX-17):
        // omfattningen är det som skiljer åtgärden från ett enstaka medlemskap.
        trigger: 'Lägg till i grupp ({count})',
        title: 'Lägg till {count} personer i en grupp',
        body:
          'De markerade personerna läggs till i gruppens medlemslista. ' +
          'Personposterna ändras inte, och listan över personer påverkas inte.',
        group: 'Grupp',
        // REQ-VAL-02 — referensen väljs i listan, den skrivs aldrig in fritt.
        groupHelper: 'Välj gruppen i listan. Referenser skrivs aldrig in fritt.',
        groupPlaceholder: 'Sök grupp',
        confirm: 'Lägg till',
        cancel: 'Avbryt',
        // {count} är antalet som FAKTISKT lades till och {group} är namnet ur den
        // post servern svarade med — aldrig väljarens etikett, som kan komma från
        // en sidhämtning som hunnit bli gammal.
        added:
          '{count} personer lades till i {group}. Det var gruppens medlemslista som ' +
          'utökades — personposterna ändrades inte.',
        // Samma sak när några av de markerade redan var medlemmar: de utelämnas ur
        // {count} och redovisas som {skipped} i stället för att tigas bort.
        addedSomeSkipped:
          '{count} personer lades till i {group}. {skipped} var redan medlemmar och ' +
          'lämnades orörda. Det var gruppens medlemslista som utökades — ' +
          'personposterna ändrades inte.',
        // Alla markerade var redan medlemmar: ingenting skickades, så ingenting
        // påstås heller. Visas som en stillsam notis i dialogen, inte som ett fel.
        alreadyMembers: 'Alla markerade personer är redan medlemmar i {group}. Inget skickades.',
      },
    },
    columns: {
      familyName: 'Efternamn',
      givenName: 'Förnamn',
      civicNo: 'Personnummer',
      eppn: 'EPPN',
    },
    search: {
      label: 'Sök',
      placeholder: 'Sök på namn, personnummer eller EPPN',
      helper: 'Söker på servern efter namn, personnummer eller EPPN',
    },
    badges: {
      protected: 'Skyddad identitet',
      student: 'Elev',
    },
    // securityMarking enum VALUES stay exact Swedish literals (REQ-UX-13); only
    // these labels are localised.
    securityMarking: {
      Ingen: 'Ingen',
      Sekretessmarkering: 'Sekretessmarkering',
      'Skyddad folkbokföring': 'Skyddad folkbokföring',
    },
    // email.type enum labels (values stay exact literals).
    emailType: {
      Privat: 'Privat',
      'Skola elev': 'Skola elev',
      'Skola personal': 'Skola personal',
      'Arbete övrigt': 'Arbete övrigt',
    },
    // SchoolTypesEnum labels (REQ-UX-13): the KEYS/VALUES stay the exact contract
    // literals; only these labels are localised.
    schoolType: {
      FS: 'Förskola',
      FKLASS: 'Förskoleklass',
      FTH: 'Fritidshem',
      OPPFTH: 'Öppen fritidsverksamhet',
      GR: 'Grundskola',
      GRS: 'Anpassad grundskola',
      TR: 'Träningsskola',
      SP: 'Specialskola',
      SAM: 'Sameskola',
      GY: 'Gymnasieskola',
      GYS: 'Anpassad gymnasieskola',
      VUX: 'Kommunal vuxenutbildning',
      VUXSFI: 'Vuxenutbildning i svenska för invandrare',
      VUXGR: 'Vuxenutbildning på grundläggande nivå',
      VUXGY: 'Vuxenutbildning på gymnasial nivå',
      VUXSARGR: 'Anpassad vuxenutbildning på grundläggande nivå',
      VUXSARTR: 'Anpassad vuxenutbildning som träningsskola',
      VUXSARGY: 'Anpassad vuxenutbildning på gymnasial nivå',
      SFI: 'Svenska för invandrare',
      SARVUX: 'Särskild utbildning för vuxna',
      SARVUXGR: 'Särskild utbildning för vuxna på grundläggande nivå',
      SARVUXGY: 'Särskild utbildning för vuxna på gymnasial nivå',
      KU: 'Kompletterande utbildning',
      YH: 'Yrkeshögskola',
      FHS: 'Folkhögskola',
      STF: 'Studieförbund',
      KKU: 'Konst- och kulturutbildning',
      HS: 'Högskola',
      ABU: 'Arbetsmarknadsutbildning',
      AU: 'Annan utbildning',
    },
    createForm: {
      title: 'Ny person',
      breadcrumb: 'Ny person',
      givenName: 'Förnamn',
      givenNamePlaceholder: 'Anna',
      middleName: 'Mellannamn',
      familyName: 'Efternamn',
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
        value: 'Nummer',
        valuePlaceholder: 'ÅÅÅÅMMDD-NNNN',
        nationality: 'Nationalitet',
        nationalityHelper: 'ISO 3166-1 alfa-2 (t.ex. SE)',
      },
      emails: {
        legend: 'E-postadresser',
        valueLabel: 'E-postadress',
        // Renders as anna@exempel.se: `@` MUST stay escaped as {'@'} because a bare @ is
        // vue-i18n's link prefix, and the production compiler throws on it, blanking the
        // whole view (see tests/i18nMessageSyntax.spec.ts).
        valuePlaceholder: "anna{'@'}exempel.se",
        typeLabel: 'Typ',
        typePlaceholder: 'Välj typ',
        add: 'Lägg till e-postadress',
        removeLabel: 'Ta bort e-postadress',
      },
      enrolments: {
        legend: 'Inskrivningar',
        enroledAt: 'Skolenhet',
        enroledAtPlaceholder: 'Välj skolenhet',
        schoolType: 'Skolform',
        schoolTypePlaceholder: 'Välj skolform',
        schoolYear: 'Årskurs',
        schoolYearPlaceholder: '1–10',
        educationCode: 'Studievägskod',
        add: 'Lägg till inskrivning',
        removeLabel: 'Ta bort inskrivning',
        errors: {
          enroledAtRequired: 'Skolenhet krävs.',
          schoolTypeRequired: 'Skolform krävs.',
          schoolYearRange: 'Årskurs måste vara ett heltal mellan 1 och 10.',
          schoolYearRequiredForGR: 'Årskurs krävs för den valda skolformen.',
          educationCodeRequiredForGY: 'Studievägskod krävs för den valda skolformen.',
        },
      },
      // UC-X-06. The fieldset LEGEND and the checkbox LABEL are read from
      // `persons.detail.externalIdentifiers` instead of being spelled again — see the
      // note on the edit form's copy of this block.
      externalIdentifiers: {
        contextLabel: 'Kontext',
        contextPlaceholder: 'AD',
        valueLabel: 'Identifierare',
        valuePlaceholder: 'CN=anna,OU=elever',
        add: 'Lägg till extern identifierare',
        removeLabel: 'Ta bort extern identifierare',
        errors: {
          // The UI holding a line the VALIDATOR does not: person.schema.json requires the
          // keys to be present but puts no `minLength` on either string, so a
          // blank-but-present triplet is accepted 201 and stores junk.
          contextRequired: 'Kontext krävs.',
          valueRequired: 'Identifierare krävs.',
        },
      },
      securityMarkingLabel: 'Säkerhetsmarkering',
      advanced: 'Avancerat',
      id: 'Id',
      idHelper: 'Genereras automatiskt (UUID). Redigera endast om du vet vad du gör.',
      created: 'Personen registrerades',
      errors: {
        givenNameRequired: 'Förnamn krävs.',
        familyNameRequired: 'Efternamn krävs.',
        // ONE EPPN per person: the old "Minst en" ("at least one") no longer
        // describes the rule, and there is no second entry left to collide with.
        eppnRequired: 'EPPN krävs.',
        eppnFormat:
          "EPPN måste ha formen namn{'@'}domän.tld och får bara innehålla bokstäver, siffror samt . _ & = -",
        eppnLength: 'EPPN får vara högst {max} tecken.',
        civicNoRequired: 'Personnummer krävs.',
        civicNoFormat: 'Personnumret får bara innehålla siffror, "-" och "TF".',
        nationalityFormat: 'Nationalitet måste vara en ISO 3166-1 alfa-2-kod (två bokstäver).',
        civicNoWarning: 'Kontrollera personnumret — ogiltigt format eller kontrollsiffra',
        emailValueRequired: 'E-postadress krävs.',
        emailFormat: 'Ogiltig e-postadress.',
        emailTypeRequired: 'Typ krävs.',
        idFormat: 'Id måste vara ett giltigt UUID (v4).',
      },
    },
    editForm: {
      title: 'Redigera person',
      breadcrumb: 'Redigera',
      givenName: 'Förnamn',
      givenNamePlaceholder: 'Anna',
      middleName: 'Mellannamn',
      familyName: 'Efternamn',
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
          'Den här personen har {count} ytterligare EPPN i databasen. De behålls ' +
          'oförändrade när du sparar.',
      },
      civicNo: {
        legend: 'Personnummer',
        // Replace-flow copy (POLICY): the raw personnummer is never prefilled.
        change: 'Ändra personnummer',
        newValue: 'Nytt personnummer',
        valuePlaceholder: 'ÅÅÅÅMMDD-NNNN',
        cancelChange: 'Avbryt ändring',
        nationality: 'Nationalitet',
        nationalityHelper: 'ISO 3166-1 alfa-2 (t.ex. SE)',
      },
      emails: {
        legend: 'E-postadresser',
        valueLabel: 'E-postadress',
        // Renders as anna@exempel.se: `@` MUST stay escaped as {'@'} because a bare @ is
        // vue-i18n's link prefix, and the production compiler throws on it, blanking the
        // whole view (see tests/i18nMessageSyntax.spec.ts).
        valuePlaceholder: "anna{'@'}exempel.se",
        typeLabel: 'Typ',
        typePlaceholder: 'Välj typ',
        add: 'Lägg till e-postadress',
        removeLabel: 'Ta bort e-postadress',
      },
      enrolments: {
        legend: 'Inskrivningar',
        enroledAt: 'Skolenhet',
        enroledAtPlaceholder: 'Välj skolenhet',
        schoolType: 'Skolform',
        schoolTypePlaceholder: 'Välj skolform',
        schoolYear: 'Årskurs',
        schoolYearPlaceholder: '1–10',
        educationCode: 'Studievägskod',
        cancelledLabel: 'Markera inskrivningen som avbruten',
        cancelledHint: 'Avbruten',
        // Mjuk, icke-blockerande: en person är elev ELLER personal. Kontrolleras bara i klienten.
        dutyConflict:
          'Den här personen har en tjänstgöring. En person bör inte ha både tjänstgöring och aktiv inskrivning.',
        add: 'Lägg till inskrivning',
        removeLabel: 'Ta bort inskrivning',
        removeHint:
          'Tar bort inskrivningen helt från personen. Om inskrivningen är avslutad eller ' +
          'inte längre gäller, behåll den och markera den som avbruten i stället, så att ' +
          'historiken finns kvar.',
        errors: {
          enroledAtRequired: 'Skolenhet krävs.',
          schoolTypeRequired: 'Skolform krävs.',
          schoolYearRange: 'Årskurs måste vara ett heltal mellan 1 och 10.',
          schoolYearRequiredForGR: 'Årskurs krävs för den valda skolformen.',
          educationCodeRequiredForGY: 'Studievägskod krävs för den valda skolformen.',
        },
      },
      // UC-X-06. The fieldset LEGEND and the checkbox LABEL are deliberately NOT spelled
      // again here — the view reads them from `persons.detail.externalIdentifiers`, which
      // already names this collection and already words the globallyUnique flag for the
      // read-only surface. Two spellings of one concept on two screens is how a rename
      // half-lands. Only the strings a read-only view has no use for live here.
      externalIdentifiers: {
        contextLabel: 'Kontext',
        contextPlaceholder: 'AD',
        valueLabel: 'Identifierare',
        valuePlaceholder: 'CN=anna,OU=elever',
        add: 'Lägg till extern identifierare',
        removeLabel: 'Ta bort extern identifierare',
        errors: {
          // These two are the UI holding a line the VALIDATOR does not: person.schema.json
          // requires the keys to be present but puts no `minLength` on either string, so a
          // blank-but-present triplet is accepted 201 and stores junk.
          contextRequired: 'Kontext krävs.',
          valueRequired: 'Identifierare krävs.',
        },
      },
      securityMarkingLabel: 'Säkerhetsmarkering',
      metadata: 'Metadata',
      id: 'Id',
      updated: 'Personen uppdaterades',
      errors: {
        givenNameRequired: 'Förnamn krävs.',
        familyNameRequired: 'Efternamn krävs.',
        // ONE EPPN per person: the old "Minst en" ("at least one") no longer
        // describes the rule, and there is no second entry left to collide with.
        eppnRequired: 'EPPN krävs.',
        eppnFormat:
          "EPPN måste ha formen namn{'@'}domän.tld och får bara innehålla bokstäver, siffror samt . _ & = -",
        eppnLength: 'EPPN får vara högst {max} tecken.',
        civicNoRequired: 'Personnummer krävs.',
        civicNoFormat: 'Personnumret får bara innehålla siffror, "-" och "TF".',
        nationalityFormat: 'Nationalitet måste vara en ISO 3166-1 alfa-2-kod (två bokstäver).',
        civicNoWarning: 'Kontrollera personnumret — ogiltigt format eller kontrollsiffra',
        emailValueRequired: 'E-postadress krävs.',
        emailFormat: 'Ogiltig e-postadress.',
        emailTypeRequired: 'Typ krävs.',
      },
    },
    leaveConfirm: {
      title: 'Lämna utan att spara?',
      body: 'Du har osparade ändringar. Om du lämnar sidan går de förlorade.',
      confirm: 'Lämna',
      cancel: 'Stanna kvar',
    },
    // UC-PER-07 — bulk import.
    import: {
      title: 'Importera personer',
      breadcrumb: 'Importera',
      link: 'Importera',
      intro:
        'Importera flera personer från en CSV-fil: ladda ner mallen, fyll i den, ' +
        'ladda upp, koppla kolumner, kör en validering och importera i grupper.',
      assumption: 'Endast CSV stöds. Exportera till CSV från ditt elevregister.',
      template: {
        heading: '1. Ladda ner mallen',
        description:
          'Mallen innehåller rubrikraden och två exempelrader. Exakt en EPPN per ' +
          'person — ett semikolon (;) i EPPN-cellen ger ett radfel.',
        download: 'Ladda ner CSV-mall',
      },
      upload: {
        heading: '2. Ladda upp CSV-fil',
        label: 'Välj CSV-fil',
        selected: 'Vald fil: {name}',
        parseError: 'Filen kunde inte läsas som CSV.',
        empty: 'Filen innehåller inga datarader.',
      },
      mapping: {
        heading: '3. Koppla kolumner',
        description: 'Kolumner kopplas automatiskt när rubrikerna matchar mallen.',
        none: '—',
        required: 'Obligatorisk',
        missingRequired: 'Koppla obligatoriska kolumner först: {fields}',
        validate: 'Kör validering',
        fields: {
          givenName: 'Förnamn',
          middleName: 'Mellannamn',
          familyName: 'Efternamn',
          civicNo: 'Personnummer',
          nationality: 'Nationalitet',
          eduPersonPrincipalNames: 'EPPN',
          email: 'E-postadress',
          emailType: 'E-posttyp',
          securityMarking: 'Säkerhetsmarkering',
        },
      },
      preview: {
        heading: '4. Förhandsgranska & validera',
        summary: {
          valid: 'Giltiga: {count}',
          warnings: 'Varningar: {count}',
          errors: 'Fel: {count}',
        },
        columns: {
          row: 'Rad',
          name: 'Namn',
          civicNo: 'Personnummer',
        },
      },
      status: {
        valid: 'Giltig',
        warning: 'Varning',
        error: 'Fel',
        imported: 'Importerad',
        failed: 'Misslyckades',
      },
      rowErrors: {
        givenNameRequired: 'Förnamn krävs.',
        familyNameRequired: 'Efternamn krävs.',
        eppnRequired: 'EPPN krävs.',
        // Replaces the old eppnDuplicateInRow: with ONE EPPN per cell there is no
        // within-row pair to compare, so a ';' is REJECTED instead of split — the
        // first value is never silently kept (see EPPN_SEPARATOR in
        // src/utils/personImport.ts).
        eppnSingleOnly: 'Endast en EPPN är tillåten. Ta bort semikolon (;) och extra värden.',
        eppnDuplicateInFile: 'EPPN används redan på en tidigare rad.',
        eppnLength: 'EPPN får vara högst {max} tecken.',
        eppnFormat:
          "EPPN måste ha formen namn{'@'}domän.tld och får bara innehålla bokstäver, siffror samt . _ & = -",
        civicNoRequired: 'Personnummer krävs.',
        civicNoFormat: 'Personnumret får bara innehålla siffror, "-" och "TF".',
        nationalityFormat: 'Nationalitet måste vara en ISO 3166-1 alfa-2-kod (två bokstäver).',
        emailFormat: 'Ogiltig e-postadress.',
        emailTypeRequired: 'E-posttyp krävs när e-post anges.',
        emailTypeInvalid: 'Ogiltig e-posttyp.',
        securityMarkingInvalid: 'Ogiltig säkerhetsmarkering.',
      },
      rowWarnings: {
        civicNo: 'Kontrollera personnumret — ogiltigt format eller kontrollsiffra.',
      },
      run: {
        heading: '5. Importera',
        chunkSizeLabel: 'Antal per grupp',
        chunkSizeHelper: 'Mellan 10 och 500. Stora importer skickas i grupper.',
        start: 'Importera {count} personer',
        blockedByErrors: 'Åtgärda alla fel innan du importerar.',
        progress: 'Skickar grupp {current} av {total}…',
      },
      done: {
        heading: 'Import klar',
        summary: 'Skapade: {created} · Misslyckade: {failed}',
        allImported: 'Alla personer importerades.',
        someFailed:
          'Vissa grupper misslyckades. Rätta till orsaken och skicka om de misslyckade ' +
          'raderna — samma id:n återanvänds (säkert omförsök).',
        resubmit: 'Skicka om misslyckade rader',
        backToList: 'Till personer',
      },
    },
    detail: {
      title: 'Person',
      breadcrumb: 'Person',
      notFound: 'Personen kunde inte hämtas',
      back: 'Tillbaka till personer',
      edit: 'Redigera',
      delete: 'Ta bort',
      deleteConfirm: {
        title: 'Ta bort personen?',
        body: 'Du håller på att ta bort {name}. Åtgärden kan inte ångras.',
        warning:
          'Borttagningen propageras till borttagna entiteter och prenumeranter. ' +
          'Tjänstgöringar och gruppmedlemskap som refererar till den här personen kan ' +
          'bli hängande referenser.',
        label: 'Skriv {name} för att bekräfta',
        helper:
          'Skriv personens fullständiga namn exakt (skiftlägeskänsligt) för att aktivera ' +
          'borttagning.',
        confirm: 'Ta bort',
        cancel: 'Avbryt',
        deleted: 'Personen togs bort',
      },
      securityMarking: {
        notice: 'Skyddad identitet',
        body: 'Den här personen har säkerhetsmarkeringen {marking}. Personnumret visas alltid maskerat.',
      },
      civicNo: {
        title: 'Personnummer',
        reveal: 'Visa',
        nationality: 'Nationalitet: {nationality}',
      },
      eppn: {
        title: 'EPPN',
        empty: 'Inga EPPN',
      },
      emails: {
        title: 'E-postadresser',
        empty: 'Inga e-postadresser',
        // UC-INF-59 — the type chip for an email whose `type` is absent, null or empty.
        // Deliberately NOT under `persons.emailType`: src/main/resources/schema/
        // email.schema.json leaves `type` out of `required`, so this is the ABSENCE of a
        // wire value rather than one of them, and tests/i18nEnumCoverage.spec.ts sweeps that
        // namespace against `EMAIL_TYPES`. Lives with the surface that renders it
        // (src/views/persons/person-detail-view.ts).
        typeUnknown: 'Okänd typ',
      },
      enrolments: {
        title: 'Inskrivningar',
        empty: 'Inga inskrivningar',
        schoolYear: 'Årskurs {year}',
        cancelled: 'Avbruten',
        // D27 — berikningen som namnger raderna (UC-INF-48, POST /organisations/lookup).
        // `missing` märker en enskild rad vars skolenhet uppslaget frågade efter men inte
        // fick tillbaka (posten är borta); `lookupFailed` är den tysta notisen när själva
        // anropet misslyckades och därför inte säger något om någon enskild rad. PLURAL,
        // till skillnad från gruppsidans motsvarighet: här namnger ett anrop alla rader.
        missing: 'Skolenheten hittades inte',
        lookupFailed: 'Skolenheternas namn kunde inte hämtas. De kan visas som id.',
        // UC-PER-08: quiet per-row action to cancel a non-cancelled enrolment.
        cancel: 'Avbryt inskrivning',
        cancelConfirm: {
          title: 'Avbryt inskrivning?',
          body:
            'Du håller på att avbryta inskrivningen vid {name}. Eleven provisioneras ' +
            'inte längre under den skolenheten för de digitala nationella proven (DNP).',
          confirm: 'Avbryt inskrivning',
          // Distinct from the destructive confirm to avoid two "Avbryt" buttons.
          cancel: 'Behåll',
          cancelled: 'Inskrivningen avbröts',
        },
        // Tooltips that spell out the difference between the two row actions.
        cancelHint: 'Inskrivningen ligger kvar på personen, markerad som avbruten.',
        delete: 'Ta bort inskrivning',
        deleteHint: 'Inskrivningen tas bort helt från personen.',
        deleteConfirm: {
          title: 'Ta bort inskrivning?',
          body:
            'Du håller på att ta bort inskrivningen vid {name} helt från personen. Den ' +
            'finns inte kvar som avbruten och syns inte längre på personen.',
          difference:
            'Har inskrivningen bara upphört? Välj Avbryt inskrivning i stället, så ligger ' +
            'den kvar markerad som avbruten.',
          confirm: 'Ta bort inskrivning',
          cancel: 'Behåll',
          deleted: 'Inskrivningen togs bort',
        },
      },
      externalIdentifiers: {
        title: 'Externa identifierare',
        empty: 'Inga externa identifierare',
        globallyUnique: 'Globalt unik',
        notGloballyUnique: 'Ej globalt unik',
      },
    },
  },
  groups: {
    title: 'Grupper',
    // Mjuk, icke-blockerande, delas av skapa- och redigeraformuläret: Skolverkets öppna data
    // listar skolformerna för den valda skolenheten, och gruppens är inte en av dem.
    schoolTypeMismatch:
      'Enligt Skolverket har skolenheten inte skolformen {schoolType}. Den har: {schoolTypes}.',
    schoolTypesOfUnit: 'Skolenheten har enligt Skolverket: {schoolTypes}.',
    // Mjuk, icke-blockerande, delas av skapa-formuläret och medlemsredigeraren.
    membersNotEnrolled:
      'Gruppen har skolformen {schoolType}, men de här personerna saknar inskrivning i den: {persons}.',
    empty: 'Inga grupper ännu',
    emptyDescription: 'Skapa den första gruppen för att komma igång.',
    create: 'Ny grupp',
    loadMore: 'Hämta fler',
    loadedCount: 'Visar {count} rader',
    // Sorteringens räckvidd (UC-INF-09 / D1) — samma formulering som textfiltrets
    // hjälptext 'Filtrerar hämtade rader'.
    sortScope: 'Sorterar hämtade rader',
    columns: {
      displayName: 'Namn',
      groupType: 'Grupptyp',
      members: 'Medlemmar',
      modified: 'Ändrad',
    },
    // GroupTypesEnum labels (REQ-UX-13): the KEYS/VALUES stay the exact contract
    // literals; only these labels are localised.
    groupType: {
      Undervisning: 'Undervisning',
      Klass: 'Klass',
      Mentor: 'Mentorsgrupp',
      Provgrupp: 'Provgrupp',
      Schema: 'Schemagrupp',
      Avdelning: 'Avdelning',
      Personalgrupp: 'Personalgrupp',
      Övrigt: 'Övrigt',
    },
    filters: {
      groupType: 'Grupptyp',
      allTypes: 'Alla grupptyper',
      text: 'Filtrera',
      textPlaceholder: 'Namn',
      textHelper: 'Filtrerar hämtade rader',
      clear: 'Rensa filter',
    },
    detail: {
      notFound: 'Gruppen kunde inte hämtas',
      back: 'Tillbaka till grupper',
      edit: 'Redigera',
      delete: 'Ta bort',
      organisation: 'Skolenhet',
      // D27 — skolenhetschippets berikning (UC-INF-48, POST /organisations/lookup).
      // `organisationMissing` märker en referens som uppslaget frågade efter men inte
      // fick tillbaka (posten är borta); `organisationLookupFailed` är den tysta notisen
      // när själva anropet misslyckades. Samma uppdelning som `members` nedan, och samma
      // ordval som `duties.missingOrganisation` — en skolenhet heter samma sak på alla
      // skärmar. Notisen säger "kan visas som id", inte "visas som id": referensen kan
      // fortfarande bära ett inbäddat displayName, och då står namnet kvar.
      organisationMissing: 'Skolenheten hittades inte',
      organisationLookupFailed: 'Skolenhetens namn kunde inte hämtas. Den kan visas som id.',
      metadata: 'Metadata',
      id: 'Id',
      created: 'Skapad',
      modified: 'Ändrad',
      members: {
        title: 'Medlemmar ({count})',
        empty: 'Inga medlemmar',
        // UC-GRP-03 — hantera medlemmar direkt i medlemssektionen.
        manage: 'Hantera medlemmar',
        add: 'Lägg till medlem',
        addPlaceholder: 'Sök person',
        removeLabel: 'Ta bort {name}',
        duplicate: 'Personen är redan medlem',
        save: 'Spara medlemmar',
        cancel: 'Avbryt',
        saved: 'Medlemmarna uppdaterades',
        // UC-GRP-06 — medlemsuppslaget (POST /persons/lookup) är en berikning:
        // `missing` märker en medlem vars person inte kunde hämtas (uppslaget
        // utelämnar id:n det inte hittar), `lookupFailed` är den tysta notisen när
        // hela uppslaget misslyckades — sidan fungerar ändå.
        missing: 'Personen hittades inte',
        lookupFailed: 'Medlemsuppgifterna kunde inte hämtas. Namnen nedan kan vara ofullständiga.',
        // UC-INF-80 — ett medlemskap som inte pekar ut NÅGON person alls. Ett ANNAT
        // påstående än `missing` ovan: `missing` betyder "vi frågade uppslaget om en
        // person och fick inget tillbaka", det här betyder "posten nämner ingen person".
        // src/main/resources/schema/group-membership.schema.json har ingen `required`-
        // lista, så `{}` är ett giltigt medlemskap enligt kontraktet. Raden visar tankstreck
        // som namn — samma val som `personCell` i src/views/duties/duty-list-view.ts gör
        // för en tjänst utan innehavare — och den här texten säger vilket av lägena det är.
        noPerson: 'Ingen person angiven',
      },
    },
    createForm: {
      title: 'Ny grupp',
      breadcrumb: 'Ny grupp',
      displayName: 'Namn',
      displayNamePlaceholder: 'Klass 7A',
      groupType: 'Grupptyp',
      groupTypePlaceholder: 'Välj grupptyp',
      schoolType: 'Skolform',
      // UC-INF-27: skolform är OBLIGATORISK. Kravet står i
      // src/main/resources/schema/group.schema.json — den fil gatewayen validerar mot —
      // medan ingest-OpenAPI:t fortfarande säger valfritt (rättelse C9). Ingen
      // tom-platshållare och ingen rensa-knapp längre: det tomma läget är inte längre ett
      // tillstånd som kan sparas.
      // UC-INF-31: hjälptexten sa tidigare SYMPTOMET ("avvisas av API:et"), vilket lät
      // som ett API-krångel att beklaga. Den säger nu SKÄLET (D5): fältet krävs för
      // DNP-provisionering till Skolverket. Samma text på redigera-formuläret.
      schoolTypeHelper:
        'Krävs för DNP-provisionering till Skolverket. En grupp utan skolform kan inte sparas.',
      schoolTypePlaceholder: 'Välj skolform',
      organisation: 'Skolenhet',
      organisationPlaceholder: 'Sök skolenhet',
      advanced: 'Avancerat',
      id: 'Id',
      idHelper: 'Genereras automatiskt (UUID). Redigera endast om du vet vad du gör.',
      created: 'Gruppen skapades',
      errors: {
        displayNameRequired: 'Namn krävs.',
        groupTypeRequired: 'Grupptyp krävs.',
        schoolTypeRequired: 'Skolform krävs.',
        organisationRequired: 'Skolenhet krävs.',
        idFormat: 'Id måste vara ett giltigt UUID (v4).',
      },
    },
    editForm: {
      title: 'Redigera grupp',
      breadcrumb: 'Redigera',
      displayName: 'Namn',
      displayNamePlaceholder: 'Klass 7A',
      groupType: 'Grupptyp',
      groupTypePlaceholder: 'Välj grupptyp',
      schoolType: 'Skolform',
      // UC-INF-27: samma krav som på skapa-formuläret (group.schema.json, C9). En grupp
      // som lästs in UTAN skolform öppnas ogiltig och kan inte sparas förrän en väljs —
      // gatewayen skulle avvisa den PUT:en ändå, så formuläret säger det i förväg.
      // UC-INF-31: ordagrant samma hjälptext som skapa-formuläret — skälet, inte symptomet.
      schoolTypeHelper:
        'Krävs för DNP-provisionering till Skolverket. En grupp utan skolform kan inte sparas.',
      schoolTypePlaceholder: 'Välj skolform',
      organisation: 'Skolenhet',
      organisationPlaceholder: 'Sök skolenhet',
      // UC-INF-31 — formulärnivå-notisen för en grupp som LÄSTES IN utan skolform.
      //
      // Skiljer sig från fältets "Skolform krävs." på tre punkter, och alla tre behövs:
      // den säger att bristen kom med POSTEN (inte att användaren råkade tömma fältet),
      // den säger VARFÖR fältet krävs (D5: DNP-provisionering, inte "API:et avvisar"),
      // och den säger att posten måste kompletteras innan den kan sparas.
      //
      // Andra ledet i första satsen ("eller av ett annat system") är avsiktligt: posten
      // kan ha skrivits av en annan klient EFTER kravet infördes, och notisen ska inte
      // påstå något den inte kan veta. (Tidigare angavs
      // `activities.editForm.parentActivityUnresolved` som föredöme för den hållningen;
      // den nyckeln är borta — hela dess ämne, ett tvetydigt parentActivity, finns inte
      // längre — så principen står numera på egna ben här.)
      legacyIncomplete:
        'Den här gruppen saknade skolform när den lästes in — den skapades innan fältet ' +
        'blev obligatoriskt, eller av ett annat system. Skolform krävs för ' +
        'DNP-provisionering till Skolverket, så du måste välja en innan gruppen kan sparas.',
      updated: 'Gruppen uppdaterades',
      errors: {
        displayNameRequired: 'Namn krävs.',
        groupTypeRequired: 'Grupptyp krävs.',
        schoolTypeRequired: 'Skolform krävs.',
        organisationRequired: 'Skolenhet krävs.',
      },
    },
    deleteConfirm: {
      title: 'Ta bort gruppen?',
      body: 'Du håller på att ta bort {name}. Åtgärden kan inte ångras.',
      warning:
        'Borttagningen sprids till DeletedEntities och prenumeranter. Aktiviteter som ' +
        'refererar till den här gruppen kan bli hängande referenser.',
      label: 'Skriv {name} för att bekräfta',
      helper: 'Skriv gruppens namn exakt (skiftlägeskänsligt) för att aktivera borttagning.',
      confirm: 'Ta bort',
      cancel: 'Avbryt',
      deleted: 'Gruppen togs bort',
    },
    leaveConfirm: {
      title: 'Lämna utan att spara?',
      body: 'Du har osparade ändringar. Om du lämnar sidan går de förlorade.',
      confirm: 'Lämna',
      cancel: 'Stanna kvar',
    },
  },
  duties: {
    title: 'Tjänstgöringar',
    empty: 'Inga tjänstgöringar ännu',
    emptyDescription: 'Skapa den första tjänstgöringen för att komma igång.',
    create: 'Ny tjänstgöring',
    loadMore: 'Hämta fler',
    loadedCount: 'Visar {count} rader',
    // Sorteringens räckvidd (UC-INF-09 / D1) — samma formulering som textfiltrets
    // hjälptext 'Filtrerar hämtade rader'.
    sortScope: 'Sorterar hämtade rader',
    columns: {
      person: 'Person',
      dutyAt: 'Skolenhet',
      dutyRole: 'Roll',
      modified: 'Ändrad',
    },
    // DutyRoleEnum-etiketter (REQ-UX-13): NYCKLARNA/VÄRDENA är de exakta
    // kontraktsliteralerna (de är redan svenska) — bara etiketterna översätts.
    dutyRole: {
      Rektor: 'Rektor',
      Lärare: 'Lärare',
      Förskollärare: 'Förskollärare',
      Barnskötare: 'Barnskötare',
      Bibliotekarie: 'Bibliotekarie',
      Lärarassistent: 'Lärarassistent',
      Fritidspedagog: 'Fritidspedagog',
      'Annan personal': 'Annan personal',
      'Studie- och yrkesvägledare': 'Studie- och yrkesvägledare',
      Förstelärare: 'Förstelärare',
      Kurator: 'Kurator',
      Skolsköterska: 'Skolsköterska',
      Skolläkare: 'Skolläkare',
      Skolpsykolog: 'Skolpsykolog',
      'Speciallärare/specialpedagog': 'Speciallärare/specialpedagog',
      Skoladministratör: 'Skoladministratör',
      'Övrig arbetsledning': 'Övrig arbetsledning',
      'Övrig pedagogisk personal': 'Övrig pedagogisk personal',
      Förskolechef: 'Förskolechef',
    },
    filters: {
      dutyRole: 'Roll',
      allRoles: 'Alla roller',
      text: 'Filtrera',
      textPlaceholder: 'Person eller skolenhet',
      textHelper: 'Filtrerar hämtade rader',
      clear: 'Rensa filter',
    },
    // En referens som uppslaget tillfrågades om men inte returnerade (posten är
    // borttagen) — märks ut så en hängande referens inte ser ut som en vanlig rad.
    // `unresolved` är listans variant (en tabellcell rymmer bara text), de två
    // `missing*` är detaljsidans egna märkningar vid sidan av länken.
    unresolved: '{value} (hittades inte)',
    // Tyst platshållare medan uppslaget fortfarande kan förvandla ett id till ett
    // namn. Visas i stället för id:t: ett UUID säger läsaren ingenting och går inte
    // att skilja från `unresolved` ovan, som betyder att namnet aldrig gick att slå upp.
    resolving: 'Hämtar…',
    missingPerson: 'Personen hittades inte',
    missingOrganisation: 'Skolenheten hittades inte',
    noPerson: 'Ingen person',
    // Tyst notis när uppslaget (POST /persons|organisations/lookup) misslyckades:
    // raderna visas ändå, men namnen kan vara id:n.
    lookupFailed: 'Namnen kunde inte hämtas. Person och skolenhet kan visas som id.',
    // Mjuk, icke-blockerande, delas av skapa- och redigeraformuläret (se
    // persons.editForm.enrolments.dutyConflict för motsatt riktning).
    personEnrolled:
      'Den här personen har en aktiv inskrivning. En person bör inte ha både inskrivning och tjänstgöring.',
    detail: {
      notFound: 'Tjänstgöringen kunde inte hämtas',
      back: 'Tillbaka till tjänstgöringar',
      // UC-DUT-03 — sidans ENDA primära åtgärd (REQ-UX-18).
      edit: 'Redigera',
      // UC-DUT-04 — tyst sekundärknapp; den destruktiva tyngden ligger i dialogen.
      delete: 'Ta bort',
      person: 'Person',
      organisation: 'Skolenhet',
      metadata: 'Metadata',
      id: 'Id',
      created: 'Skapad',
      modified: 'Ändrad',
    },
    createForm: {
      title: 'Ny tjänstgöring',
      breadcrumb: 'Ny tjänstgöring',
      dutyAt: 'Skolenhet',
      dutyAtPlaceholder: 'Sök skolenhet',
      dutyRole: 'Roll',
      dutyRolePlaceholder: 'Välj roll',
      person: 'Person',
      personPlaceholder: 'Sök person',
      // UC-INF-27: `person` är OBLIGATORISK. Kravet står i
      // src/main/resources/schema/duty.schema.json — den fil gatewayen validerar mot —
      // medan ingest-OpenAPI:t utelämnar det (rättelse C9). Den mjuka påminnelsen om
      // "en roll utan innehavare" är BORTA: den beskrev en post som gatewayen vägrar
      // skapa, så den lotsade bara användaren in i ett 400-svar.
      personHelper: 'Krävs. En tjänstgöring utan person avvisas av API:et.',
      advanced: 'Avancerat',
      id: 'Id',
      idHelper: 'Genereras automatiskt (UUID). Redigera endast om du vet vad du gör.',
      created: 'Tjänstgöringen skapades',
      errors: {
        dutyAtRequired: 'Skolenhet krävs.',
        dutyRoleRequired: 'Roll krävs.',
        personRequired: 'Person krävs.',
        idFormat: 'Id måste vara ett giltigt UUID (v4).',
      },
    },
    editForm: {
      title: 'Redigera tjänstgöring',
      breadcrumb: 'Redigera',
      dutyAt: 'Skolenhet',
      dutyAtPlaceholder: 'Sök skolenhet',
      dutyRole: 'Roll',
      dutyRolePlaceholder: 'Välj roll',
      person: 'Person',
      personPlaceholder: 'Sök person',
      // UC-INF-27: samma krav som på skapa-formuläret (duty.schema.json, C9). Vid
      // redigering är väljarens rensning nu ett sätt att BYTA person, inte att ta bort
      // den — rensat fält blockerar sparandet. Notisen om en rensad person är borta: den
      // beskrev ett sparläge som gatewayen avvisar.
      personHelper: 'Krävs. En tjänstgöring utan person avvisas av API:et.',
      // UC-INF-31 — formulärnivå-notisen för en tjänstgöring som LÄSTES IN utan person.
      // Se groups.editForm.legacyIncomplete för resonemanget: den säger att bristen kom
      // med POSTEN, VARFÖR fältet krävs (D5: DNP-provisionering, inte "API:et avvisar")
      // och att posten måste kompletteras innan den kan sparas — tre saker som fältets
      // "Person krävs." inte säger.
      legacyIncomplete:
        'Den här tjänstgöringen saknade person när den lästes in — den skapades innan ' +
        'fältet blev obligatoriskt, eller av ett annat system. Person krävs för ' +
        'DNP-provisionering till Skolverket, så du måste välja en innan tjänstgöringen ' +
        'kan sparas.',
      updated: 'Tjänstgöringen uppdaterades',
      errors: {
        dutyAtRequired: 'Skolenhet krävs.',
        dutyRoleRequired: 'Roll krävs.',
        personRequired: 'Person krävs.',
      },
    },
    // UC-DUT-04 — samma skrivbekräftelse-grind som organisation/person/grupp
    // (REQ-UX-15), men en tjänstgöring har INGET displayName att skriva. Grinden
    // matchar därför ROLLETIKETTEN (`{role}`) — sidans egen rubrik och brödsmula,
    // härledd ur det obligatoriska `dutyRole` utan något uppslag. Rollen är inte
    // unik, men grinden finns för AVSIKTLIGHET; IDENTIFIERINGEN är kroppens jobb.
    deleteConfirm: {
      title: 'Ta bort tjänstgöringen?',
      // Kroppen säger VILKEN tjänstgöring: person och organisation som de visas på
      // sidan (samma reservordning — uppslag → inbäddat namn → id), plus rollen.
      // Två varianter eftersom `person` är valfri på en Duty (§5) — en roll utan
      // innehavare är en laglig post och får inte läsa som ett saknat namn.
      body: 'Du håller på att ta bort {role} för {person} vid {organisation}. Åtgärden kan inte ångras.',
      bodyNoPerson:
        'Du håller på att ta bort {role} utan innehavare vid {organisation}. ' +
        'Åtgärden kan inte ångras.',
      warning:
        'Borttagningen sprids till DeletedEntities och prenumeranter. Aktiviteter som ' +
        'refererar till den här tjänstgöringen som lärare kan bli hängande referenser.',
      label: 'Skriv {role} för att bekräfta',
      helper: 'Skriv rollen exakt (skiftlägeskänsligt) för att aktivera borttagning.',
      confirm: 'Ta bort',
      cancel: 'Avbryt',
      deleted: 'Tjänstgöringen togs bort',
    },
    leaveConfirm: {
      title: 'Lämna utan att spara?',
      body: 'Du har osparade ändringar. Om du lämnar sidan går de förlorade.',
      confirm: 'Lämna',
      cancel: 'Stanna kvar',
    },
  },
  activities: {
    title: 'Aktiviteter',
    empty: 'Inga aktiviteter ännu',
    // Beroendeordning (UC-X-01): en aktivitet kräver minst en grupp och en
    // organisation. Formulärets väljare säger vilken förutsättning som saknas.
    emptyDescription: 'Aktiviteter kräver minst en grupp och en skolenhet. Skapa dem först.',
    // UC-ACT-02 — listans ENDA primära åtgärd (REQ-UX-18).
    create: 'Ny aktivitet',
    loadMore: 'Hämta fler',
    loadedCount: 'Visar {count} rader',
    // Sorteringens räckvidd (UC-INF-09 / D1) — samma formulering som textfiltrets
    // hjälptext 'Filtrerar hämtade rader'.
    sortScope: 'Sorterar hämtade rader',
    columns: {
      displayName: 'Namn',
      activityType: 'Typ',
      organisation: 'Skolenhet',
      // ANTAL, inte namn: listan visar hur många grupper och lärare aktiviteten
      // har. Lärarnamn kostar två sekventiella uppslag (lärare = tjänstgöring →
      // person) och hämtas därför bara på detaljsidan.
      groups: 'Grupper',
      teachers: 'Lärare',
      modified: 'Ändrad',
    },
    // ActivityTypeEnum-etiketter (REQ-UX-13): NYCKLARNA/VÄRDENA är de exakta
    // kontraktsliteralerna (de är redan svenska) — bara etiketterna översätts.
    activityType: {
      Undervisning: 'Undervisning',
      Elevaktivitet: 'Elevaktivitet',
      Provaktivitet: 'Provaktivitet',
      Läraraktivitet: 'Läraraktivitet',
      Övrigt: 'Övrigt',
    },
    filters: {
      organisation: 'Skolenhet',
      allOrganisations: 'Alla skolenheter',
      text: 'Filtrera',
      textPlaceholder: 'Namn eller skolenhet',
      textHelper: 'Filtrerar hämtade rader',
      clear: 'Rensa filter',
    },
    // En referens som uppslaget tillfrågades om men inte returnerade (posten är
    // borttagen) — märks ut så en hängande referens inte ser ut som en vanlig rad.
    // `unresolved` är listans variant (en tabellcell rymmer bara text), detaljsidans
    // egna märkningar ligger under `detail`.
    unresolved: '{value} (hittades inte)',
    // Tyst platshållare medan uppslaget fortfarande kan förvandla ett id till ett
    // namn. Visas i stället för id:t: ett UUID säger läsaren ingenting och går inte
    // att skilja från `unresolved` ovan, som betyder att namnet aldrig gick att slå upp.
    resolving: 'Hämtar…',
    // Tyst notis när något uppslag (POST /…/lookup) misslyckades: raderna visas
    // ändå, men namnen kan vara id:n.
    lookupFailed: 'Namnen kunde inte hämtas. Referenser kan visas som id.',
    // Skolverkets öppna data med provaktiviteter (hämtas direkt av webbläsaren), delas av
    // skapa- och redigeraformuläret. Sökfältet fyller i aktivitets-id:t; ett id som saknas i
    // listan är en mjuk varning, aldrig ett blockerande fel.
    skolverket: {
      search: 'Provaktivitet hos Skolverket',
      searchPlaceholder: 'Sök på kod, t.ex. GRGRMAT01_9',
      searchHelper:
        'Från Skolverkets öppna data, uppdateras högst en gång per dygn. Ett val fyller i id:t nedan.',
      // Webbläsarens val av Skolverket-miljö (localStorage), byts i skalet. Produktion är
      // förvalt. `environment` är kontrollens aria-label; varje alternativ nämner Skolverket
      // eftersom knappen bara visar det valda alternativet.
      environment: 'Skolverkets miljö för öppna data',
      environments: {
        prod: 'Skolverket: produktion',
        test: 'Skolverket: test',
        dev: 'Skolverket: utveckling',
        custom: 'Skolverket: egen URL',
      },
      // Adressen som miljön `custom` läser från (fältets aria-label), och vad som sägs när
      // den inskrivna texten inte är en användbar adress.
      customUrl: 'Egen URL till Skolverkets öppna data',
      customUrlInvalid: 'Ange en fullständig adress som börjar med https:// eller http://.',
      unknownId: 'Id:t finns inte i Skolverkets lista över provaktiviteter. Det sparas ändå.',
      schoolUnitMismatch:
        'Provaktiviteten gäller skolformen {schoolType}, men enligt Skolverket har skolenheten: ' +
        '{schoolTypes}.',
      groupsMismatch:
        'Provaktiviteten gäller skolformen {schoolType}, men de här grupperna har en annan: {groups}.',
    },
    // UC-INF-10 — en aktivitet får inte referera till en grupp eller en tjänstgöring i en
    // ANNAN organisation än sin egen (produktbeslut: "det kan inte finnas referenser mellan
    // organisationer"). DELAD mellan skapa- och redigera-formuläret, till skillnad från
    // felmeddelandena under `createForm`/`editForm`: det är EN regel och formuleringen är
    // ordagrant densamma på båda skärmarna, så två kopior kunde bara glida ifrån varandra.
    // Samma val som `lookupFailed` ovan.
    //
    // ⚠ Reglen är BARA klientsidig. Gatewayen kontrollerar att referenser FINNS, aldrig att
    // de hör till samma organisation (`validateActivityRelationships`), så texterna får inte
    // antyda att servern hindrar något.
    orgScope: {
      // Hjälptext medan grupp-/lärarväljaren är låst. Pekar på fältet vid NAMN, eftersom
      // Organisation ligger NEDANFÖR Grupper i formuläret — användaren måste hoppa framåt.
      pickOrganisationFirst: 'Välj skolenhet först. Grupper och lärare hämtas därifrån.',
      // Ledande mening när ett organisationsbyte tömde listorna. Säger VAD som hände och
      // VARFÖR, utan att påstå att något gick fel.
      cleared:
        'Skolenheten ändrades. En aktivitet kan bara referera till grupper och ' +
        'tjänstgöringar i sin egen skolenhet, så tidigare val togs bort.',
      // En rad per lista som faktiskt tömdes — aldrig båda när bara en hade rader.
      clearedGroups: 'Valda grupper togs bort. Välj minst en grupp i den nya skolenheten.',
      clearedTeachers: 'Valda lärare togs bort. Lägg till dem igen om de ska vara kvar.',
    },
    detail: {
      notFound: 'Aktiviteten kunde inte hämtas',
      back: 'Tillbaka till aktiviteter',
      // UC-ACT-04 — sidans ENDA primära åtgärd (REQ-UX-18).
      edit: 'Redigera',
      // UC-ACT-05 — tyst sekundärknapp; den destruktiva tyngden ligger i dialogen.
      delete: 'Ta bort',
      organisation: 'Skolenhet',
      missingOrganisation: 'Skolenheten hittades inte',
      // ⚠ RUBRIKEN HETTE 'Överordnad aktivitet' och det var fel. `parentActivity` är
      // ingen hierarki: id:t kommer från Skolverket och är definierat i ett externt
      // system, så en aktivitet här har aldrig en överordnad aktivitet här. Rubriken
      // säger nu vad värdet ÄR. Trådfältets namn är oförändrat (REQ-API-00).
      parentActivity: 'Aktivitets-id hos Skolverket',
      // Bildtexten under id:t. Visas ALLTID, inte bara ibland: systemet kan aldrig slå
      // upp värdet, och en text som dök upp ibland skulle antyda att de andra gångerna
      // var ett lyckat uppslag. Den säger varifrån id:t kommer och att det inte slås upp
      // här — läsaren ska inte tro att sidan kan hämta mer om det.
      parentActivityExternal:
        'Id:t är utfärdat av Skolverket och beskriver en aktivitet i Skolverkets system. ' +
        'Koden bredvid, när den visas, hämtas från Skolverkets öppna data.',
      groups: {
        title: 'Grupper ({count})',
        // Ett LÄS-tillstånd. Sedan D33 vägrar gatewayen att SKRIVA en aktivitet utan
        // grupper (src/main/resources/schema/activity.schema.json har `minItems: 1`), men
        // en post som lagrades dessförinnan, eller av en annan klient, kan fortfarande
        // läsas tillbaka utan några, så detaljsidan namnger tillståndet rakt upp och ned
        // i stället för som ett fel.
        empty: 'Inga grupper',
        missing: 'Gruppen hittades inte',
      },
      teachers: {
        title: 'Lärare ({count})',
        empty: 'Inga lärare',
        // Sista steget i lärarens namnordning: när tjänstgöringen inte gick att slå
        // upp finns inget mänskligt namn alls. Chippet säger det i ord — id:t är en
        // TJÄNSTGÖRINGS id och skulle bara vara ett UUID där ett personnamn väntas
        // (id:t finns kvar i länken).
        unknown: 'Okänd lärare',
        // Tre skilda svar på varför ett lärarnamn saknas — en hängande
        // tjänstgöringsreferens, en tjänstgöring utan innehavare (en laglig post)
        // och en borttagen person är inte samma påstående.
        missingDuty: 'Tjänstgöringen hittades inte',
        noPerson: 'Ingen innehavare',
        missingPerson: 'Personen hittades inte',
      },
      metadata: 'Metadata',
      id: 'Id',
      created: 'Skapad',
      modified: 'Ändrad',
    },
    createForm: {
      title: 'Ny aktivitet',
      breadcrumb: 'Ny aktivitet',
      displayName: 'Namn',
      displayNamePlaceholder: 'T.ex. Matematik 7A',
      // Fleranvalsredigeraren (UC-GRP-03-formen): väljaren lägger till EN grupp i
      // taget och raderna under är det som skickas.
      groups: 'Grupper',
      groupsPlaceholder: 'Sök grupp',
      // D33 — minst en grupp KRÄVS (ersätter D26, där en tom lista bara varnade).
      // Hjälptexten anger regeln eftersom koden upprätthåller den: `errors.groupsRequired`
      // nedan spärrar Spara, och gatewayen avvisar `groups: []` eftersom
      // src/main/resources/schema/activity.schema.json har `minItems: 1`.
      // D34 — och bara grupper av typen `Undervisning` får kopplas: väljaren är avgränsad
      // till den typen på servern (`ACTIVITY_GROUP_TYPE` i vyn), så hjälptexten förklarar
      // varför listan inte innehåller något annat.
      groupsHelper:
        'Endast undervisningsgrupper kan kopplas. Minst en grupp krävs. Lägg till grupper en i taget.',
      groupsDuplicate: 'Gruppen är redan tillagd.',
      groupsRemoveLabel: 'Ta bort {name}',
      organisation: 'Skolenhet',
      organisationPlaceholder: 'Sök skolenhet',
      activityType: 'Typ',
      activityTypePlaceholder: 'Välj typ',
      // UC-INF-27: typ är OBLIGATORISK. Kravet står i
      // src/main/resources/schema/activity.schema.json — den fil gatewayen validerar mot —
      // medan ingest-OpenAPI:t säger valfritt (rättelse C9). Rensa-knappen är borta: ett
      // tomt fält är inte längre ett sparbart tillstånd.
      activityTypeHelper: 'Krävs. En aktivitet utan typ avvisas av API:et.',
      // En lärare är en referens till en TJÄNSTGÖRING, inte till en person
      // (`teachers` är DutyAssignment[]). Hjälptexten säger det, eftersom
      // väljarens rader namnges efter tjänstgöringens innehavare.
      teachers: 'Lärare',
      teachersPlaceholder: 'Sök tjänstgöring',
      teachersHelper: 'Valfri. En lärare är en tjänstgöring, inte en person.',
      teachersDuplicate: 'Tjänstgöringen är redan tillagd.',
      teachersRemoveLabel: 'Ta bort {name}',
      // ⚠ TEXTERNA BESKREV TVÅ INNEBÖRDER OCH TVÅ INMATNINGSVÄGAR. Det var fel.
      // `parentActivity` kommer från Skolverket och är ett id definierat i ett EXTERNT
      // system — det pekar aldrig på en aktivitet i det här systemet. Därför finns ingen
      // väljare, ingen "Välj en aktivitet i stället", ingen avslöjningsknapp och inget
      // "extern"-tillägg som skiljer den ena vägen från den andra: ett fält, en text.
      //
      // Fältet är OBLIGATORISKT (src/main/resources/schema/activity.schema.json, som
      // ingest-OpenAPI:t motsäger — C9), och id:t är ett UUID. Det senare är inget
      // förbehåll från vår sida utan en egenskap hos Skolverkets id:n, och gatewayen
      // kräver `format: "uuid"` (object-reference.schema.json) — den svarar 400 på allt
      // annat. Hjälptexten säger båda sakerna rakt ut, plus det som INTE kontrolleras.
      parentActivity: 'Aktivitets-id hos Skolverket',
      parentActivityPlaceholder: 'Klistra in id:t (UUID)',
      parentActivityHelper:
        'Krävs. Id:t utfärdas av Skolverket och är ett UUID. Välj aktiviteten i sökfältet ' +
        'ovan, eller klistra in id:t. Ett id som inte finns i Skolverkets lista sparas ' +
        'ändå, med en varning när listan kunde hämtas.',
      advanced: 'Avancerat',
      id: 'Id',
      idHelper: 'Genereras automatiskt (UUID). Redigera endast om du vet vad du gör.',
      created: 'Aktiviteten skapades',
      errors: {
        displayNameRequired: 'Namn krävs.',
        groupsRequired: 'Minst en grupp krävs.',
        organisationRequired: 'Skolenhet krävs.',
        activityTypeRequired: 'Typ krävs.',
        // ⚠ MEDDELANDET NAMNGAV TVÅ VÄGAR ("Välj en aktivitet i listan, eller ange id
        // för …"). Det finns bara en, och listan fanns aldrig.
        parentActivityRequired: 'Aktivitets-id hos Skolverket krävs.',
        idFormat: 'Id måste vara ett giltigt UUID (v4).',
        // INTE v4 — till skillnad från `idFormat` ovan. Det id:t genererar vi själva
        // (newUuid i utils/uuid.ts, alltid v4); det här kommer från Skolverket och kontraktet
        // kräver bara `format: uuid` för ObjectReference.id, utan versionskrav — så säger
        // både src/main/resources/schema/object-reference.schema.json (den fil gatewayen
        // validerar mot) och ingest-OpenAPI:t. Nyckeln hette `parentActivityExternalFormat`
        // när fältet hade två inmatningsvägar; suffixet skilde den ena från den andra och
        // har ingen motsvarighet längre.
        parentActivityFormat: 'Id måste vara ett giltigt UUID.',
      },
    },
    editForm: {
      title: 'Redigera aktivitet',
      breadcrumb: 'Redigera',
      displayName: 'Namn',
      displayNamePlaceholder: 'T.ex. Matematik 7A',
      groups: 'Grupper',
      groupsPlaceholder: 'Sök grupp',
      // D33 — minst en grupp KRÄVS (ersätter D26, där en tom lista bara varnade). Att ta
      // bort den sista gruppen spärrar sparandet tills en läggs till igen;
      // `errors.groupsRequired` nedan säger det i samma ögonblick, och gatewayen avvisar
      // `groups: []` eftersom src/main/resources/schema/activity.schema.json har
      // `minItems: 1`.
      // D34 — och bara grupper av typen `Undervisning` får kopplas; se skapa-formulärets text.
      groupsHelper:
        'Endast undervisningsgrupper kan kopplas. Minst en grupp krävs. Lägg till grupper en i taget.',
      groupsDuplicate: 'Gruppen är redan tillagd.',
      groupsRemoveLabel: 'Ta bort {name}',
      organisation: 'Skolenhet',
      organisationPlaceholder: 'Sök skolenhet',
      activityType: 'Typ',
      activityTypePlaceholder: 'Välj typ',
      // UC-INF-27: samma krav som på skapa-formuläret (activity.schema.json, C9).
      // Hjälptexten pekade tidigare på rensningen; rensningen finns inte längre, eftersom
      // en aktivitet utan typ inte kan sparas. En aktivitet som lästs in UTAN typ öppnas
      // ogiltig och kan inte sparas förrän en väljs — gatewayen skulle avvisa den ändå.
      activityTypeHelper: 'Krävs. En aktivitet utan typ avvisas av API:et.',
      teachers: 'Lärare',
      teachersPlaceholder: 'Sök tjänstgöring',
      teachersHelper:
        'Valfri. En lärare är en tjänstgöring, inte en person. Ta bort alla rader för att spara aktiviteten utan lärare.',
      teachersDuplicate: 'Tjänstgöringen är redan tillagd.',
      teachersRemoveLabel: 'Ta bort {name}',
      // Samma enda fält som på skapa-formuläret, samma krav (UC-INF-27,
      // activity.schema.json — C9). ⚠ Här fanns tidigare en väljare, en avslöjningsknapp,
      // en separat "extern"-etikett och en notis (`parentActivityUnresolved`) som beskrev
      // ett laddat id som TVETYDIGT — "extern referens eller hängande lokal referens,
      // systemet kan inte avgöra vilket". Tvetydigheten fanns aldrig: id:t är Skolverkets,
      // punkt. Allt det är borta. Sista meningen nedan är det användaren behöver veta i
      // stället: att ett orört id skickas tillbaka oförändrat.
      parentActivity: 'Aktivitets-id hos Skolverket',
      parentActivityPlaceholder: 'Klistra in id:t (UUID)',
      parentActivityHelper:
        'Krävs. Id:t utfärdas av Skolverket och är ett UUID. Ett id som inte finns i ' +
        'Skolverkets lista sparas ändå, med en varning när listan kunde hämtas. Låter du ' +
        'fältet vara skickas id:t tillbaka oförändrat.',
      // UC-INF-31 — formulärnivå-notisen för en aktivitet som LÄSTES IN utan `activityType`
      // och/eller `parentActivity`. Se groups.editForm.legacyIncomplete för resonemanget.
      // Inledningen är fältneutral eftersom ett eller två fält kan saknas; raderna nedan
      // namnger dem. "ett eller flera" är avsiktligt: notisen ska vara grammatisk i båda
      // fallen utan tre textvarianter.
      legacyIncomplete:
        'Den här aktiviteten saknade ett eller flera obligatoriska fält när den lästes in ' +
        '— den skapades innan fälten blev obligatoriska, eller av ett annat system. ' +
        'Fälten krävs för DNP-provisionering till Skolverket, så de måste kompletteras ' +
        'innan aktiviteten kan sparas.',
      legacyActivityType: 'Typ: välj en typ nedan.',
      // ⚠ Raden citerade tidigare avslöja-knappens etikett ordagrant, eftersom fältets
      // andra inmatningsväg — en väljare över lokala aktiviteter — inte kunde erbjuda
      // något i ett system med en enda aktivitet. Den knappen och den väljaren finns inte
      // längre, så raden säger bara varifrån id:t hämtas. C6-varningen står kvar: formen
      // kontrolleras, innehållet inte.
      legacyParentActivity:
        'Aktivitets-id hos Skolverket: hämta id:t från Skolverkets öppna data och klistra ' +
        'in det nedan. Bara formen kontrolleras, så ett felaktigt id sparas utan varning.',
      updated: 'Aktiviteten uppdaterades',
      errors: {
        displayNameRequired: 'Namn krävs.',
        groupsRequired: 'Minst en grupp krävs.',
        // D34 — bara vid REDIGERING, för en INLÄST grupp vars typ uppslaget gav som något
        // annat än Undervisning; väljaren kan inte lägga till en sådan. `{names}` är de
        // berörda radernas namn, kommaseparerade, så användaren vet vad som ska tas bort.
        groupsWrongType: 'Endast undervisningsgrupper kan kopplas. Ta bort {names}.',
        organisationRequired: 'Skolenhet krävs.',
        activityTypeRequired: 'Typ krävs.',
        parentActivityRequired: 'Aktivitets-id hos Skolverket krävs.',
        parentActivityFormat: 'Id måste vara ett giltigt UUID.',
      },
    },
    // UC-ACT-05 — samma skrivbekräftelse-grind som organisation/person/grupp
    // (REQ-UX-15). En Activity HAR ett `displayName`, så grinden matchar namnet
    // precis som gruppens — ingen kompromiss som tjänstgöringens rolletikett behövde.
    deleteConfirm: {
      title: 'Ta bort aktiviteten?',
      // Kroppen säger VILKEN aktivitet: namnet (aktivitetens eget fält) plus
      // organisationen som den redan visas på sidan (samma reservordning —
      // uppslag → inbäddat namn → id), så ett misslyckat uppslag degraderar till
      // samma id som chippet ovan i stället för att blockera borttagningen.
      body: 'Du håller på att ta bort {name} vid {organisation}. Åtgärden kan inte ångras.',
      // ⚠ ANDRA MENINGEN ÄR BORTTAGEN, och den var det enda som skilde den här
      // varningen från de andra: "Aktiviteter som har den här aktiviteten som överordnad
      // aktivitet kan bli hängande referenser." Ingen aktivitet kan ha det —
      // `parentActivity` är Skolverkets id, inte en pekare till en aktivitet här, och
      // grupper och tjänstgöringar refererar inte tillbaka (de refereras AV aktiviteten).
      // Ingenting i den här databasen pekar alltså på en aktivitet, så det fanns ingen
      // hängande referens att varna för.
      warning: 'Borttagningen sprids till DeletedEntities och prenumeranter.',
      label: 'Skriv {name} för att bekräfta',
      helper: 'Skriv aktivitetens namn exakt (skiftlägeskänsligt) för att aktivera borttagning.',
      confirm: 'Ta bort',
      cancel: 'Avbryt',
      deleted: 'Aktiviteten togs bort',
    },
    leaveConfirm: {
      title: 'Lämna utan att spara?',
      body: 'Du har osparade ändringar. Om du lämnar sidan går de förlorade.',
      confirm: 'Lämna',
      cancel: 'Stanna kvar',
    },
  },
  // UC-INF-29 — det saknade TREDJE tillståndet (REQ-UX-06: laddar / tomt / fel) för
  // alla SJU listvyer: organisationer, personer, grupper, tjänstgöringar, aktiviteter,
  // logg och statistik. De var åtta till UC-INF-33 tog bort listan över borttagna.
  //
  // EN uppsättning ord för alla sju, av samma skäl som `relations.failed` och
  // `staleEdit` är delad: felet är en egenskap hos ANROPET, inte hos
  // entiteten, och användaren vet redan vilken lista hen står i (rubrik, brödsmula,
  // navigering). Sju varianter skulle vara sju sätt att säga samma sak — precis vad
  // REQ-UX-22 (samma tillståndsmönster över entiteterna) finns för att stoppa. Bara
  // text som NAMNGER en post hör hemma per entitet, och ingen av dessa gör det.
  //
  // ⚠ Formuleringen får inte påstå någonting om vad som finns. Det var hela defekten:
  // ett misslyckat anrop vilade på 'Inget har tagits bort än' medan två gravstenar
  // fanns. (Den vyn är borta — UC-INF-33 — men de sju som finns kvar går sönder på
  // exakt samma sätt.) Meningarna säger därför bara vad VI inte vet, och
  // `loadFailedDescription` säger den enda sak användaren inte kan räkna ut själv — att
  // det här inte är en tom lista. Ingen orsak gissas: statuskoden stod i aviseringen.
  lists: {
    loadFailed: 'Listan kunde inte hämtas',
    loadFailedDescription: 'Vi vet inte vad som finns här. Det är inte samma sak som en tom lista.',
    retry: 'Försök igen',
  },
  // UC-DUT-05 + UC-ORG-05 + UC-PER-09 / REQ-REL-01 — relationspanelerna på detaljsidorna,
  // alla sju byggda på SAMMA komponent (components/related-entities-panel.ts).
  //
  // `scope` och `failed` beskriver panelens EGET beteende och är därför delade: alla
  // panelerna hämtar en sida och degraderar likadant, så de ska säga det med
  // exakt samma ord. Bara rubriken och tomtillståndet är per panel, eftersom bara de
  // namnger vilken relation det handlar om. Samma uppdelning som `logs.related`.
  //
  // Undantaget är UC-PER-09:s två klientfiltrerade paneler: de säger något som ingen
  // serverfiltrerad panel kan säga (vad sökningen inte tittade på), så de har egna
  // `scanScope`/`emptyScanned` — se kommentaren vid `personGroups`.
  relations: {
    // Gränsens räckvidd — visas bara när svaret bar en `pageToken`, dvs. när det
    // FINNS fler. Samma tonläge som listornas 'Filtrerar/Sorterar hämtade rader':
    // påstående först, skäl sedan. Nämner medvetet ingen listvy att gå till:
    // listvyernas filter är komponenttillstånd, inte URL-parametrar, så en länk dit
    // skulle visa den OFILTRERADE listan — ett löfte som inte håller.
    scope:
      'Visar de {count} första posterna — panelen hämtar bara en sida, så fler kan ' +
      'finnas. Ordningen är serverns; det finns ingen sortering att fråga efter.',
    // Tyst notis vid misslyckad läsning: ersätter tomtillståndet, eftersom vi inte
    // vet om posten har relationer eller inte. Ingen toast (panelen är sekundär —
    // posten är sidan, och den fungerar fortfarande).
    failed: 'Posterna kunde inte hämtas. Panelen kan sakna relaterade poster.',
    // UC-DUT-05 — aktiviteter som tjänstgöringen undervisar
    // (GET /activities?teacher={dutyId}).
    dutyActivities: {
      title: 'Aktiviteter som undervisas',
      empty: 'Inga aktiviteter undervisas av den här tjänstgöringen',
    },
    // UC-ORG-05 — de tre panelerna under en organisation. Varje panel är ETT
    // standardfilter (`?organisation={id}`) och laddar oberoende av de andra.
    organisationGroups: {
      title: 'Grupper',
      empty: 'Inga grupper i den här skolenheten',
    },
    organisationDuties: {
      title: 'Tjänstgöringar',
      empty: 'Inga tjänstgöringar i den här skolenheten',
    },
    organisationActivities: {
      title: 'Aktiviteter',
      empty: 'Inga aktiviteter i den här skolenheten',
    },
    // Fjärde panelen: personer INSKRIVNA i skolenheten, via standardens
    // `relationship.organisation` med `relationship.entity.type=enrolment` — ett serverfilter,
    // så inga rader betyder verkligen inga rader. Personal nås via tjänstgöringspanelen.
    organisationEnrolments: {
      title: 'Inskrivna elever',
      empty: 'Inga inskrivna elever i den här skolenheten',
    },
    // UC-PER-09 — de tre panelerna under en person. BARA den första är ett serverfilter:
    // `?member=` finns inte i ingest-kontraktet och /persons/{id} tar inga query-
    // parametrar alls (rättelse C4), så de två andra hämtar en sida och filtrerar i
    // klienten (beslut D2). Se person-detail-view.ts för hela resonemanget.
    personDuties: {
      title: 'Tjänstgöringar',
      // Serverfiltrerat (`?person={id}`): inga rader betyder verkligen inga rader, så
      // det här är ett påstående om personen — och panelen får ingen sökreservation.
      empty: 'Inga tjänstgöringar för den här personen',
    },
    // ⚠ `emptyScanned` och `scanScope` finns BARA på de två klientfiltrerade panelerna,
    // och de är per panel — inte delade som `scope`/`failed` — eftersom var och en måste
    // namnge vilket serverfilter som saknas i just dess samling. Talet de rapporterar är
    // antalet GENOMSÖKTA poster, inte antalet visade rader: hur många som blev kvar efter
    // vårt filter säger ingenting om vad vi aldrig tittade på.
    personGroups: {
      title: 'Gruppmedlemskap',
      // Sökningen nådde slutet av /groups: personen är inte medlem i någon grupp.
      empty: 'Inga gruppmedlemskap för den här personen',
      // Sökningen var begränsad: det enda ärliga påståendet handlar om fönstret vi
      // tittade i. Att använda `empty` här vore en lögn.
      emptyScanned: 'Inga gruppmedlemskap bland de {count} grupper som hämtades',
      scanScope:
        'Söker bara bland de {count} grupper som hämtades — /groups har inget filter ' +
        'för person, så fler medlemskap kan finnas.',
    },
    personActivities: {
      title: 'Aktiviteter',
      // Namnger GRUNDEN (personens grupper), eftersom det är den enda väg kontraktet
      // erbjuder från person till aktivitet. Aktiviteter som personen UNDERVISAR nås via
      // tjänstgöringen (UC-DUT-05), inte härifrån.
      empty: 'Inga aktiviteter i personens grupper',
      // Två gränser kan dölja en träff här: sidan av /activities OCH sidan av /groups som
      // panelen ovan sökte i. {count} är hämtade aktiviteter — 0 när inga grupper hittades
      // och panelen därför hoppade över anropet helt.
      emptyScanned:
        'Inga aktiviteter i de grupper som hittades — sökningen omfattade {count} ' +
        'hämtade aktiviteter',
      scanScope:
        'Söker bara i de grupper panelen ovan hittade och bland {count} hämtade ' +
        'aktiviteter — /activities har inget filter för person, så fler kan finnas.',
    },
  },
  // UC-INF-41 — etiketter för kontraktsenumar som är delat ordförråd, inte någon enskild
  // funktions kopia. Båda katalogerna nedan läses från tre håll samtidigt (Övervakningens
  // logg- och statistikvyer, skalets märke för felinkorgen, och panelen för relaterade
  // loggposter på de fem detaljvyerna), så en funktionsnamnrymd gjorde att en ändring av
  // "loggetiketterna" i tysthet ändrade skalets märke.
  //
  // I BÅDA katalogerna är NYCKLARNA wire-literalerna, ordagrant, och bara etiketterna
  // översätts (REQ-UX-13) — samma regel som `duties.dutyRole` och
  // `activities.activityType`, som blir kvar eftersom var och en har en enda ägande
  // funktion. Literalerna kommer från src/main/resources/openapi/ingest/openapi/openapi.yml
  // (det schema gatewayen validerar mot): `EndPointsEnum` för resurstyperna och den
  // inbäddade enumen i `LogEntry.severityLevel` för nivåerna. Att byta namn på en nyckel
  // här är inte ett namnbyte — det är en uppslagning som missar och renderar den råa
  // nyckelvägen.
  enums: {
    severityLevel: {
      Info: 'Info',
      Warning: 'Varning',
      Error: 'Fel',
    },
    resourceType: {
      Activity: 'Aktivitet',
      Duty: 'Tjänstgöring',
      Group: 'Grupp',
      Person: 'Person',
      Organisation: 'Skolenhet',
    },
  },
  // UC-MON-01 — provisioningsloggar (Epic F). Läsvy: inga skrivningar, inga
  // primärknappar (REQ-UX-18 → noll här).
  logs: {
    title: 'Provisioneringsloggar',
    empty: 'Inga loggposter ännu',
    emptyDescription:
      'Loggposter skapas när Skolverkets klient rapporterar provisioneringshändelser.',
    // När filtret döljer alla HÄMTADE rader — en annan sak än att loggen är tom.
    noMatches: 'Inga loggposter matchar filtret',
    loadMore: 'Hämta fler',
    loadedCount: 'Visar {count} rader',
    // Sorteringens räckvidd (UC-INF-09 / D1) — samma formulering som filtrets
    // hjälptext 'Filtrerar hämtade rader'.
    sortScope: 'Sorterar hämtade rader',
    // Filtrets räckvidd, med skälet: /log tar bara `limit` och `pageToken`, så det
    // FINNS inget serverfilter för allvarlighetsgrad att fråga.
    filterScope:
      'Filtrerar hämtade rader — /log har inget filter för allvarlighetsgrad, så fler ' +
      'träffar kan finnas på sidor som inte hämtats än.',
    columns: {
      severityLevel: 'Nivå',
      message: 'Meddelande',
      resourceType: 'Resurstyp',
      resourceId: 'Resurs-id',
      // Nyckeln behåller kontraktets felstavning (`timeOfOccurance`) med flit — det
      // är fältnamnet i src/main/resources/openapi/ingest/openapi/openapi.yml, det
      // schema gatewayen validerar mot.
      timeOfOccurance: 'Tidpunkt',
    },
    filters: {
      severityLevel: 'Nivå',
      allLevels: 'Alla nivåer',
      severityHelper: 'Filtrerar hämtade rader',
      clear: 'Rensa filter',
    },
    // UC-MON-04 / REQ-REL-03 — panelen "Relaterade loggposter" på alla fem
    // detaljvyer. Bor under `logs` eftersom panelens ämne ÄR loggen; nivåetiketterna
    // kommer från de delade `enums.severityLevel.*` (UC-INF-41).
    related: {
      title: 'Relaterade loggposter',
      // Sökningen nådde slutet av loggen (ingen `pageToken`): posten HAR inga
      // loggposter. Exakt formuleringen UC-MON-04:s acceptanskriterium ber om.
      empty: 'Inga relaterade loggposter',
      // Sökningen var begränsad: det enda ärliga påståendet handlar om fönstret vi
      // tittade i, inte om posten. Att använda `empty` här vore oärligt.
      emptyBounded: 'Inga relaterade loggposter bland de {count} senaste loggposterna',
      // Sökningens räckvidd, med skälet — samma tonläge som listornas
      // 'Filtrerar/Sorterar hämtade rader'. /log tar bara `limit` och `pageToken`,
      // så det FINNS inget serverfilter för resourceId att fråga. Nämner medvetet
      // INTE Övervakning: `viewAll`-länken nedanför är vägen dit, och panelen ska
      // inte säga samma sak två gånger.
      scanScope:
        'Söker bara i de {count} senaste loggposterna — /log har inget filter för ' +
        'resourceId, så äldre träffar kan finnas.',
      // REQ-REL-03: länken till hela loggen. Pekar på `monitoring` utan `?tab=`,
      // eftersom loggfliken är standardfliken (se monitoring-view.ts).
      viewAll: 'Visa alla loggposter i Övervakning',
      // Tyst notis vid misslyckad läsning: ersätter tomtillståndet, eftersom vi inte
      // vet om posten har loggposter eller inte. Ingen toast (panelen är sekundär).
      failed: 'Loggposterna kunde inte hämtas. Panelen kan sakna relaterade poster.',
    },
    // UC-MON-05 — navmärket och inkorgen för nya Fel. Bor under `logs` av samma skäl
    // som `related` — ämnet är loggen — och den renderar de delade etiketterna
    // `enums.severityLevel.*` och `enums.resourceType.*`.
    inbox: {
      // Ordet intill siffran i märket. Antalet bärs som TEXT, aldrig av färgen ensam.
      badge: 'nya fel',
      // Märkets tillgängliga namn: säger vad siffran betyder och INNEHÅLLER den
      // synliga texten ('{count} nya fel'), så de två aldrig säger olika saker.
      badgeLabel: '{count} nya fel i provisioneringsloggen',
      title: 'Nya provisioneringsfel',
      // Nås bara om fönstret töms medan panelen är öppen (en oläst post kan tryckas ut
      // av nyare) — därför detta och inte 'inga fel'.
      empty: 'Inga olästa fel kvar i det bevakade fönstret',
      // Fönstrets räckvidd, med skälet — samma tonläge som listornas 'Filtrerar
      // hämtade rader'. /log har inget filter för allvarlighetsgrad, så de {count}
      // senaste posterna gäller ALLA nivåer och äldre fel kan finnas.
      scanScope:
        'Bevakar bara de {count} senaste loggposterna — /log har inget filter för ' +
        'allvarlighetsgrad, så äldre fel kan finnas.',
      // Misslyckad avfrågning: räknaren står kvar på senast kända värde. Ingen toast —
      // läsningen upprepas på en timer, så en toast per fel vore en toast-storm.
      failed: 'Loggposterna kunde inte hämtas. Räknaren kan vara inaktuell.',
      // Vägen till hela loggen. Samma formulering som `related.viewAll`, men en egen
      // nyckel: katalogen namnrymdas per yta, och navmärkets text ska inte ändras för
      // att detaljvyns panel gör det.
      viewAll: 'Visa alla loggposter i Övervakning',
    },
  },
  // Flikskalet för Övervakning (Epic F). En navpost per epik (REQ-UX-10), så epikens
  // andra vy bor i en flik inuti posten — inte i en egen navpost.
  monitoring: {
    tabsLabel: 'Övervakningsvyer',
    tabs: {
      logs: 'Loggar',
      statistics: 'Statistik',
      // Ingen `deleted`-flik. UC-MON-03 är återkallad (UC-INF-33) — se monitoring-view.ts.
    },
  },
  statistics: {
    title: 'Synkroniseringsstatistik',
    empty: 'Ingen statistik ännu',
    emptyDescription: 'Statistik skapas när Skolverkets klient rapporterar en synkronisering.',
    loadMore: 'Hämta fler',
    loadedCount: 'Visar {count} rader',
    // Sorteringens räckvidd (UC-INF-09 / D1) — samma formulering som logglistan.
    sortScope: 'Sorterar hämtade rader',
    // Diagrammets räckvidd, av samma skäl: /statistics tar bara `limit` och
    // `pageToken`, så det finns ingen serversumma att fråga efter.
    chartScope: 'Diagrammet summerar bara hämtade rader.',
    columns: {
      resourceType: 'Resurstyp',
      newCount: 'Nya',
      updatedCount: 'Uppdaterade',
      deletedCount: 'Borttagna',
      // Nyckeln behåller kontraktets felstavning (`timeOfOccurance`) med flit — det
      // är fältnamnet i src/main/resources/openapi/ingest/openapi/openapi.yml, det
      // schema gatewayen validerar mot.
      timeOfOccurance: 'Tidpunkt',
    },
    chart: {
      title: 'Summa per resurstyp',
      // Staplarnas etiketter — samma ord som kolumnrubrikerna, eftersom det är samma
      // tre fält. Nycklarna ÄR kontraktets fältnamn.
      kind: {
        newCount: 'Nya',
        updatedCount: 'Uppdaterade',
        deletedCount: 'Borttagna',
      },
      window: 'Summerar hämtade rader, {from} – {to}.',
      windowUnknown: 'Summerar hämtade rader. Ingen rad har en tidpunkt.',
      // `timeOfOccurance` är valfritt i kontraktet. Raderna utan tidpunkt räknas med
      // i summorna (deras antal är riktiga) men kan inte ligga i tidsspannet ovan, så
      // antalet sägs ut i stället för att spannet ska låta som att det täcker dem.
      untimed: 'Rader utan tidpunkt: {count}. De ingår i summorna men inte i tidsspannet.',
    },
  },
  // Shared copy for the ONE reference picker (UC-X-01, REQ-VAL-03). Entity-neutral
  // so every picker (organisation / person / group / duty / activity) reads the same.
  picker: {
    open: 'Öppna listan',
    clear: 'Rensa valet',
    searching: 'Söker…',
    noHits: 'Inga träffar',
    loadMore: 'Hämta fler',
    failed: 'Kunde inte hämta alternativ.',
    retry: 'Försök igen',
    // UC-INF-22 — ett värde ÄR valt men namnet är okänt, så id:t visas i stället för
    // ingenting. Texten PÅSTÅR ingenting om varför: väljaren används för alla
    // referensfält och ett uppslag kan missa av flera skäl (se `unresolvedId` i
    // reference-picker.ts) — den kan alltså varken säga "hittades inte" eller peka ut en
    // enda orsak. ⚠ Tidigare angavs UC-ACT-03/C7:s tvetydighet extern-eller-hängande som
    // exempel; `parentActivity` har ingen väljare längre, så det fallet hör inte hit.
    unresolvedSelection:
      'Ett värde är valt, men namnet kunde inte hämtas. Id:t visas i stället så att det går att kontrollera.',
    // Dependency-order empty state: names the prerequisite that must exist first.
    prerequisite: {
      organisation: 'Skapa en skolenhet först.',
      person: 'Skapa en person först.',
      group: 'Skapa en grupp först.',
      duty: 'Skapa en tjänstgöring först.',
      // Fortfarande ingen `activity`-nyckel, och nu av ett enklare skäl än förut: det
      // finns ingen aktivitetsväljare kvar att ge ett tomt läge. `activitySource()` i
      // src/components/pickerSources.ts tjänade bara `parentActivity`, och det fältet är
      // ett Skolverket-id som ingen väljare någonsin kan erbjuda — både källan och
      // resonemanget om rundgång ("skapa en aktivitet först" skulle kräva en aktivitet
      // till) är borta med den. Kravet står på FÄLTET
      // (activities.*.parentActivityHelper och errors.parentActivityRequired).
    },
    create: {
      organisation: 'Skapa skolenhet',
      person: 'Skapa person',
      group: 'Skapa grupp',
      duty: 'Skapa tjänstgöring',
    },
  },
  errors: {
    generic: 'Något gick fel. Försök igen.',
    withStatus: 'Åtgärden misslyckades (HTTP {status}).',
    // UC-INF-26 — servern svarade aldrig inom klientens tidsgräns. TVÅ nycklar, inte
    // en: en läsning ändrade ingenting, så "försök igen" är ofarligt råd. En SKRIVNING
    // som tar timeout är DÄREMOT tvetydig — att avbryta anropet ångrar inte det som
    // servern kanske redan hunnit utföra — så den texten får varken lova att
    // ändringen sparades eller påstå att den gick förlorad, och den får inte locka
    // till ett blint omförsök som kan utföra samma skrivning två gånger.
    timeout: 'Servern svarade inte i tid. Försök igen.',
    timeoutWrite:
      'Servern svarade inte i tid. Ändringen kan redan ha utförts — läs in sidan igen ' +
      'och kontrollera innan du försöker på nytt.',
  },
  // UC-INF-46 — appens GENERELLA "sidan finns inte", på appnivå och inte per entitet.
  //
  // ⚠ De fem `<entitet>.detail.notFound`-texterna kan INTE återanvändas här, och det är
  // inte en detalj: de handlar om en POST som inte kunde hämtas ("Organisationen kunde
  // inte hämtas") och det finns en per entitet. Den här handlar om en ADRESS som inte
  // motsvarar någon sida alls. Ingen av dem kan ersätta den andra utan att ljuga om
  // vad som hände.
  //
  // ⚠ Får inte påstå mer än vi vet. Routern vet bara att ingen route matchade — den kan
  // inte skilja en felstavad adress från ett bokmärke till en skärm som tagits bort,
  // eller från en post som raderats. Därför säger texten aldrig "sidan har tagits bort";
  // den säger vad som är sant (adressen motsvarar ingen sida) och pekar på vägen vidare.
  notFound: {
    message: 'Sidan finns inte',
    description:
      'Adressen motsvarar ingen sida i det här gränssnittet. Den kan vara felstavad, ' +
      'eller peka på en skärm som inte finns kvar.',
    // Namnger målet, precis som detaljvyernas 'Tillbaka till organisationer'.
    back: 'Tillbaka till översikten',
  },
  // UC-X-04 — delad kopia för alla fem redigeringsvyer (StaleEditDialog). INTE per
  // entitet: meddelandet handlar om att posten har flyttat sig, inte om vilken
  // sorts post det är. Formuleringen lovar ingenting — den säger vad vi hittade
  // och vad ett sparande skulle göra. Aldrig "din ändring kan inte skrivas över":
  // kontrollen krymper kapplöpningen, den stänger den inte.
  staleEdit: {
    title: 'Posten har ändrats',
    body: 'Någon annan har sparat den här posten sedan du öppnade den. Sparar du nu ersätts deras ändringar med dina.',
    reload: 'Läs in serverns version',
    reloadHelper: 'Dina ändringar i formuläret försvinner.',
    keepEditing: 'Fortsätt redigera',
    saveAnyway: 'Spara ändå',
    caveat:
      'Kontrollen görs precis innan sparandet och kan inte upptäcka en ändring som sker under sekunderna därefter.',
  },
  kit: {
    cancel: 'Avbryt',
    confirm: 'Bekräfta',
    save: 'Spara',
    close: 'Stäng',
    table: {
      empty: 'Det finns inget att visa här ännu.',
      actions: 'Åtgärder',
      // Etiketter för kryssrutorna i markeringskolumnen (UC-BULK-02). AppCheckbox är
      // enbart en kontroll, så namnet måste komma från aria-label.
      // "som visas", inte "alla": tabellen kan bara markera de rader som är laddade
      // just nu — se onSelectAll i data-table.ts.
      selectAll: 'Markera alla rader som visas',
      selectRow: 'Markera rad',
      // D27 — reservnamn för radlänken (`rowTo`) och BARA när första cellen är tom: en
      // <a> utan text har ett TOMT tillgängligt namn, så skärmläsaren säger "länk" och
      // inget mer. Se rowLinkLabel i components/kit/data-table.ts för varför namnet inte
      // sätts när det finns text — aria-label ersätter elementets textinnehåll.
      // Medvetet neutralt: cellen kan vara tom för att posten saknar namn, för att en
      // referens inte hunnit slås upp, eller för att uppslaget misslyckades, och detta
      // namn påstår ingetdera.
      unnamedRow: 'Rad utan namn',
    },
    toast: {
      // Läses upp före varje avisering av skärmläsaren, därför singular.
      announce: 'Avisering',
      // Landmärkets etikett. {hotkey} fylls i av reka (F8) — inte hårdkodat här.
      // "kortkommando" i stället för engelskans nakna parentes, som inte säger
      // vad tangenten gör.
      region: 'Aviseringar (kortkommando {hotkey})',
    },
  },
}

// odd-one-out — messages in two languages.
//
// EVERY string a person sees lives HERE, not in the detectors. A detector calls
// `t('key', args)` and does not know which language it is writing in. Spreading
// translations across files ends with half the output stuck in one language —
// and that is only visible to somebody who does not speak it.
//
// English is the default, because the repository goes to GitHub. `--lang pl`
// switches to Polish.
//
// WE DO NOT TRANSLATE: method names, type names, paths, finding identifiers,
// rule names or flag names. Those are data, not prose.

import { valueOf } from './args.mjs';

const argv = process.argv.slice(2);
const LANG = String(valueOf(argv, 'lang', 'en') ?? 'en').toLowerCase() === 'pl' ? 'pl' : 'en';

export const language = LANG;

/** @type {Record<string, { en: string, pl: string }>} */
const S = {
  // ---------- shared ----------
  // NO --json MEANS NO BASELINE, which is a different sentence from the one
  // this key used to carry. It said "this detector keeps no baseline": true of
  // the detector then, false now that it reads the previous run like every
  // other one. What remains is the ordinary first-run case — nowhere to write
  // this run, so nothing for the next one to compare against.
  'depsNoBaseline': {
    en: '   no --json <file>: nothing is written, so no run will ever have this one to compare against',
    pl: '   brak --json <plik>: nic nie jest zapisywane, wiec zaden przebieg nie bedzie mial tego do porownania' },
  // A FIRST RUN IS NOT THE SAME SENTENCE AS NO BASELINE AT ALL. --json was
  // given and the file has now been written; the next run will have something
  // to compare against. Saying "no --json" here would have been false.
  'depsFirstRun': {
    en: '   first run against this file: there was nothing to compare with, so everything above counts as new',
    pl: '   pierwszy przebieg wobec tego pliku: nie bylo z czym porownac, wiec wszystko powyzej liczy sie jako nowe' },
  'summaryLine': {
    en: 'summary: actionable={0}  explained={1}  notApplicable={2}  unreachable={3}',
    pl: 'podsumowanie: doDecyzji={0}  wyjasnione={1}  nieDotyczy={2}  nieodczytane={3}' },
  'summaryUnread': {
    en: '   nothing here was actionable AND something could not be read, so this run proves nothing (exit 2)',
    pl: '   nic tu nie bylo do decyzji, a czegos nie dalo sie odczytac, wiec ten przebieg niczego nie dowodzi (kod 2)' },
  'usageExitTitle': { en: 'EXIT CODES', pl: 'KODY WYJSCIA' },
  'usageExit0': { en: '  0   ran, and nothing new is actionable', pl: '  0   przebieglo, nic nowego do decyzji' },
  'usageExit1': { en: '  1   NEW deviations (with --fail-on-state: any at all)', pl: '  1   NOWE odchylenia (z --fail-on-state: jakiekolwiek)' },
  'usageExit2': { en: '  2   NOTHING was actionable AND something could not be read', pl: '  2   NIC nie bylo do decyzji, a czegos nie dalo sie odczytac' },
  'usageExit2b': { en: '      (nothing of this kind found here, a file that will not parse, a missing parser package, an internal error)', pl: '      (nie znaleziono nic dla tego detektora, plik nie do sparsowania, brak pakietu parsera, blad wewnetrzny)' },
  'missingParserDep': {
    en: 'odd-one-out: a required parser package is missing. Run npm ci.',
    pl: 'odd-one-out: brakuje wymaganego pakietu parsera. Uruchom npm ci.',
  },
  'internalError': {
    en: 'odd-one-out: internal error: {0}',
    pl: 'odd-one-out: blad wewnetrzny: {0}',
  },
  'root': { en: 'root=', pl: 'root=' },
  'settings': { en: 'settings: ', pl: 'ustawienia: ' },
  'savedRun': { en: 'run snapshot saved: {0}  (findings: {1})', pl: 'zapis przebiegu: {0}  (zgloszen: {1})' },
  'snapshotNeedsPath': {
    en: '!! --json needs the path of a file to write.',
    pl: '!! --json wymaga sciezki pliku do zapisania.',
  },
  'snapshotUnreadable': {
    en: '!! The previous run at {0} could not be read ({1}).',
    pl: '!! Poprzedniego przebiegu z {0} nie da sie odczytac ({1}).',
  },
  'snapshotUnreadableHint': {
    en: '   Everything below is reported as new, because there is nothing to compare with.',
    pl: '   Wszystko ponizej jest zgloszone jako nowe, bo nie ma z czym porownac.',
  },
  'snapshotBadVersion': {
    en: 'snapshot version {0}, expected {1}',
    pl: 'zapis w wersji {0}, oczekiwano {1}',
  },
  'snapshotWriteFailed': {
    en: '!! Could not write the run to {0}: {1}',
    pl: '!! Nie udalo sie zapisac przebiegu do {0}: {1}',
  },
  'snapshotWriteHintDir': {
    en: '   --json takes the path of a FILE to write, and that is a directory.',
    pl: '   --json przyjmuje sciezke PLIKU do zapisania, a to jest katalog.',
  },
  'nonUtf8Files': {
    en: 'Note: {0} file(s) held bytes outside UTF-8 and were read with those bytes replaced, so the result may be incomplete: {1}',
    pl: 'Uwaga: {0} plik(ow) zawieral bajty spoza UTF-8 i zostal wczytany z ich podmiana, wiec wynik moze byc niepelny: {1}',
  },
  'unreadableFiles': {
    en: 'Note: {0} file(s) could not be read, so the result may be incomplete: {1}',
    pl: 'Uwaga: nie udalo sie odczytac {0} plik(ow), wiec wynik moze byc niepelny: {1}',
  },
  'mutedByComment': { en: 'muted by comment: {0}', pl: 'wyciszone komentarzem: {0}' },
  'mutedByConfig': { en: 'muted by config file: {0}', pl: 'wyciszone plikiem konfiguracyjnym: {0}' },
  'diffVsPrevious': { en: 'diff vs previous run: NEW={0}  GONE={1}  CHANGED={2}  unchanged={3}   (--all shows the full list)', pl: 'diff wobec poprzedniego przebiegu: NOWE={0}  ZNIKNELO={1}  ZMIENIONE={2}  bez zmian={3}   (--all pokazuje cala liste)' },
  'onlyNewShown': { en: '  (shown below: new and changed only)', pl: '  (pokazane ponizej: tylko nowe i zmienione)' },
  'exclusions': { en: 'exclusions={0}', pl: 'wykluczen={0}' },
  'defaults': { en: ' (defaults)', pl: ' (domyslne)' },
  'mutes': { en: '  mutes={0}', pl: '  wyciszen={0}' },
  'noReason': { en: '(no reason given)', pl: '(bez powodu)' },

  'unknownCommand': { en: 'Unknown command: {0}', pl: 'Nieznane polecenie: {0}' },
  'unknownFormat': { en: 'Unknown --format value: {0} (supported: {1})', pl: 'Nieznana wartosc opcji: {0} (obslugiwane: {1})' },
  'sarifWriteError': { en: 'Failed to write SARIF file "{0}": {1}', pl: 'Nie udalo sie zapisac pliku SARIF "{0}": {1}' },
  'snapshotReadError': { en: 'Failed to read snapshot "{0}": {1}', pl: 'Nie udalo sie odczytac zapisu "{0}": {1}' },
  'snapshotStaleError': { en: 'Detector did not write a fresh snapshot to "{0}".', pl: 'Detektor nie zapisal swiezego zapisu w "{0}".' },
  'detectorSignalError': { en: 'Detector terminated by signal {0}', pl: 'Detektor zakonczyl sie sygnalem {0}' },
  'helpFormatSec': { en: 'OUTPUT & INTEGRATIONS', pl: 'WYJSCIE I INTEGRACJE' },
  'helpFormatOpt': { en: 'output format on standard output (default: text)', pl: 'wybor postaci wyjscia (domyslnie postac tekstowa)' },
  'helpSarifOpt': { en: 'write SARIF 2.1.0 report to file', pl: 'zapisz raport SARIF 2.1.0 do pliku' },
  'helpQuietOpt': { en: 'suppress non-essential standard output; exit codes and machine-readable formats stay the same', pl: 'ukryj poboczne komunikaty na standardowym wyjsciu; kody wyjscia i formaty maszynowe zostaja bez zmian' },
  'helpMcpOpt': { en: 'start MCP server over standard streams', pl: 'uruchom serwer na standardowych strumieniach' },
  'diffNeedsTwo': { en: 'diff needs two files: <previous.json> <current.json>', pl: 'diff wymaga dwoch plikow: <poprzedni.json> <biezacy.json>' },
  'rankNeedsOne': { en: 'rank needs at least one snapshot file', pl: 'rank wymaga co najmniej jednego pliku zapisu' },
  'legendUnknownType': { en: 'legend: Type#method = receiver type; "?" = type could not be resolved', pl: 'legenda: Typ#metoda = typ odbiornika; "?" = typu nie udalo sie ustalic' },

  // ---------- help ----------
  'helpTagline': { en: 'odd-one-out — finds places that deviate from the convention of THIS project.', pl: 'odd-one-out — szuka odstepstw od konwencji panujacej w TYM projekcie.' },
  'helpPrinciple': { en: '  Principle: N times this way, once differently. No thresholds pulled from thin air — the code is compared to the rest of this repository. It never changes files: it shows a ready-made fix to paste.', pl: '  Zasada: N razy tak, raz inaczej. Zadnych progow z sufitu — kod jest porownywany do reszty tego repozytorium. Nie zmienia plikow: pokazuje gotowa poprawke do wklejenia.' },
  'helpUsage': { en: 'USAGE', pl: 'UZYCIE' },
  'helpLangSec': { en: 'LANGUAGE', pl: 'JEZYK' },
  'helpLangEn': { en: '  --lang en   English (default)', pl: '  --lang en   angielski (domyslnie)' },
  'helpLangPl': { en: '  --lang pl   Polish', pl: '  --lang pl   polski' },
  'helpCommands': { en: 'COMMANDS', pl: 'POLECENIA' },
  'helpOptions': { en: '         options: {0}', pl: '         opcje: {0}' },
  'helpStart': { en: 'START HERE', pl: 'OD CZEGO ZACZAC' },
  'helpHowToRun': {
    en: '  Inside a clone: npx odd-one-out ... (or node bin/odd-one-out.mjs ...). After npm i -g: odd-one-out ...',
    pl: '  W sklonowanym repo: npx odd-one-out ... (albo node bin/odd-one-out.mjs ...). Po npm i -g: odd-one-out ...',
  },
  'helpReadingStab': {
    en: '  stab=1 (4/4 subsets, 4/4 cumulative) — the pattern held in every slice of the project, so it is not an artefact of one corner of it.',
    pl: '  stab=1 (4/4 subsets, 4/4 cumulative) — wzorzec trzymal sie w kazdym wycinku projektu, wiec nie jest artefaktem jednego jego zakatka.',
  },
  'helpStartJs': { en: '  JavaScript / TypeScript:', pl: '  JavaScript / TypeScript:' },
  'helpStartJava': { en: '  Java:', pl: '  Java:' },
  'helpStart1': { en: '  1. Scan and save the run:', pl: '  1. Przeskanuj i zapisz przebieg:' },
  'helpStart2': { en: '  2. Read the merged, ranked list (this is the readable output):', pl: '  2. Przeczytaj scalona liste w kolejnosci sily dowodu (to czytelne wyjscie):' },
  'helpStart3': { en: '  3. Run it again later — it will show only what is NEW since last time.', pl: '  3. Uruchom pozniej ponownie — pokaze tylko to, co NOWE od ostatniego razu.' },
  'helpExamples': { en: 'MORE EXAMPLES', pl: 'DALSZE PRZYKLADY' },
  'helpReading': { en: 'HOW TO READ THE OUTPUT', pl: 'JAK CZYTAC WYNIK' },
  'helpReading1': { en: '  sup=8/10 conf=80% odd=2  — 10 places have the antecedent, 8 of them also', pl: '  sup=8/10 conf=80% odd=2  — 10 miejsc ma poprzednik, 8 z nich ma tez' },
  'helpReading2': { en: '  have the consequent; 2 deviate. odd=1 with a high sup is the strongest signal.', pl: '  nastepnik; 2 odstaja. odd=1 przy wysokim sup to najmocniejszy sygnal.' },
  'helpReading3': { en: '  Type#method — the receiver type. "?" means the type could not be resolved.', pl: '  Typ#metoda — typ odbiornika. "?" znaczy, ze typu nie udalo sie ustalic.' },
  'helpReading4': { en: '  Reference accuracy for this class of tool (PR-Miner): 18.1% — noise is expected.', pl: '  Trafnosc referencyjna tej klasy narzedzi (PR-Miner): 18,1% — szum jest oczekiwany.' },
  'cmdJava': { en: 'Call pairs on the same receiver (PR-Miner). Rule A->B; a deviation has A but not B.', pl: 'Pary wywolan na tym samym odbiorniku (PR-Miner). Regula A->B, odstepstwo = ma A, nie ma B.' },
  'cmdDeps': { en: 'Dependencies spread inconsistently: N classes via a shared layer, K directly.', pl: 'Zaleznosci rozlozone niespojnie: N klas przez warstwe wspolna, K bezposrednio.' },
  'cmdPom': { en: 'Dead entry in dependencyManagement. Needs a tree from mvn dependency:tree.', pl: 'Martwy wpis w dependencyManagement. Wymaga drzewa z mvn dependency:tree.' },
  'cmdSql': { en: 'revoke without grant execute in the same migration.', pl: 'revoke bez grant execute w tej samej migracji.' },
  'cmdJs': { en: 'JavaScript and TypeScript: a name called like a function that the page does not know.', pl: 'JavaScript i TypeScript: nazwa wolana jak funkcja, ktorej strona nie zna.' },
  'cmdDiff': { en: 'Diff between two saved runs: what appeared, what is gone, what changed.', pl: 'Roznica miedzy dwoma zapisami: co doszlo, co zniknelo, co sie zmienilo.' },
  'cmdRank': { en: 'One ranked list across detectors — what to read first.', pl: 'Jeden ranking ponad detektorami — co czytac pierwsze.' },
  'cmdInit': { en: 'Inspect the project and write a least-privilege GitHub Actions workflow.', pl: 'Obejrzyj projekt i zapisz workflow GitHub Actions z najmniejszymi uprawnieniami.' },
  'initUnknownFlag': { en: 'Unknown init flag: {0}', pl: 'Nieznana flaga init: {0}' },
  'initTooManyArgs': { en: 'init takes at most one directory.', pl: 'init przyjmuje najwyzej jeden katalog.' },
  'initExists': { en: '{0} already exists.', pl: '{0} juz istnieje.' },
  'initExistsHint': { en: 'Re-run with --force to overwrite it, or --dry-run to print the workflow.', pl: 'Uruchom ponownie z --force, zeby nadpisac, albo z --dry-run, zeby wypisac workflow.' },
  'initWriteFailed': { en: 'Could not write {0}: {1}', pl: 'Nie udalo sie zapisac {0}: {1}' },
  'initDetected': { en: 'Detected: {0}', pl: 'Wykryto: {0}' },
  'initDetectedNone': { en: 'none', pl: 'brak' },
  'initWrote': { en: 'Wrote {0}', pl: 'Zapisano {0}' },
  'initSymlink': { en: 'Refusing to write through a symbolic link: {0}', pl: 'Odmawiam zapisu przez dowiazanie: {0}' },
  'optPomNote': { en: '(the tree must come from THE SAME pom.xml revision and profile set)', pl: '(drzewo musi pochodzic z TEJ SAMEJ rewizji pom.xml i tego samego zestawu profili)' },
  // ---------- input validation ----------
  'configUnreadable': {
    en: '!! Could not read {0}: {1}',
    pl: '!! Nie udalo sie wczytac {0}: {1}',
  },
  'configFallback': {
    en: '   Carrying on with the default settings.',
    pl: '   Ide dalej z ustawieniami domyslnymi.',
  },
  'javaUnknownScope': {
    en: 'Unknown scope: {0}. Allowed: file, method, lambda.',
    pl: 'Nieznany zasieg: {0}. Dozwolone: file, method, lambda.',
  },
  'pomUsage': {
    en: 'usage: odd-one-out pom --pom <pom.xml> --tree <deptree.txt> [more...]',
    pl: 'uzycie: odd-one-out pom --pom <pom.xml> --tree <deptree.txt> [wiecej...]',
  },
  'inputNoSuchPath': { en: 'Path does not exist: {0}', pl: 'Sciezka nie istnieje: {0}' },
  'inputNotDir': { en: 'Not a directory: {0}', pl: 'To nie jest katalog: {0}' },
  'inputNotFile': { en: 'Not a file: {0}', pl: 'To nie jest plik: {0}' },
  'inputUnreadable': { en: 'Cannot read: {0} ({1})', pl: 'Nie da sie odczytac: {0} ({1})' },
  'inputMissingArg': { en: 'Missing argument: {0}', pl: 'Brak argumentu: {0}' },
  'inputHintPath': { en: '  Check the path. Run "odd-one-out --help" for usage.', pl: '  Sprawdz sciezke. Uzycie: "odd-one-out --help".' },
  'inputHintDir': { en: '  This command expects a directory to scan, not a single file.', pl: '  To polecenie oczekuje katalogu do przeskanowania, nie pojedynczego pliku.' },
  'inputHintFile': { en: '  This command expects a file.', pl: '  To polecenie oczekuje pliku.' },

  // ---------- writing the snapshot ----------
  'saveFailed': { en: 'Cannot save the run snapshot to: {0}', pl: 'Nie da sie zapisac przebiegu do: {0}' },
  'saveReason': { en: '  Reason: {0} ({1})', pl: '  Powod: {0} ({1})' },
  'saveIsDir': { en: '  That path is a directory. Give --json a file path.', pl: '  Ta pathArg to katalog. Podaj --json sciezke pliku.' },
  'saveNoSpace': { en: '  No space left on the device.', pl: '  Brak miejsca na dysku.' },
  'saveBusy': { en: '  The file is locked by another process.', pl: '  Plik jest zablokowany przez inny proces.' },
  'saveDenied': { en: '  No permission to write there.', pl: '  Brak uprawnien do zapisu.' },

  // ---------- population ----------
  'tooLittleData': { en: 'Too little code to speak of a convention: {0} occurrences, threshold {1}.', pl: 'Za malo kodu, by mowic o konwencji: {0} wystapien, prog {1}.' },
  'tooLittleDataHint': { en: '  Nothing is reported — the tool compares code to the rest of THIS project, and there is not enough of it yet. Come back when there are {0}.', pl: '  Nic nie zglaszam — narzedzie porownuje kod do reszty TEGO projektu, a jeszcze go za malo. Wroc, gdy bedzie ich {0}.' },
  'noSourcesFound': { en: 'No {0} files found in: {1}', pl: 'Nie znalazlem plikow {0} w: {1}' },
  'noSourcesHint': { en: '  Supported: Java (java, deps), JavaScript/TypeScript and HTML (js), SQL migrations (sql), Maven pom.xml (pom). Other languages are not read.', pl: '  Obslugiwane: Java (java, deps), JavaScript/TypeScript i HTML (js), migracje SQL (sql), pom.xml Mavena (pom). Innych jezykow nie czytam.' },
  'sqlNestedHint': {
    en: '  Nested SQL files were found in: {0}. Point sql at that directory, or at a parent that contains **/migrations/*.sql',
    pl: '  Zagniezdzone pliki SQL sa w: {0}. Wskaz sql na ten katalog albo na katalog nadrzedny z **/migrations/*.sql',
  },
  'sqlUsingNested': {
    en: 'using migrations folder: {0}',
    pl: 'uzywam katalogu migracji: {0}',
  },
  'sqlMultipleFolders': {
    en: 'multiple migrations folders found; refusing to merge them:',
    pl: 'znaleziono kilka katalogow migracji; nie lacze ich w jeden schemat:',
  },

  // ---------- finding sections ----------
  'javaWhatBody': {
    en: '     {0} is not called here, although {1} of the {2} places that call {3} on the same receiver do call it. These {4} do not:',
    pl: '     {0} nie jest tu wolane, choc {1} z {2} miejsc wolajacych {3} na tym samym odbiorniku je wola. Te {4} nie:',
  },
  'javaCallsBoth': {
    en: '      calls both: {0} and {1}',
    pl: '      wola oba: {0} oraz {1}',
  },
  'javaFixWhere': {
    en: '     // {0}:{1} — in {2}, next to the call already there:',
    pl: '     // {0}:{1} — w {2}, obok wolania, ktore juz tam jest:',
  },
  'javaFixNote': {
    en: '     // check the arguments against the {0} places that do call it — the rule knows the call is missing, not what to pass to it',
    pl: '     // sprawdz argumenty wzgledem {0} miejsc, ktore je wolaja — regula wie, ze wolania brakuje, nie wie, co mu podac',
  },
  'javaMoreRules': {
    en: 'Shown: {0} of {1} rules. The whole list, ordered by strength of evidence: odd-one-out rank {2} — or --top {1} to see them all here.',
    pl: 'Pokazano: {0} z {1} regul. Cala lista w kolejnosci sily dowodu: odd-one-out rank {2} — albo --top {1}, zeby zobaczyc je tutaj.',
  },
  'secInconsistent': { en: '   WHAT IS INCONSISTENT', pl: '   CO JEST NIESPOJNE' },
  'secElsewhere': { en: '   HOW IT IS DONE ELSEWHERE', pl: '   JAK ZROBIONO W POZOSTALYCH MIEJSCACH' },
  'secFix': { en: '   READY-MADE FIX (not applied)', pl: '   GOTOWA POPRAWKA (nie zastosowana)' },
  'muteHint': { en: '     If this is deliberate, add next to it:  // odd-one-out: ok — reason', pl: '     Jesli to swiadoma decyzja — dopisz obok:  // odd-one-out: ok — powod' },

  // ---------- ranking ----------
  'rankTitle': { en: '# odd-one-out / ranking', pl: '# odd-one-out / ranking' },
  'rankSnapshots': { en: 'snapshots={0} ({1})', pl: 'zapisow={0} ({1})' },
  'rankFindings': { en: 'findings={0}', pl: 'zgloszen={0}' },
  'rankSkipped': { en: '  non-finding states skipped={0}', pl: '  pominietych stanow niebedacych zgloszeniem={0}' },
  'rankFormula': { en: 'score = 100 x conventionality x population x rarity  (ordinal, not a percentage)', pl: 'ocena = 100 x konwencja x populacja x rzadkosc  (porzadkowa, nie procent)' },
  'rankComponents': { en: '       conventionality={0}%  population={1}  outliers={2}', pl: '       konwencja={0}%  populacja={1}  odstajacych={2}' },
  'rankAlsoViolates': { en: '       same site also violates: {0}', pl: '       to samo miejsce narusza takze: {0}' },
  'rankMore': { en: '\n   ... and {0} more', pl: '\n   ... i {0} dalszych' },
  'rankAge': { en: '       age: {0}', pl: '       wiek: {0}' },
  'rankStability': { en: '       stability: {0}  ({1})', pl: '       stabilnosc: {0}  ({1})' },
  'stabApplied': { en: 'stability component: applied to {0} of {1}', pl: 'skladnik stabilnosci: zastosowany do {0} z {1}' },
  'ageSignal': { en: 'age signal: boosted {0} of {1} (deviation newer than the median of conforming lines)', pl: 'sygnal wieku: podbitych {0} z {1} (odstepstwo nowsze niz mediana linii zgodnych z wzorcem)' },
  'ageNotRepo': { en: '!! {0} is not a git repository — age signal skipped', pl: '!! {0} nie jest repozytorium git — sygnal wieku pominiety' },
  'ageNoData': { en: 'no age data', pl: 'missing danych o wieku' },
  'ageDesc': { en: 'deviation {0}, pattern (median of {1}) {2}{3}', pl: 'odstepstwo {0}, wzorzec (mediana z {1}) {2}{3}' },
  'ageNewer': { en: '  -> NEWER, boost x{0}', pl: '  -> NOWSZE, podbicie x{0}' },
  'ageNotNewer': { en: '  -> not newer, no boost', pl: '  -> nie nowsze, bez podbicia' },

  // ---------- diff ----------
  'diffTitle': { en: '# odd-one-out / diff between runs', pl: '# odd-one-out / diff miedzy uruchomieniami' },
  'diffDetector': { en: 'detector={0}  root={1}', pl: 'detektor={0}  root={1}' },
  'diffWhen': { en: 'previous={0}   now={1}', pl: 'poprzednio={0}   teraz={1}' },
  'diffWarnDetectors': { en: '!! WARNING: different detectors ({0} vs {1})', pl: '!! UWAGA: rozne detektory ({0} vs {1})' },
  'diffWarnThresholds': { en: '!! WARNING: different thresholds — [{0}] vs [{1}]. The difference may come from the thresholds, not the code.', pl: '!! UWAGA: rozne progi — [{0}] vs [{1}]. Roznica moze pochodzic z progow, nie z kodu.' },
  'diffCounts': { en: 'NEW={0}  GONE={1}  CHANGED={2}  unchanged={3}', pl: 'NOWE={0}  ZNIKNELO={1}  ZMIENIONE={2}  bez zmian={3}' },
  'diffSecNew': { en: '## NEW — appeared since the previous run', pl: '## NOWE — doszly od ostatniego przebiegu' },
  'diffSecGone': { en: '## GONE — fixed, or the code is no longer there', pl: '## ZNIKNELO — poprawione albo kodu juz nie ma' },
  'diffSecGoneHint': {
    en: '   Which of the two: open the file at the line below. Still there and now consistent — fixed. Not there — moved, renamed or deleted, and this says nothing about whether the deviation survived the move.',
    pl: '   Ktore z dwojga: otworz plik w linii ponizej. Jest i jest juz spojne — poprawione. Nie ma go — przeniesione, przemianowane albo skasowane, a to nic nie mowi o tym, czy odstepstwo przetrwalo przenosiny.',
  },
  'diffSecChanged': { en: '## CHANGED — same site, different strength of evidence', pl: '## ZMIENIONE — to samo miejsce, inna sila dowodu' },
  'diffSecUnchanged': { en: '## UNCHANGED', pl: '## BEZ ZMIAN' },
  'diffNoChange': { en: 'No change since the previous run.', pl: 'Bez zmian wzgledem poprzedniego przebiegu.' },

  // ---------- java detector ----------
  'javaTitle': { en: '# odd-one-out', pl: '# odd-one-out' },
  'javaStats': { en: 'files={0} parseErrors={1} units={2} distinctItems={3} frequent={4}', pl: 'plikow={0} bledowParsowania={1} jednostek={2} roznychPozycji={3} czestych={4}' },
  'javaParseErrors': { en: '  !! parse errors in: {0}', pl: '  !! bledy parsowania w: {0}' },
  'javaSieve': { en: 'sieve: signals [{0}]', pl: 'odsiewanie: sygnaly [{0}]' },
  'javaAccessorsDropped': {
    en: 'accessor pairs skipped: {0} rules (reading two things next to each other is not a convention; --accessors keep restores them)',
    pl: 'odsiane pary akcesorow: {0} regul (czytanie dwoch rzeczy obok siebie to nie konwencja; --accessors keep je przywraca)',
  },
  'javaRules': { en: 'scope={0}  rules(minsup={1} minconf={2} maxviol={3})={4}', pl: 'zasieg={0}  regul(minsup={1} minconf={2} maxviol={3})={4}' },
  'javaRuleHead': { en: '## [{0}] {1} -> {2}   sup={3}/{4} conf={5}% odd={6}', pl: '## [{0}] {1} -> {2}   sup={3}/{4} conf={5}% odd={6}' },
  'javaStab': { en: ' stab={0} ({1})', pl: ' stab={0} ({1})' },
  'javaStabDesc': { en: '{0}/{1} subsets, {2}/{3} cumulative', pl: '{0}/{1} podzbiorow, {2}/{3} narastajaco' },
  'javaCallsHere': { en: '      calls here: {0}', pl: '      wolania tutaj: {0}' },

  // ---------- sql detector ----------
  'sqlTitle': { en: '# odd-one-out / SQL: revoke without grant execute in the same migration', pl: '# odd-one-out / SQL: revoke bez grant execute w tej samej migracji' },
  'sqlDir': { en: 'directory={0}', pl: 'katalog={0}' },
  'sqlStats': { en: 'migrations={0}  GRANT/REVOKE statements={1}', pl: 'migracji={0}  instrukcji GRANT/REVOKE={1}' },
  'sqlPairs': { en: '(migration, function) pairs with revoke+grant in the same file={0} (distinct functions: {1})  WITHOUT GRANT={2}', pl: 'par (migracja, funkcja) z revoke+grant w tym samym pliku={0} (roznych funkcji: {1})  BEZ GRANTU={2}' },
  'sqlTooFew': { en: 'Too few revoke+grant pairs ({0}, threshold={1}) to call it a convention. Reporting nothing.', pl: 'Za malo wystapien pary revoke+grant ({0}, prog={1}), by mowic o konwencji. Nie zglaszam nic.' },
  'sqlNoDeviations': { en: 'No deviations — every migration that revokes also grants EXECUTE.', pl: 'Brak odstepstw — kazda migracja odbierajaca uprawnienia nadaje tez EXECUTE.' },
  'sqlBody1': { en: '     {0}:{1} revokes permissions and stops there:', pl: '     {0}:{1} odbiera uprawnienia i na tym konczy:' },
  'sqlBody2': { en: '     Postgres grants EXECUTE to role `public` when a function is created, so', pl: '     Postgres nadaje EXECUTE roli `public` przy tworzeniu funkcji, wiec' },
  'sqlBody3': { en: '     `revoke ... from public` takes it away from EVERY role that had it only that way —', pl: '     `revoke ... from public` zabiera je KAZDEJ roli, ktora miala je tylko tak —' },
  'sqlBody4': { en: '     including service_role. After this migration only the owner can call it.', pl: '     w tym service_role. Po tej migracji funkcje moze wolac juz tylko wlasciciel.' },
  'sqlBody5': { en: '     Pattern: {0} functions in these migrations have both revoke AND grant, this one does not.', pl: '     Wzorzec: {0} funkcji w tych migracjach ma revoke I grant, ta jedna nie.' },
  'sqlSkippedTriggers': { en: 'skipped: {0} function(s) returning trigger or event_trigger — a trigger function never needs EXECUTE', pl: 'pominietych: {0} funkcji zwracajacych trigger albo event_trigger — funkcji wyzwalacza EXECUTE nie jest potrzebne' },
  'sqlFixedSection': { en: 'FIXED IN A LATER MIGRATION ({0}) — shown, not counted', pl: 'NAPRAWIONE W POZNIEJSZEJ MIGRACJI ({0}) — wypisane, nieliczone' },
  'sqlFixedLater': { en: '       fixed by {0}', pl: '       naprawia to {0}' },
  'sqlFixedLater2': { en: '  These do not change the exit code: the fix is already in this directory. A red build over something already repaired teaches people to switch the tool off.', pl: '  Te nie zmieniaja kodu wyjscia: naprawa jest juz w tym katalogu. Czerwone budowanie na rzeczy naprawionej uczy wylaczac narzedzie.' },
  'sqlFixNew': { en: '     // a NEW migration, not an edit to {0} —', pl: '     // NOWA migracja, nie dopisek do {0} —' },
  'sqlFixNew2': { en: '     //   that one is already deployed, and Supabase remembers migrations by name.', pl: '     //   tamta jest juz wdrozona, a Supabase pamieta migracje po nazwie.' },

  // ---------- pom detector ----------
  'pomTitle': { en: '# odd-one-out / pom.xml: dead entry in dependencyManagement', pl: '# odd-one-out / pom.xml: martwy wpis w dependencyManagement' },
  'pomTrees': { en: 'trees={0} (artifacts in total: {1})', pl: 'drzewa={0} (artefaktow w sumie: {1})' },
  'pomProfiles': { en: 'profiles: {0}', pl: 'profile: {0}' },
  'pomProfilesNone': { en: 'none', pl: 'missing' },
  'pomActiveByDefault': { en: '   (* = activeByDefault)', pl: '   (* = activeByDefault)' },
  'pomCounts': { en: 'dependencyManagement entries={0}  live={1}  DEAD={2}  to check={3}', pl: 'wpisow w dependencyManagement={0}  zywych={1}  MARTWYCH={2}  do sprawdzenia={3}' },
  'pomSuspect1': { en: '!! TO CHECK (not a finding): {0}', pl: '!! DO SPRAWDZENIA (nie zgloszenie): {0}' },
  'pomSuspect2': { en: '   Not in the tree, but IS declared in <dependencies> ({0}:{1}).', pl: '   Nie ma go w drzewie, ale JEST zadeklarowany w <dependencies> ({0}:{1}).' },
  'pomSuspect3': { en: '   Most likely the tree comes from a different pom.xml revision than the one examined,', pl: '   Najpewniej drzewo pochodzi z innej rewizji pom.xml niz badana, albo profil' },
  'pomSuspect4': { en: '   or the profile was inactive during that run. Take the tree from THIS revision and repeat.', pl: '   byl nieaktywny przy tamtym przebiegu. Zdejmij drzewo z TEJ rewizji i powtorz.' },
  'pomNoDead': { en: 'No dead entries.', pl: 'Brak martwych wpisow.' },
  'pomBody1': { en: '     {0}:{1} pins the version of a dependency nobody declares.', pl: '     {0}:{1} przypina wersje zaleznosci, ktorej nikt nie deklaruje.' },
  'pomBody2': { en: '     It is not in the tree {0}.', pl: '     Nie ma jej w drzewie {0}.' },
  'pomScopeProfile': { en: '(profile {0}{1})', pl: '(profil {0}{1})' },
  'pomScopeMain': { en: '(main scope)', pl: '(zakres glowny)' },
  'pomActiveSuffix': { en: ', activeByDefault', pl: ', activeByDefault' },
  'pomInactiveSuffix': { en: ', NOT active by default', pl: ', NIEaktywny domyslnie' },
  'pomBody3': { en: '     In <dependencies> of this pom.xml: {0}. The entry does nothing.', pl: '     W <dependencies> tego pom.xml: {0}. Wpis nie robi nic.' },
  'pomYes': { en: 'present', pl: 'jest' },
  'pomNo': { en: 'ABSENT', pl: 'NIE MA' },
  'pomLive': { en: '     {0}:{1}   {2} — pinned and present in the tree{3}', pl: '     {0}:{1}   {2} — przypiete i obecne w drzewie{3}' },
  'pomAlsoDeclared': { en: ', declared in <dependencies>', pl: ', zadeklarowane w <dependencies>' },
  'pomNoComparable': { en: '     (no live entry in the same scope to compare with)', pl: '     (missing zywego wpisu w tym samym zakresie do porownania)' },
  'pomFix1': { en: '     // {0}:{1} — remove the whole block:', pl: '     // {0}:{1} — usun caly blok:' },
  'pomFix2': { en: '     // or, if this dependency WAS meant to be used, add it to <dependencies>', pl: '     // albo, jesli ta zaleznosc MIALA byc uzywana, dodaj ja do <dependencies>' },
  'pomFix3': { en: '     //   in the same profile (without <version> — dependencyManagement supplies it).', pl: '     //   w tym samym profilu (bez <version> — wersje da dependencyManagement).' },

  // ---------- js detector ----------
  'jsTitle': { en: '# odd-one-out / js: a name called like a function, defined nowhere', pl: '# odd-one-out / js: nazwa wolana jak funkcja, nigdzie niezdefiniowana' },
  'jsStats': { en: 'pages with inline scripts={0}  inline blocks={1}  script files={2}', pl: 'stron ze skryptami inline={0}  blokow inline={1}  plikow skryptowych={2}' },
  'jsRule': { en: 'rule={0}  {1}', pl: 'regula={0}  {1}' },
  'jsOrphans': { en: 'ORPHANS={0}{1}', pl: 'SIEROT={0}{1}' },
  'jsNotJudged': { en: 'NOT JUDGED={0}', pl: 'NIEOCENIONE={0}' },
  'jsNotJudgedMore': { en: '   ... and {0} more', pl: '   ... i {0} dalszych' },
  'jsBody1': { en: '     Called like a function ({0}x on this page), but the page does not know it:', pl: '     Nazwa wolana jak funkcja ({0} raz/y na tej stronie), ale strona jej nie known:' },
  'jsBody2': { en: '     no definition in its inline scripts, none of the loaded <script src> files exposes it,', pl: '     nie ma definicji w jej skryptach inline, nie wystawia jej zaden z ladowanych', },
  'jsBody3': { en: '     and it is not a built-in.', pl: '     plikow <script src>, nie jest wbudowana.' },
  'jsBody4': { en: '     The page defines {0} other names and those are all recognised.', pl: '     Strona definiuje {0} innych nazw i te sa rozpoznane.' },
  'jsFix': { en: '     Remove the call or restore the definition. If it is a leftover from a removed', pl: '     Usun wywolanie albo przywroc definitions. Jesli to pozostalosc po usunietej' },
  'jsFix2': { en: '     function — delete line {0}:{1}.', pl: '     funkcji — usun lines {0}:{1}.' },

  // ---------- deps detector ----------
  'depsTitle': { en: '# odd-one-out / category 5: dependencies spread inconsistently', pl: '# odd-one-out / kategoria 5: zaleznosci rozlozone niespojnie' },
  'depsStats': { en: 'classes={0} external ops={1} wrapped ops={2}', pl: 'klasy={0} operacji zewn.={1} operacji opakowanych={2}' },
  'depsThresholds': { en: 'thresholds: minvia={0} maxodd={1}', pl: 'progi: minvia={0} maxodd={1}' },
  'depsCounts': { en: 'divergences={0}  migrations in progress={1}  too little data={2}', pl: 'rozjazdow={0}  migracji w toku={1}  za malo danych={2}' },
  'depsNoDivergence': { en: '\n-> No divergence at these thresholds. What follows are NOT deviations —\n   they are states in which the tool has no grounds to report anything.', pl: '\n-> Zadnego rozjazdu przy tych progach. Ponizej to NIE sa odstepstwa —\n   to stany, w ktorych narzedzie nie ma podstaw, by cokolwiek zglosic.' },
  'depsNoDivergenceAlone': { en: '\n-> No divergence at these thresholds.', pl: '\n-> Zadnego rozjazdu przy tych progach.' },
  'depsHead': { en: '## [{0}] {1} — {2}: {3} classes via {4}, {5} directly', pl: '## [{0}] {1} — {2}: {3} klas przez {4}, {5} bezposrednio' },
  'depsTooFew': { en: '     Too few occurrences to speak of a convention ({0} via the layer, threshold={1}). Come back when there are {1}.', pl: '     Za malo wystapien, by mowic o konwencji ({0} przez warstwe, prog={1}). Wroc, gdy bedzie ich {1}.' },
  'depsMigration': { en: '     Both routes are common — there is nothing to call a deviation.', pl: '     Obie drogi sa liczne — nie ma czego nazwac odstepstwem.' },
  'depsMigration2': { en: '     This is not a bug to fix in one place, but an unfinished move to {0}.', pl: '     To nie blad do poprawienia punktowo, tylko niedokonczone przejscie na {0}.' },
  'depsBody': { en: '     {0}.{1} is called directly in {2} class(es), although {3} others go via {4}.', pl: '     {0}.{1} jest wolane wprost w {2} klasie/ach, choc {3} innych idzie przez {4}.' },
  'depsLayer': { en: '     layer: {0}:{1}', pl: '     warstwa: {0}:{1}' },
  'depsCheckReturn': { en: '     // check the return type — {0}', pl: '     // sprawdz zwracany typ — {0}' },
  'depsAddImport': { en: '     // add the import: import {0};', pl: '     // dołóż import: import {0};' },
};

// Exported for test/lang-check.mjs, which compares the two languages key by
// key. It reads the dictionary itself rather than matching the file with a
// regular expression, so what is checked is exactly what ships.
export const messages = S;

/**
 * @param {string} key
 * @param {...unknown} args
 * @returns {string}
 */
export function t(key, ...args) {
  const entry = S[key];
  if (!entry) return '[[' + key + ']]';          // a missing key is visible at once
  let out = entry[LANG] !== undefined ? entry[LANG] : entry.en;
  args.forEach((a, i) => { out = out.split('{' + i + '}').join(String(a)); });
  return out;
}

export default t;

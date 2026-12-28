<div align="center">

# odd-one-out

**Znajduje jedno miejsce, które łamie zasadę, której reszta kodu już przestrzega.**

[![CI](https://github.com/wojnarowicz-dev/odd-one-out/actions/workflows/ci.yml/badge.svg)](https://github.com/wojnarowicz-dev/odd-one-out/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/odd-one-out.svg)](https://www.npmjs.com/package/odd-one-out)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<sub>wtyczka Claude Code · serwer MCP · GitHub Action · Node 18+ · macOS, Linux i Windows</sub>

[Szybki start](#szybki-start) · [Historia zmian](CHANGELOG.md) · [GitHub Action](#github-action) · [MCP](#mcp) · [Dokumentacja](docs/reference.pl.md) · [English](README.md)

![odd-one-out js . łapie persistDraft na stronie z notatkami](https://raw.githubusercontent.com/wojnarowicz-dev/odd-one-out/master/docs/demo.svg)

</div>

Znajduje odchylenia od konwencji w Javie, JavaScripcie, TypeScripcie, Maven `pom.xml` i migracjach SQL, porównując każde miejsce z resztą tego samego repozytorium.

```bash
npx odd-one-out js .
```

Pozostałe wywołanie `persistDraft` na stronie z notatkami kończy się kodem `1`:

```
# odd-one-out / js: nazwa wolana jak funkcja, nigdzie niezdefiniowana
root=.
stron ze skryptami inline=1  blokow inline=1  plikow skryptowych=1
regula=sierota  wykluczen=20 (domyslne)
SIEROT=1

## [1] persistDraft  —  index.html:21

   CO JEST NIESPOJNE
     Nazwa wolana jak funkcja (1 raz/y na tej stronie), ale strona jej nie known:
     nie ma definicji w jej skryptach inline, nie wystawia jej zaden z ladowanych
     plikow <script src>, nie jest wbudowana.
     Strona definiuje 3 innych nazw i te sa rozpoznane.

   GOTOWA POPRAWKA (nie zastosowana)
     Usun wywolanie albo przywroc definitions. Jesli to pozostalosc po usunietej
     funkcji — usun lines index.html:21.
     Jesli to swiadoma decyzja — dopisz obok:  // odd-one-out: ok — powod

podsumowanie: doDecyzji=1  wyjasnione=0  nieDotyczy=0  nieodczytane=0
```

`persistDraft` jest wołane raz i nigdzie na tej stronie niezdefiniowane. Pozostałe trzy nazwy są rozpoznane.

```yaml
steps:
  - uses: actions/checkout@v6
  - uses: wojnarowicz-dev/odd-one-out@v0
```

## Wymagania

- Node.js 18 albo nowszy
- macOS, Linux albo Windows
- npm instaluje parsery WebAssembly razem z pakietem. Bez natywnego budowania.

## Szybki start

```bash
npx odd-one-out js .                      # skan JavaScript i TypeScript w tym katalogu
npx odd-one-out js . --format sarif       # SARIF 2.1.0 na stdout
npx odd-one-out js . --quiet              # CI: te same kody wyjścia, bez raportu tekstowego
npx odd-one-out --version                 # wypisz zainstalowaną wersję
```

W Claude Code (v2.1.337+): `/plugin install wojnarowicz-dev/odd-one-out`

Po instalacji: `npx odd-one-out --version`, potem `npx odd-one-out js .`

Ta strona opisuje wersję 0.5.0. W npm jest jeszcze 0.4.0; do czasu publikacji 0.5.0 zainstaluj aktualny kod w swoim projekcie: `npm install -D github:wojnarowicz-dev/odd-one-out`, a powyższe polecenie użyje właśnie jego.

Pięć detektorów. Liczba pochodzi z pomocy CLI na Node.js; powtórz przez `npx odd-one-out --help`.

Java działa tak samo na parach wywołań:

```
npx odd-one-out java ./src/main/java
```

## GitHub Action

```yaml
name: Convention Deviation Audit
on: [pull_request]

permissions: {}

jobs:
  audit:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v6
        with:
          persist-credentials: false
      - uses: wojnarowicz-dev/odd-one-out@v0
```

Opcjonalnie: `odd-one-out init` zapisuje `.github/workflows/odd-one-out.yml` po obejrzeniu projektu. `--dry-run` wypisuje workflow i nic nie zapisuje. W Claude Code `/odd-one-out-init` pokazuje ten podgląd i zapisuje plik dopiero po potwierdzeniu.

Workflow z bazą, który zgłasza tylko to, co nowe:

```yaml
name: odd-one-out
on:
  push:
  pull_request:
permissions: {}
jobs:
  scan:
    runs-on: ubuntu-24.04
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v6
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: actions/cache@v4
        with:
          path: .odd-one-out
          key: baseline-${{ runner.os }}-${{ github.sha }}
          restore-keys: |
            baseline-${{ runner.os }}-
      - run: npx odd-one-out js . --json .odd-one-out/js.json
```

SARIF lokalnie:

```bash
npx odd-one-out js . --format sarif
```

## MCP

`odd-one-out --mcp` uruchamia serwer stdio i wystawia `odd_one_out_scan` agentom:

```json
{
  "mcpServers": {
    "odd-one-out": {
      "command": "npx",
      "args": ["-y", "odd-one-out", "--mcp"]
    }
  }
}
```

## Detektory

| polecenie | czego szuka |
|---|---|
| `js` | nazwa wołana jak funkcja, której strona nie zna |
| `java` | pary wywołań na tym samym odbiorniku |
| `deps` | warstwa wspólna, którą kilka miejsc omija |
| `sql` | `revoke` bez `grant execute` w tej samej migracji |
| `pom` | martwy wpis w `dependencyManagement` |

## Kody wyjścia

| kod | znaczenie |
|---|---|
| 0 | przebiegło, nic nowego do decyzji |
| 1 | NOWE odchylenia (z `--fail-on-state`: jakiekolwiek) |
| 2 | nic nie było do decyzji, a czegoś nie dało się odczytać, wiersz poleceń był zły, brakuje pakietu parsera albo wystąpił błąd wewnętrzny |

## Dokumentacja

Pełny podręcznik — detektory, wyciszanie, ranking, pomiary i ograniczenia — jest w [docs/reference.pl.md](docs/reference.pl.md).

*English version: [README.md](README.md) · [docs/reference.md](docs/reference.md).*

Pokrewne narzędzia MIT: [looks-clean](https://github.com/wojnarowicz-dev/looks-clean), [said-vs-done](https://github.com/wojnarowicz-dev/said-vs-done), [supadrift](https://github.com/wojnarowicz-dev/supadrift). Historia: [CHANGELOG.md](CHANGELOG.md).

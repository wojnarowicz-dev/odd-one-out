# odd-one-out

[![CI](https://github.com/wojnarowicz-dev/odd-one-out/actions/workflows/ci.yml/badge.svg)](https://github.com/wojnarowicz-dev/odd-one-out/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/odd-one-out.svg)](https://www.npmjs.com/package/odd-one-out)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Znajduje to jedno miejsce w repozytorium, które łamie konwencję, której reszta tego samego kodu już przestrzega.

Nie zmienia plików. Przy każdym zgłoszeniu pokazuje poprawkę do wklejenia.

## Szybki start

```
npx odd-one-out js .
```

Czysty WASM, bez natywnego budowania. Node 18 albo nowszy. Java, JavaScript, TypeScript, Maven `pom.xml` i migracje SQL.

![odd-one-out js . łapie persistDraft na stronie z notatkami](https://raw.githubusercontent.com/wojnarowicz-dev/odd-one-out/master/docs/demo.svg)

Strona z notatkami definiuje `openEditor`, `closeEditor` i `saveNote`. Zostaje jedno wywołanie po usuniętej funkcji:

```
# odd-one-out / js: nazwa wolana jak funkcja, nigdzie niezdefiniowana
root=.
stron ze skryptami inline=1  blokow inline=1  plikow skryptowych=1
regula=sierota  wykluczen=12 (domyslne)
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

Java działa tak samo na parach wywołań:

```
npx odd-one-out java ./src/main/java
```

## GitHub Action

```yaml
name: Convention Deviation Audit
on: [pull_request]

permissions:
  contents: read
  security-events: write

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: wojnarowicz-dev/odd-one-out@v0.5.0
        with:
          detector: js
          path: .
          format: sarif
          sarif-file: odd-one-out.sarif
          fail-on-findings: true
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: odd-one-out.sarif
```

Workflow z bazą, który zgłasza tylko to, co nowe:

```yaml
name: odd-one-out
on:
  push:
  pull_request:
permissions:
  contents: read
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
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
| 2 | nic nie było do decyzji, a czegoś nie dało się odczytać, albo wiersz poleceń był zły |

## Dokumentacja

Pełny podręcznik — detektory, wyciszanie, ranking, pomiary i ograniczenia — jest w [docs/reference.pl.md](docs/reference.pl.md).

*English version: [README.md](README.md) · [docs/reference.md](docs/reference.md).*

Pokrewne narzędzia MIT: [looks-clean](https://github.com/wojnarowicz-dev/looks-clean), [said-vs-done](https://github.com/wojnarowicz-dev/said-vs-done), [supadrift](https://github.com/wojnarowicz-dev/supadrift). Historia: [CHANGELOG.md](CHANGELOG.md).

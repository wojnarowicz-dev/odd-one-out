# Contributing

A false alarm or a missed case is the most useful thing you can send. A few lines
of code that show it are enough; you do not need a fix.

## Report something

Open an issue with the matching form. Cut the example down to something you
wrote for the report. Do not paste private code, keys or connection strings:
issues here are public.

## Change something

```bash
git clone https://github.com/wojnarowicz-dev/odd-one-out.git
cd odd-one-out
npm ci
npm test
```

Node 18 or newer. CI runs the same command on Node 18, 20 and 22, on Ubuntu and
Windows.

## Verifying your change

Reproduce CI locally: `npm ci && npm test`

`npm test` compares the output with `test/golden/`. When a change is meant to move it, run `npm run golden:update`, read the diff, and say in the pull request why each line moved.

1. Write the test first and run it on the old code. It has to fail there.
2. Change the code until it passes, and run the whole suite.
3. Keep one subject per pull request, on its own branch, and say in it what was
   wrong and how you checked.

A change that silences a false alarm also needs a test showing that a real case
next to it is still reported.

## Before a larger change

Open an issue first. A new rule or language is worth discussing before you spend
an evening on it.

By contributing you agree that your work is released under the [MIT license](LICENSE).

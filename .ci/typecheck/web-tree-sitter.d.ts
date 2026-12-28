// Typecheck-only stand-in for web-tree-sitter.
// The isolated CI job installs typescript and @types/node only, so the real
// package is absent. These declarations cover the API this repository calls.

declare module 'web-tree-sitter' {
  export interface Point {
    row: number;
    column: number;
  }

  export class Language {
    static load(input: string | URL | Uint8Array): Promise<Language>;
  }

  export class Tree {
    get rootNode(): Node;
  }

  export class Node {
    startIndex: number;
    startPosition: Point;
    get type(): string;
    get isMissing(): boolean;
    get hasError(): boolean;
    get endIndex(): number;
    get text(): string;
    get childCount(): number;
    get parent(): Node | null;
    child(index: number): Node | null;
    childForFieldName(fieldName: string): Node | null;
  }

  export class Parser {
    language: Language | null;
    static init(moduleOptions?: unknown): Promise<void>;
    constructor();
    setLanguage(language: Language | null): this;
    parse(callback: string): Tree | null;
  }

  export interface QueryCapture {
    name: string;
    node: Node;
  }

  export class Query {
    constructor(language: Language, source: string);
    captures(node: Node): QueryCapture[];
  }
}

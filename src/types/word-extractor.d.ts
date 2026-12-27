declare module "word-extractor" {
  class Document {
    getBody(): string;
  }

  class WordExtractor {
    extract(source: string | Buffer): Promise<Document>;
  }

  export default WordExtractor;
}

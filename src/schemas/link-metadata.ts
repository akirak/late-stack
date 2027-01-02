import * as crypto from "node:crypto"
import { Effect, Option, pipe, Schema, SchemaGetter, SchemaIssue } from "effect"
import { optionalNullable } from "./common"

export const OgType = Schema.String.pipe(
  Schema.check(
    // Reject malicious inputs
    Schema.isPattern(/^[a-z][\w-]{0,49}(?:\.[a-z][\w-]{0,49}){0,4}$/i),
  ),
)

/**
 * Schema for Open Graph Protocol (OGP) metadata.
 *
 * Only relevant fields are defined.
 */
export class LinkMetadata extends Schema.TaggedClass<LinkMetadata>()("app/LinkMetadata", {
  canonical: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  image: Schema.optional(Schema.String),
  imageAlt: Schema.optional(Schema.String),
  imageWidth: Schema.optional(Schema.Int),
  imageHeight: Schema.optional(Schema.Int),
  siteName: Schema.optional(Schema.String),
  ogType: Schema.optional(OgType),
}) {}

export const LinkMetadataSchema = Schema.revealCodec(LinkMetadata)

export const RawHtmlMetadata = Schema.Record(Schema.String, Schema.String)

/**
 * Parsing metadata from HTML meta tags.
 *
 * See <https://web-toolbox.dev/en/tools/ogp-checker>
 */
export const OgpMetadataFromHtml = RawHtmlMetadata.pipe(
  Schema.decodeTo(
    LinkMetadataSchema,
    {
      decode: SchemaGetter.transformEffect((record: Record<string, string>) => {
        try {
          const imageWidth = pipe(
            Option.fromNullishOr(record["og:image:width"]),
            Option.map(Schema.decodeUnknownSync(Schema.NumberFromString)),
            Option.getOrUndefined,
          )
          const imageHeight = pipe(
            Option.fromNullishOr(record["og:image:height"]),
            Option.map(Schema.decodeUnknownSync(Schema.NumberFromString)),
            Option.getOrUndefined,
          )
          const canonical = pipe(
            Option.fromNullishOr(record["og:url"] || record["twitter:url"] || record.canonical),
            Option.map(Schema.decodeUnknownSync(Schema.URL)),
            Option.map(url => url.toString()),
            Option.getOrUndefined,
          )
          const image = pipe(
            Option.fromNullishOr(record["og:image"] || record["twitter:image"]),
            Option.map(Schema.decodeUnknownSync(Schema.URL)),
            Option.map(url => url.toString()),
            Option.getOrUndefined,
          )
          const ogType = pipe(
            Option.fromNullishOr(record["og:type"]),
            Option.map(Schema.decodeUnknownSync(OgType)),
            Option.getOrUndefined,
          )

          return Effect.succeed(new LinkMetadata({
            canonical,
            title: record["og:title"] || record["twitter:title"] || record.title,
            siteName: record["og:site_name"],
            description: record["og:description"] || record["twitter:description"] || record.description,
            image,
            imageAlt: record["og:image:alt"],
            imageWidth,
            imageHeight,
            ogType,
          }))
        }
        catch (error) {
          return Effect.fail(
            new SchemaIssue.InvalidValue(
              {
                message: `Failed to decode OGP metadata from HTML: ${error instanceof Error ? error.message : String(error)}`,
              },
              record,
            ),
          )
        }
      }),
      encode: SchemaGetter.forbidden(() => "Cannot convert back to JSON"),
    },
  ),
)

/**
 * Schema for oembed API response.
 *
 * @see https://oembed.com/
 */
export class Oembed extends Schema.TaggedClass<Oembed>()("app/Oembed", {
  url: Schema.String,
  author_name: optionalNullable(Schema.String),
  author_url: optionalNullable(Schema.String),
  html: optionalNullable(Schema.String),
  width: optionalNullable(Schema.Number),
  height: optionalNullable(Schema.Number),
  type: Schema.String,
  cache_age: optionalNullable(Schema.String),
  provider_name: Schema.String,
  provider_url: Schema.String,
  version: Schema.String,
  title: optionalNullable(Schema.String),
  thumbnail_url: optionalNullable(Schema.String),
  thumbnail_width: optionalNullable(Schema.Number),
  thumbnail_height: optionalNullable(Schema.Number),
}) {
  /**
   * Calculate a unique embed ID based on the HTML content
   */
  calculateEmbedId(): string | undefined {
    if (!this.html) {
      return undefined
    }
    const hash = crypto.createHash("sha256").update(this.html).digest("hex")
    return hash.substring(0, 16) // Use first 16 chars for shorter IDs
  }
}

export const OembedSchema = Schema.revealCodec(Oembed)

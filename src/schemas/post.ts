import { Schema, Struct } from "effect"
import {
  GenericSlugSchema,
  LanguageIdSchema,
  optionalNullable,
  optionalNullableDefault,
  OptionalDateSchema,
} from "./common"

export const ReadingTimeSchema = Schema.Struct({
  text: Schema.String,
  minutes: Schema.Number,
  time: Schema.Number,
  words: Schema.Number,
})

export const PostSlugSchema = GenericSlugSchema.pipe(
  Schema.brand("PostSlug"),
)

/**
 * Schema for the entire post.
 */
export const PostSchema = Schema.Struct({
  fileName: Schema.String,
  slug: PostSlugSchema,
  title: Schema.String,
  language: LanguageIdSchema,
  description: optionalNullable(Schema.String),
  // category: Schema.optional(Schema.String),
  // tags: Schema.Array(Schema.String),
  publicationDate: OptionalDateSchema,
  draft: optionalNullableDefault(Schema.Boolean, false),
  readingTime: ReadingTimeSchema,
  hastBody: Schema.Any,
})

/**
 * Schema for the metadata of a post, excluding the body content, which is
 * stored in the index.
 */
export const PostMetadataSchema = PostSchema.mapFields(Struct.omit(["hastBody"]))

/**
 * Schema for parsing the YAML front matter of a post.
 */
export const PostMetadataHeaderSchema = PostSchema
  .mapFields(Struct.omit(["hastBody", "readingTime"]))
  .pipe(
    Schema.check(
      Schema.makeFilter(
        (meta) => {
          if (!meta.draft && meta.description == null) {
            return {
              path: ["description"],
              issue: "A non-draft post must have a description metadata. Set the metadata, or set the draft status to true",
            }
          }
          if (!meta.draft && meta.publicationDate == null) {
            return {
              path: ["publicationDate"],
              issue: "A non-draft post must have a publicationDate metadata. Set the metadata, or set the draft status to true",
            }
          }
        },
      ),
    ),
  )

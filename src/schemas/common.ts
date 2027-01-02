import { Option, Predicate, Schema, SchemaGetter } from "effect"

/**
 * Schema for a language code, e.g. "en". To prevent errors caused by mistyping,
 * only supported languages are accepted in this schema.
 */
export const LanguageIdSchema = Schema.Literals(["en", "ja"])

export type LanguageId = typeof LanguageIdSchema.Type

/**
 * Schema for information on a natural language used in this site.
 */
export const LanguagePropertiesSchema = Schema.Struct({
  id: LanguageIdSchema,
  localName: Schema.optional(Schema.String),
  englishName: Schema.String,
})

/**
 * Schema for a generic slug type. You can create a branded type from this for
 * slugs for a specific collection type.
 */
export const GenericSlugSchema = Schema.String.pipe(
  Schema.decode({
    decode: SchemaGetter.transform((s: string) => s.trim().toLowerCase()),
    encode: SchemaGetter.passthrough(),
  }),
  Schema.check(Schema.isNonEmpty()),
)

/**
 * Schema for date and time format that is used across this project.
 */
const DateFromISOString = Schema.DateFromString

/**
 * Schema for an optional nullable field that decodes `null` as missing.
 */
export function optionalNullable<S extends Schema.Top>(schema: S) {
  return Schema.optional(Schema.NullOr(schema)).pipe(
    Schema.decodeTo(Schema.optional(Schema.toType(schema)), {
      decode: SchemaGetter.transformOptional(o => Option.filter(o, Predicate.isNotNull)),
      encode: SchemaGetter.passthrough(),
    }),
  )
}

/**
 * Schema for an optional nullable field that falls back to a default value.
 */
export function optionalNullableDefault<S extends Schema.Top>(
  schema: S,
  defaultValue: S["Type"],
) {
  return Schema.optional(Schema.NullOr(schema)).pipe(
    Schema.decodeTo(Schema.toType(schema), {
      decode: SchemaGetter.transformOptional(o =>
        o.pipe(
          Option.filter(Predicate.isNotNull),
          Option.orElseSome(() => defaultValue),
        ),
      ),
      encode: SchemaGetter.required(),
    }),
  )
}

/**
 * Schema for an optional date field in a struct.
 */
export const OptionalDateSchema = optionalNullable(DateFromISOString)

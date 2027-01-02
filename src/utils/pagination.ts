import { Effect, Schema } from "effect"

const DefaultLimit = 30

export const PaginationSchema = Schema.Struct({
  offset: Schema.Number.pipe(
    Schema.withDecodingDefaultType(Effect.succeed(0)),
  ),
  limit: Schema.Number.pipe(
    Schema.withDecodingDefaultType(Effect.succeed(DefaultLimit)),
  ),
})

export type Pagination = typeof PaginationSchema.Type

export type PaginationEncoded = typeof PaginationSchema.Encoded

export const DefaultPagination = Schema.decodeUnknownSync(PaginationSchema)({})

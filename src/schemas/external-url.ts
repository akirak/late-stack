import { Effect, Schema, SchemaGetter, SchemaIssue } from "effect"

const TWEET_STATUS_ID_RE = /\/status\/(\d+)/
const TWEET_URL_RE = /https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:#!\/)?(\w+)\/status(?:es)?\/(\d+)/
const YOUTUBE_URL_RE = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\n?#]+)/
const YOUTUBE_V_URL_RE = /youtube\.com\/v\/([^&\n?#]+)/

export class TwitterTweetSource extends Schema.TaggedClass<TwitterTweetSource>()("app/TwitterTweetSource", {
  tweetUrl: Schema.String,
}) {
  get id() {
    const match = this.tweetUrl.match(TWEET_STATUS_ID_RE)
    return match ? match[1] : null
  }

  get oembedUrl() {
    return `https://publish.twitter.com/oembed?url=${encodeURIComponent(this.tweetUrl)}`
  }

  get metadataUrl() {
    return this.tweetUrl
  }
}

export class YoutubeVideoSource extends Schema.TaggedClass<YoutubeVideoSource>()("app/YoutubeVideoSource", {
  id: Schema.String,
}) {
  get embedUrl() {
    return `https://www.youtube.com/embed/${this.id}`
  }

  get videoUrl() {
    return `https://www.youtube.com/watch?v=${this.id}`
  }

  get metadataUrl() {
    return `https://www.youtube.com/watch?v=${this.id}`
  }
}

export class GenericExternalSource extends Schema.TaggedClass<GenericExternalSource>()("app/GenericExternalSource", {
  url: Schema.String,
}) {
  get metadataUrl() {
    return this.url
  }
}

const TweetUrlParser = Schema.String.pipe(
  Schema.decodeTo(
    TwitterTweetSource,
    {
      decode: SchemaGetter.transformEffect((url: string) => {
        const match = url.match(TWEET_URL_RE)
        if (match && match[1] && match[2]) {
          const tweetUrl = `https://twitter.com/${match[1]}/status/${match[2]}`
          return Effect.succeed(new TwitterTweetSource({
            tweetUrl,
          }))
        }

        return Effect.fail(
          new SchemaIssue.InvalidValue(
            { message: "Invalid Tweet URL format" },
            url,
          ),
        )
      }),
      encode: SchemaGetter.forbidden(() => "Cannot convert back to a string"),
    },
  ),
)

const YoutubeVideoUrlParser = Schema.String.pipe(
  Schema.decodeTo(
    YoutubeVideoSource,
    {
      decode: SchemaGetter.transformEffect((url: string) => {
        const patterns = [
          YOUTUBE_URL_RE,
          YOUTUBE_V_URL_RE,
        ]

        for (const pattern of patterns) {
          const match = url.match(pattern)
          if (match && match[1]) {
            const id = match[1]
            return Effect.succeed(new YoutubeVideoSource({
              id,
            }))
          }
        }

        return Effect.fail(
          new SchemaIssue.InvalidValue(
            { message: "Invalid YouTube URL format" },
            url,
          ),
        )
      }),
      encode: SchemaGetter.forbidden(() => "Cannot convert back to a string"),
    },
  ),
)

const GenericExternalUrlParser = Schema.String.pipe(
  Schema.decodeTo(
    GenericExternalSource,
    {
      decode: SchemaGetter.transform((url: string) => new GenericExternalSource({
        url,
      })),
      encode: SchemaGetter.forbidden(() => "Cannot convert back to a string"),
    },
  ),
)

// All subtypes should have a field named `metadataUrl` which is used to fetch
// OGP metadata
export const ExternalUrlParser = Schema.Union([
  TweetUrlParser,
  YoutubeVideoUrlParser,
  GenericExternalUrlParser,
])

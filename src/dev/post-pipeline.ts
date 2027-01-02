import type { ConfigError } from "effect/Config"
import type { D2 } from "./commands/d2"
import type { LinkMetadataService } from "./link-metadata/layer"
import type { OembedService } from "./oembed/layer"
import type { RouteUpdate } from "./types"
import type { PostMetadata } from "@/collections/posts/list/types"
import { TextEncoder } from "node:util"
import { pluginCollapsibleSections } from "@expressive-code/plugin-collapsible-sections"
import { Array, Console, Context, Effect, FileSystem, Layer, Option, Order, Path, pipe, Schema, Stream } from "effect"
import GithubSlugger from "github-slugger"
import matter from "gray-matter"
import { toString as hastUtilToString } from "hast-util-to-string"
import getReadingTime from "reading-time"
import rehypeAutoLinkHeadings from "rehype-autolink-headings"
import rehypeExpressiveCode from "rehype-expressive-code"
import rehypeSanitize, { defaultSchema } from "rehype-sanitize"
import rehypeSlug from "rehype-slug"
import remarkCaptions from "remark-captions"
import remarkCustomHeaderId from "remark-custom-header-id"
import remarkDirective from "remark-directive"
import remarkGfm from "remark-gfm"
import remarkParse from "remark-parse"
import remarkRehype from "remark-rehype"
import { unified } from "unified"
import { PostMetadataHeaderSchema, PostMetadataSchema, PostSchema } from "../schemas/post"
import * as EC from "../styles/expressive-code"
import { PostError, RemarkPluginDataError } from "./error"
import { Config } from "./pipeline-config"
import remarkAdmonitions from "./unified/remarkAdmonitions"
import remarkDiagram from "./unified/remarkDiagram"
import remarkLink from "./unified/remarkLink"
import remarkLinkAttributes from "./unified/remarkLinkAttributes"

type FileHandler = (filePath: string) => Effect.Effect<RouteUpdate[], Error, never>

const ADMONITION_CLASS_RE = /^admonition/
const HTTP_URL_RE = /^https?:\/\//

export class PostBuilder extends Context.Service<PostBuilder, {
  readonly buildPost: FileHandler
  readonly deletePost: FileHandler
  readonly buildAllPosts: Effect.Effect<void, Error, never>
}>()("PostBuilder") {}

export const PostBuilderLive: Layer.Layer<
  PostBuilder,
  Error | ConfigError,
  Config | Path.Path | FileSystem.FileSystem | LinkMetadataService | OembedService | D2
> = Layer.effect(
  PostBuilder,
  Effect.gen(function* () {
    const config = yield* Config
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    // Create runtime for link metadata and oembed services
    const linkRuntime = yield* Effect.context<LinkMetadataService | OembedService>()

    // Create D2 runtime
    const d2Runtime = yield* Effect.context<D2>()

    const postContentDir = path.join(config.contentDir, "posts")
    const postOutDir = path.join(config.outDir, "posts")
    const postIndexFile = path.join(config.outDir, "posts.index.jsonl")

    let postList: PostMetadata[]

    /**
     * posts.index.jsonl will be a JSON Lines file that contains an ordered list
     * of items. Consumers of the file can read only first N lines of the file
     * to get latest entries.
     */
    const writePostList = Effect.gen(function* () {
      postList = pipe(
        postList,
        Array.sortWith(
          (x: PostMetadata) => x.publicationDate?.getTime() ?? Number.NEGATIVE_INFINITY,
          Order.flip(Order.Number),
        ),
      )
      const sink = fs.sink(postIndexFile, {
        flag: "w",
      })
      const encoder = new TextEncoder()
      yield* pipe(
        postList,
        Stream.fromIterable,
        // Convert Option to null, etc.
        Stream.mapEffect(meta => Schema.encodeEffect(PostMetadataSchema)(meta)),
        Stream.map(encodedMeta => encoder.encode(`${JSON.stringify(encodedMeta)}\n`)),
        Stream.run(sink),
      )
    }).pipe(
      Effect.tapCause(Effect.logError),
      Effect.catchTag(
        "PlatformError",
        error => Effect.fail(new Error(`Error while writing the post list: ${error.reason._tag}`)),
      ),
    )

    const getSlug = (filename: string) =>
      path.basename(filename, path.extname(filename))

    const ecConfig = yield* Effect.promise(() => EC.loadConfig())

    const admonitionSlugger = new GithubSlugger()
    const diagramSlugger = new GithubSlugger()
    const linkSlugger = new GithubSlugger()

    const postProcessor = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkDirective)
      .use(remarkCustomHeaderId)
      .use(remarkAdmonitions, { slugger: admonitionSlugger })
      .use(remarkDiagram, {
        runtime: d2Runtime,
        slugger: diagramSlugger,
      })
      .use(remarkLinkAttributes)
      .use(remarkLink, { runtime: linkRuntime, slugger: linkSlugger })
      .use(remarkCaptions, {
        external: {
          table: "Table:",
        },
      })
      .use(remarkRehype)
      .use(rehypeSlug)
      .use(rehypeSanitize, {
        ...defaultSchema,
        // Don't prepend "user-content-" to every fragment ID
        clobberPrefix: "",
        tagNames: [
          ...(defaultSchema.tagNames ?? []),
          "video",
          "iframe",
          "diagram",
          "link-card",
          "oembed-frame",
          "lite-youtube",
          "svg",
          "span",
          "figure",
          "figcaption",
        ],
        attributes: {
          ...defaultSchema.attributes,
          "div": [
            ["className", ADMONITION_CLASS_RE],
            ["style"],
            ["aria-labelledby"],
          ],
          "a": [
            ...(defaultSchema.attributes?.a ?? []),
            ["target", "_blank"],
            ["rel", "noopener noreferrer"],
          ],
          "span": [
            ["className"],
            ["aria-hidden"],
          ],
          "figure": [
            ["className"],
          ],
          "figcaption": [
            ["className"],
          ],
          "diagram": [
            "codeLanguage",
            "code",
            "__html",
            "className",
            "id",
            "title",
          ],
          "link-card": [
            ["url", HTTP_URL_RE],
            ["headingLevel"],
            ["title"],
            ["image", HTTP_URL_RE],
            ["imageAlt"],
            ["description"],
          ],
          "oembed-frame": [
            "title",
            "id",
            "embedId",
            "width",
            "height",
            "className",
            "sandbox",
          ],
          "lite-youtube": [
            "id",
            "title",
            "className",
          ],
          "iframe": [
            "src",
            "srcdoc",
            "title",
            "width",
            "height",
            "frameborder",
            "sandbox",
            "allow",
            "allowfullscreen",
            "style",
            "loading",
          ],
        },
      })
      .use(rehypeAutoLinkHeadings, {
        behavior: "prepend",
        headingProperties: {
          className: ["linked-heading"],
        },
        properties(element) {
          return {
            "className": ["heading-anchor"],
            "data-heading-id": element.properties?.id,
          }
        },
      })
      .use(rehypeExpressiveCode, {
        ...ecConfig,
        plugins: [
          pluginCollapsibleSections(),
        ],
      })

    /**
     * The file must reside inside "posts" subdirectory under postContentDir.
     */
    const processPost = (filePath: string) => Effect.gen(function* () {
      const doc = matter.read(filePath)

      // Reset the sluggers for each post
      admonitionSlugger.reset()
      diagramSlugger.reset()
      linkSlugger.reset()

      const mdast = postProcessor.parse(doc.content)
      const hast = yield* Effect.tryPromise({
        try: () => postProcessor.run(mdast),
        catch: e => e instanceof RemarkPluginDataError
          ? new PostError({
              filePath,
              loc: e.loc,
              message: `In remark plugin ${e.plugin}: ${e.message}`,
            })
          : new PostError({
              filePath,
              message: (e instanceof Error ? e.message : String(e)),
            }),
      })

      try {
        const metadataSansRT = yield* Schema.decodeUnknownEffect(PostMetadataHeaderSchema)({
          fileName: path.basename(filePath),
          slug: getSlug(filePath),
          ...doc.data,
        })
        if (config.production && metadataSansRT.draft) {
          return Option.none() as Option.Option<PostMetadata>
        }
        yield* fs.makeDirectory(postOutDir, { recursive: true })
        const outPath = path.resolve(postOutDir, `${metadataSansRT.slug}.${metadataSansRT.language}.json`)
        const readingTime = pipe(
          hast,
          hastUtilToString,
          getReadingTime,
        )
        const metadata = {
          ...metadataSansRT,
          readingTime,
        }
        const fullData = JSON.stringify(
          Schema.encodeUnknownSync(PostSchema)({
            ...metadata,
            hastBody: hast,
          }),
        )
        yield* fs.writeFileString(outPath, fullData)
        return Option.some(metadata) as Option.Option<PostMetadata>
      }
      catch (e) {
        throw new Error(`Validation failed for file: ${filePath}\n${JSON.stringify(e, null, 2)}`)
      }
    }).pipe(
      Effect.catchTag(
        "PlatformError",
        error => Effect.fail(new Error(`Error while processing a post: ${error.reason._tag}`)),
      ),
      Effect.catchTag(
        "SchemaError",
        error => Effect.fail(new PostError({
          filePath,
          message: `${error._tag}\n${error.message}`,
        })),
      ),
      Effect.catchTag(
        "PostError",
        error => config.production
          ? Effect.fail(new Error(
              `Failed to process a post: ${error.filePath}: ${error.message}`,
            ))
          : Console.warn(
              `Error: Failed to process a post: ${error.filePath}${
                error.loc ? `:${error.loc.line}:${error.loc.column}` : ""
              }: ${error.message}\n`
              + `Errors on posts are ignored in development, but will fail the build in production.`,
            ).pipe(
              Effect.as(Option.none() as Option.Option<PostMetadata>),
            ),
      ),
      Effect.tapCause(Effect.logError),
    )

    const buildAllPosts = Effect.gen(function* () {
      postList = []
      yield* fs.makeDirectory(postOutDir, { recursive: true }).pipe(
        Effect.tapCause(Effect.logError),
        Effect.catchTag(
          "PlatformError",
          error => Effect.fail(new Error(`Error while making a directory: ${error.reason._tag}`)),
        ),
      )
      yield* fs.readDirectory(postContentDir).pipe(
        Effect.tapCause(Effect.logError),
        Effect.catchTag(
          "PlatformError",
          () => Effect.fail(new Error(`Error while reading a directory: PlatformError`)),
        ),
        Effect.tap(files => Console.log(`Processing ${files.length} posts...`)),
        Effect.flatMap(files =>
          Effect.all(
            files.map(fileName => processPost(path.join(postContentDir, fileName))),
          ),
        ),
        Effect.map(posts => Array.getSomes(posts)),
        Effect.tap(posts =>
          posts.length === 0
            ? Effect.fail(new Error("Build fails if there is no post to publish."))
            : Effect.void,
        ),
        Effect.tap(posts => Effect.gen(function* () {
          postList = posts
          yield* writePostList
        })),
      )
    }).pipe(
      Effect.scoped,
    )

    return {
      buildPost: filePath => Effect.gen(function* () {
        const postMetadata = Option.getOrNull(yield* processPost(filePath))!
        if (postMetadata) {
          const index = postList.findIndex(post => post.fileName === postMetadata.fileName)
          if (index >= 0) {
            postList[index] = postMetadata
          }
          else {
            postList.push(postMetadata)
          }
          yield* writePostList
          return [
            {
              type: "reload" as "reload" | "delete",
              matchRoute: {
                to: "/posts/$lang/$slug",
                params: {
                  slug: postMetadata.slug,
                  lang: postMetadata.language,
                },
              },
            },
            {
              type: "reload",
              matchRoute: {
                to: "/posts/$lang",
                params: {
                  lang: postMetadata.language,
                },
              },
            },
            {
              type: "reload",
              matchRoute: {
                to: "/posts",
              },
            },
          ]
        }
        return []
      }),

      deletePost: filePath => Effect.gen(function* () {
        const fileName = path.basename(filePath)
        const index = postList.findIndex(post => post.fileName === fileName)
        // This method can be run multiple times because of how filesystem
        // events work, so check if the operation has not been done yet.
        if (index) {
          const postMetadata = postList[index]
          delete postList[index]
          yield* writePostList
          return [
            {
              type: "delete",
              matchRoute: {
                to: "/posts/$lang/$slug",
                params: {
                  slug: postMetadata.slug,
                  lang: postMetadata.language,
                },
              },
            },
            {
              type: "reload",
              matchRoute: {
                to: "/posts/$lang",
                params: {
                  lang: postMetadata.language,
                },
              },
            },
            {
              type: "reload",
              matchRoute: {
                to: "/posts",
              },
            },
          ]
        }
        return []
      }),

      buildAllPosts,
    } as const
  }),
)

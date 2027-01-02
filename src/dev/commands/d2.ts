import { Context, Data, Effect, Layer, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

export interface D2RenderOptions {
  readonly noXMLTag?: boolean
}

export class D2Error extends Data.TaggedError("app/D2Error")<{
  readonly message: string
}> {}

function runString<E, R>(stream: Stream.Stream<Uint8Array, E, R>): Effect.Effect<string, E, R> {
  return stream.pipe(
    Stream.decodeText(),
    Stream.runFold(() => "", (acc, chunk) => acc + chunk),
  )
}

export class D2 extends Context.Service<D2, {
  readonly renderSvg: (source: string, options?: D2RenderOptions) => Effect.Effect<string, D2Error>
}>()("app/D2") {
  static readonly layer = Layer.effect(
    D2,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

      return {
        renderSvg: (source: string, options: D2RenderOptions = {}) =>
          Effect.gen(function* () {
            // Create a command to run d2 CLI
            // d2 accepts input from stdin and outputs SVG to stdout
            const args = ["-", "--stdout-format", "svg", "--pad", "50"]
            if (options.noXMLTag) {
              args.push("--no-xml-tag")
            }
            args.push("-")

            const handle = yield* spawner.spawn(
              ChildProcess.make("d2", args, {
                stdin: Stream.encodeText(Stream.make(source)),
              }),
            )

            const [exitCode, stdout, stderr] = yield* Effect.all(
              [
                handle.exitCode,
                runString(handle.stdout),
                runString(handle.stderr),
              ],
              { concurrency: 3 },
            )

            if (exitCode !== 0) {
              return yield* new D2Error({
                message: `D2 command failed with exit code ${exitCode}: ${stderr}`,
              })
            }

            return stdout
          }).pipe(
            Effect.scoped,
            Effect.catch(error =>
              Effect.fail(
                new D2Error({
                  message: `Failed to render D2 diagram: ${error instanceof Error ? error.message : `${error}`}`,
                }),
              ),
            ),
          ),
      }
    }),
  )
}

import { Context } from "effect"

export class Config extends Context.Service<Config, {
  readonly contentDir: string
  readonly outDir: string
  readonly production: boolean
}>()("Config") {}

/**
 * Where the pipeline's messages go, as a capability: the console, or memory
 * for tests.
 *
 * @since 0.1.0
 */
import type * as IO from "fp-ts/lib/IO.js";
import { styleText } from "node:util";

/**
 * Four levels of messages. The function for each level returns an `IO` that
 * writes the message.
 *
 * @category model
 * @since 0.1.0
 */
export interface Logger {
  readonly debug: (message: string) => IO.IO<void>;
  readonly info: (message: string) => IO.IO<void>;
  readonly warn: (message: string) => IO.IO<void>;
  readonly error: (message: string) => IO.IO<void>;
}

/**
 * Writes to the console. It writes `debug` messages only when `verbose` is set.
 * The colors follow `NO_COLOR` and the terminal, through `util.styleText`.
 *
 * @category instances
 * @since 0.1.0
 */
export const consoleLogger = (verbose: boolean): Logger => ({
  debug: (message) => () => {
    if (verbose) console.log(styleText("gray", message));
  },
  info: (message) => () => {
    console.log(message);
  },
  warn: (message) => () => {
    console.warn(styleText("yellow", message));
  },
  error: (message) => () => {
    console.error(styleText("red", message));
  },
});

/**
 * Collects messages instead of printing them, for tests.
 *
 * @category instances
 * @since 0.1.0
 */
export const memoryLogger = (): Logger & {
  readonly messages: ReadonlyArray<[string, string]>;
} => {
  const messages: Array<[string, string]> = [];
  const push = (level: string) => (message: string) => () => {
    messages.push([level, message]);
  };
  return {
    messages,
    debug: push("debug"),
    info: push("info"),
    warn: push("warn"),
    error: push("error"),
  };
};

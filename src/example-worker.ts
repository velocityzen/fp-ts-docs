/**
 * The entry of the worker thread that runs one compiled example: the resolve
 * hooks first, then source maps, then the example, whose URL is the worker's
 * `workerData`. A fresh worker per example keeps each example's modules and
 * globals to itself.
 *
 * Uses Node built-ins only, like the hooks.
 *
 * @since 0.1.0
 */
import { setSourceMapsSupport } from "node:module";
import { workerData } from "node:worker_threads";
import "./example-hooks.ts";

setSourceMapsSupport(true);
await import(String(workerData));

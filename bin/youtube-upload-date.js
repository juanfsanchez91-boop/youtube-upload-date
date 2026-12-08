#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { run } from "../cli.js";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
process.exitCode = await run(process.argv.slice(2), { version });

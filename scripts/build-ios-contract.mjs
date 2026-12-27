#!/usr/bin/env node
/**
 * Backwards-compatible wrapper invoking `scripts/build-native-contract.mjs --target ios`.
 *
 * Usage:
 *   node scripts/build-ios-contract.mjs [--out <dir>] [--check]
 */

import { main } from './build-native-contract.mjs';

main(['--target', 'ios', ...process.argv.slice(2)]);

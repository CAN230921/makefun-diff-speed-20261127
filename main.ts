import { readFileSync, writeFileSync } from 'node:fs';
import './runtime.js';
import { run } from './solve.js';
const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const cases = JSON.parse(readFileSync(inputDir + '/cases.json', 'utf8'));
writeFileSync(outputDir + '/answers.json', JSON.stringify(cases.map(({ input }) => run(input))));

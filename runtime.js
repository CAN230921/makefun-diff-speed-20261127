import { setFlagsFromString } from 'node:v8';

setFlagsFromString('--no-incremental-marking --max-semi-space-size=32');

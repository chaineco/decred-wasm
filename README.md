# decred-wasm

## Requirement:
- Go >= 1.20
- Node >= 16
- npm

## Build:
1. Build wasm & copy wasm_exec.js:
   `npm run build:wasm`
 or full build:
   `npm run build`

2. Test in Node:
   npm run test:node

## Publish:
- ensure dist contains `index.js`, `index.d.ts`, and `wasm/` with wasm files.

- npm publish

## Install to use

`npm install decred-wasm@latest`

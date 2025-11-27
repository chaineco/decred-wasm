if (typeof globalThis.crypto === "undefined") {
  try {
    // ESM safe dynamic import
    const { webcrypto } = await import("crypto")
    // Assign webcrypto to globalThis.crypto
    ;(globalThis as any).crypto = webcrypto
  } catch (err) {
    throw new Error("Failed to polyfill crypto.getRandomValues in Node: " + err)
  }
}
// =====================================================
//  Decred WASM Thin Wrapper (Browser + Node Compatible)
// =====================================================
//  - Load Go runtime (wasm_exec.js)
//  - Load dcr.wasm
//  - Provide typed wrappers (keeps original API)
// =====================================================

export interface DecredWasm {
  deriveAddress(params: {
    pubKeyHex: string
    network: "mainnet" | "testnet"
  }): Promise<{ address: string }>

  buildUnsignedTx(params: {
    inputs: Array<{
      txid: string
      vout: number
      value: number
      scriptPubKey: string
    }>
    outputs: Array<{
      address: string
      value: number
    }>
    lockTime?: number
    expiry?: number
    network: "mainnet" | "testnet"
  }): Promise<{
    unsignedTxHex: string
    hashesToSign: string[]
  }>

  getPkScript(params: {
    address: string
    network: "mainnet" | "testnet"
  }): Promise<{
    scriptVersion: number
    scriptPubKey: string
  }>

  applySignatures(params: {
    unsignedTxHex: string
    signatures: string[]
    pubKeyHex: string
  }): { signedTxHex: string }
}

let wasmReady = false
let wasmExports: any = null
declare var Go: any

// =====================================================
//  MAIN INIT (Browser + Node)
// =====================================================

export async function initDecredWasm(): Promise<DecredWasm> {
  if (wasmReady) return decredWasm

  // 1) prepare wasm_exec.js (Go runtime)
  const execUrl = new URL("./wasm/wasm_exec.js", import.meta.url)
  await loadGoRuntime(execUrl)

  // ensure Go class is available (wasm_exec.js should set globalThis.Go)
  const GoCtor = (globalThis as any).Go
  if (!GoCtor) {
    throw new Error("Go runtime not available after loading wasm_exec.js")
  }

  const go = new GoCtor()
  const wasmUrl = new URL("./wasm/dcr.wasm", import.meta.url)

  let instantiateResult: WebAssembly.WebAssemblyInstantiatedSource

  if (isNode()) {
    // Node: read binary from filesystem
    const { fileURLToPath } = await import("url")
    const fs = await import("fs")
    const filePath = fileURLToPath(wasmUrl)
    const buffer = fs.readFileSync(filePath)
    instantiateResult = await WebAssembly.instantiate(buffer, go.importObject)
  } else {
    // Browser: try instantiateStreaming, fallback to fetch+instantiate
    try {
      instantiateResult = await WebAssembly.instantiateStreaming(
        fetch(wasmUrl.href),
        go.importObject,
      )
    } catch (err) {
      const resp = await fetch(wasmUrl.href)
      const arrayBuffer = await resp.arrayBuffer()
      instantiateResult = await WebAssembly.instantiate(arrayBuffer, go.importObject)
    }
  }

  // --- IMPORTANT CHANGE ---
  // Start go.run() in background and DON'T await it, because go.run may block.
  // Instead wait for the Go program to attach the expected global (decredWasm).
  try {
    // start run but don't block
    const runPromise = (async () => {
      try {
        // go.run may or may not return a Promise; await if it does
        const maybe = go.run(instantiateResult.instance)
        if (maybe && typeof (maybe as any).then === "function") {
          await maybe
        }
      } catch (e) {
        // log but don't rethrow here — we'll detect readiness via globalThis.decredWasm
        // console.error("go.run error:", e)
      }
    })()

    // Poll for exported global `decredWasm` with timeout
    const start = Date.now()
    const TIMEOUT_MS = 10000 // wait up to 10s for exports to appear
    while (true) {
      wasmExports = (globalThis as any).decredWasm
      if (wasmExports) break

      if (Date.now() - start > TIMEOUT_MS) {
        // If runPromise rejected quickly, we might surface its error; otherwise timeout
        throw new Error("Timed out waiting for Decred WASM exports (globalThis.decredWasm)")
      }
      // sleep small amount
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 20))
    }
  } catch (err) {
    throw err
  }

  wasmReady = true
  return decredWasm
}

// =====================================================
// Load wasm_exec.js correctly in Browser + Node
// =====================================================

async function loadGoRuntime(execUrl: URL): Promise<void> {
  if (!execUrl) throw new Error("execUrl required")

  if (isNode()) {
    // Node: read file and execute in VM context (like your test did)
    const { fileURLToPath } = await import("url")
    const fs = await import("fs")
    const vm = await import("vm")
    const filePath = fileURLToPath(execUrl)
    const code = fs.readFileSync(filePath, "utf8")
    vm.runInThisContext(code)
    return
  }

  // Browser: dynamic import so Vite can handle it as an asset.
  // Use @vite-ignore so vite doesn't try to statically analyze/resolve execUrl.href
  // This will load wasm_exec.js which defines global `Go`.
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  await import(/* @vite-ignore */ execUrl.href)
}

function isNode(): boolean {
  return typeof window === "undefined"
}

// =====================================================
// Wrapper (unchanged behavior)
// =====================================================

const decredWasm: DecredWasm = {
  async deriveAddress(params) {
    ensureReady()
    const result = wasmExports.deriveAddress(JSON.stringify(params))
    const parsed = typeof result === "string" ? JSON.parse(result) : result
    if (parsed.error) throw new Error(parsed.error)
    return parsed
  },

  async buildUnsignedTx(params) {
    ensureReady()
    params.lockTime ??= 0
    params.expiry ??= 0

    const result = wasmExports.buildUnsignedTx(JSON.stringify(params))
    const parsed = typeof result === "string" ? JSON.parse(result) : result
    if (parsed.error) throw new Error(parsed.error)
    return parsed
  },

  async getPkScript(params) {
    ensureReady()
    const result = wasmExports.getPkScript(JSON.stringify(params))
    const parsed = typeof result === "string" ? JSON.parse(result) : result
    if (parsed.error) throw new Error(parsed.error)
    return parsed
  },

  applySignatures(params) {
    ensureReady()
    const result = wasmExports.applySignatures(JSON.stringify(params))
    const parsed = typeof result === "string" ? JSON.parse(result) : result
    if (parsed.error) throw new Error(parsed.error)
    return parsed
  },
}

function ensureReady() {
  if (!wasmReady) throw new Error("Decred WASM not initialized. Call initDecredWasm() first.")
}

export default decredWasm
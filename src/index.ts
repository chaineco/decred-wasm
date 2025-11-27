export interface DecredWasm {
  deriveAddress(params: { pubKeyHex: string; network: "mainnet" | "testnet" }): Promise<{ address: string }>
  buildUnsignedTx(params: {
    inputs: Array<{ txid: string; vout: number; value: number; scriptPubKey: string }>
    outputs: Array<{ address: string; value: number }>
    lockTime?: number
    expiry?: number
    network: "mainnet" | "testnet"
  }): Promise<{ unsignedTxHex: string; hashesToSign: string[] }>
  getPkScript(params: { address: string; network: "mainnet" | "testnet" }): Promise<{ scriptVersion: number; scriptPubKey: string }>
  applySignatures(params: { unsignedTxHex: string; signatures: string[]; pubKeyHex: string }): { signedTxHex: string }
}

let wasmReady = false
let wasmExports: any = null
declare var Go: any

function isNode(): boolean {
  return typeof window === "undefined"
}

async function ensureCryptoPolyfill(): Promise<void> {
  if (typeof (globalThis as any).crypto === "undefined") {
    // Only import Node crypto when needed (in Node). In browsers, global crypto exists.
    try {
      const { webcrypto } = await import("crypto")
      ;(globalThis as any).crypto = webcrypto
    } catch (err) {
      // propagate helpful error
      throw new Error("Failed to polyfill crypto.getRandomValues in Node: " + (err as any))
    }
  }
}

// Load script in browser by injecting <script> so Vite won't rewrite it
function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      return reject(new Error("loadScript called in non-browser environment"))
    }
    const existing = document.querySelector(`script[src="${src}"]`) as HTMLScriptElement | null
    if (existing) {
      if ((existing as any).__decred_wasm_loaded) return resolve()
      existing.addEventListener("load", () => resolve())
      existing.addEventListener("error", (e) => reject(e))
      return
    }
    const el = document.createElement("script")
    el.src = src
    el.async = false // ensure order if needed
    el.onload = () => {
      ;(el as any).__decred_wasm_loaded = true
      resolve()
    }
    el.onerror = (ev) => reject(new Error("Failed to load script: " + src))
    document.head.appendChild(el)
  })
}

async function loadGoRuntime(execUrl: URL): Promise<void> {
  if (!execUrl) throw new Error("execUrl required")

  if (isNode()) {
    const { fileURLToPath } = await import("url")
    const fs = await import("fs")
    const vm = await import("vm")
    const filePath = fileURLToPath(execUrl)
    const code = fs.readFileSync(filePath, "utf8")
    vm.runInThisContext(code)
    return
  }

  // Browser: load wasm_exec.js as a plain script element (avoid import() so Vite won't rewrite)
  await loadScript(execUrl.href)
}

export async function initDecredWasm(): Promise<DecredWasm> {
  if (wasmReady) return decredWasm

  // ensure crypto (Node only) — no top-level await outside this function
  await ensureCryptoPolyfill()

  // Prepare paths relative to compiled dist/index.js (import.meta.url will point to dist file after build)
  const execUrl = new URL("./wasm/wasm_exec.js", import.meta.url)
  await loadGoRuntime(execUrl)

  // Check Go global set by wasm_exec.js
  const GoCtor = (globalThis as any).Go
  if (!GoCtor) {
    throw new Error("Go runtime not available after loading wasm_exec.js")
  }

  const go = new GoCtor()
  const wasmUrl = new URL("./wasm/dcr.wasm", import.meta.url)

  let instantiateResult: WebAssembly.WebAssemblyInstantiatedSource

  if (isNode()) {
    const { fileURLToPath } = await import("url")
    const fs = await import("fs")
    const filePath = fileURLToPath(wasmUrl)
    const buffer = fs.readFileSync(filePath)
    instantiateResult = await WebAssembly.instantiate(buffer, go.importObject)
  } else {
    try {
      // instantiateStreaming with fetch is best for browser
      instantiateResult = await WebAssembly.instantiateStreaming(fetch(wasmUrl.href), go.importObject)
    } catch (e) {
      // fallback for environments that don't support instantiateStreaming or incorrect mime types
      const resp = await fetch(wasmUrl.href)
      const arrayBuffer = await resp.arrayBuffer()
      instantiateResult = await WebAssembly.instantiate(arrayBuffer, go.importObject)
    }
  }

  // Run Go in background (do not await go.run() because it may block)
  ;(async () => {
    try {
      const maybe = go.run(instantiateResult.instance)
      if (maybe && typeof (maybe as any).then === "function") {
        await maybe
      }
    } catch (e) {
      // swallow; readiness detected via globalThis.decredWasm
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

  wasmReady = true
  return decredWasm
}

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
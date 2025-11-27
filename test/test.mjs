// test/test.mjs
import { initDecredWasm } from '../dist/index.js';

(async () => {
  try {
    const d = await initDecredWasm();
    // Test create address from publicKey
    const addr = await d.deriveAddress({ pubKeyHex: "024fc4668f561a6c64e814daddf2b294aa3240e48102977bf65809effdb5585771", network: "testnet" });
    console.log("deriveAddress ->", addr);
  } catch (e) {
    console.error("ERROR:", e);
  }
})();
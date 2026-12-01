// The owner code's wallet, from simplexmq PR #1942's names-web, with the seed kept for the store's own keys.
import { ed25519 } from "@noble/curves/ed25519"
import { secp256k1 } from "@noble/curves/secp256k1"
import { keccak_256 } from "@noble/hashes/sha3"
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils"
import { HDKey } from "@scure/bip32"
import { entropyToMnemonic, mnemonicToSeedSync } from "@scure/bip39"
import { wordlist } from "@scure/bip39/wordlists/english"

// The phrase is only a step to the seed, as BIP-39 defines it, so wallets match the app's; it is never shown.
export interface Wallet {
  entropy: Uint8Array
  seed: Uint8Array
  privateKey: Uint8Array
  address: Uint8Array
}

export function walletFromEntropy(entropy: Uint8Array): Wallet {
  const seed = mnemonicToSeedSync(entropyToMnemonic(entropy, wordlist))
  const privateKey = HDKey.fromMasterSeed(seed).derive("m/44'/60'/0'/0/0").privateKey!
  const address = keccak_256(secp256k1.getPublicKey(privateKey, false).slice(1)).slice(12)
  return { entropy, seed, privateKey, address }
}

// 65 bytes r ‖ s ‖ v with v 27 or 28 and a low s, as the contracts' SignatureChecker requires
export function signDigest(privateKey: Uint8Array, digest: Uint8Array): Uint8Array {
  const sig = secp256k1.sign(digest, privateKey)
  return new Uint8Array([...sig.toBytes("compact"), 27 + sig.recovery])
}

// EIP-191 personal_sign over a text message
export const personalDigest = (message: string): Uint8Array => personalDigestOf(utf8ToBytes(message))

export function personalDigestOf(body: Uint8Array): Uint8Array {
  return keccak_256(new Uint8Array([...utf8ToBytes(`\x19Ethereum Signed Message:\n${body.length}`), ...body]))
}

const ED25519_SPKI = hexToBytes("302a300506032b6570032100")
const shortBytes = (b: Uint8Array) => new Uint8Array([b.length, ...b])
const largeBytes = (b: Uint8Array) => new Uint8Array([b.length >> 8, b.length & 0xff, ...b])
const int64 = (n: number) => {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigInt64(0, BigInt(n))
  return out
}

export function bindingFields(owner: Uint8Array, publicKey: Uint8Array, keyScope: string[], expires: number): Uint8Array {
  const scope = [keyScope.length, ...keyScope.flatMap((tag) => [...shortBytes(utf8ToBytes(tag))])]
  return new Uint8Array([...owner, ...shortBytes(new Uint8Array([...ED25519_SPKI, ...publicKey])), ...scope, ...int64(expires)])
}

export const bindingMessage = (fields: Uint8Array) => new Uint8Array([...utf8ToBytes("SimpleX names binding"), ...fields])

export const requestMessage = (session: Uint8Array, path: string, body: Uint8Array) =>
  new Uint8Array([...utf8ToBytes("SimpleX names request"), ...shortBytes(session), ...shortBytes(utf8ToBytes("POST")), ...shortBytes(utf8ToBytes(path)), ...largeBytes(body)])

export const newRequestKey = () => ed25519.utils.randomPrivateKey()
export const requestPublicKey = (privateKey: Uint8Array) => ed25519.getPublicKey(privateKey)
export const signRequest = (privateKey: Uint8Array, message: Uint8Array) => ed25519.sign(message, privateKey)

// EIP-55 mixed-case checksum
export function checksumAddress(address: Uint8Array): string {
  const hex = bytesToHex(address)
  const hash = bytesToHex(keccak_256(utf8ToBytes(hex)))
  return "0x" + [...hex].map((c, i) => (parseInt(hash[i], 16) >= 8 ? c.toUpperCase() : c)).join("")
}

export function hex(bytes: Uint8Array): `0x${string}` {
  return `0x${bytesToHex(bytes)}`
}

export function fromHex(text: string): Uint8Array {
  return hexToBytes(text.replace(/^0x/, ""))
}

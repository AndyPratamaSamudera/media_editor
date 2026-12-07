import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObjectStreamParser,
  PDFParser,
  PDFRawStream,
  PDFRef,
  PDFString,
  PDFBool,
  PDFXRefStreamParser,
  type PDFContext,
  type PDFObject,
} from 'pdf-lib'
import { openStandardSecurity, UnsupportedEncryptionError, type CryptMethod, type Decryptor, type EncryptInfo } from './crypto/standardSecurity'

/**
 * Loads a source PDF into pdf-lib for writing. pdf-lib cannot read encrypted
 * files, so for those we decrypt every string and stream while parsing, with
 * the password the user gave when opening the file (or the empty password,
 * which opens files that only restrict permissions).
 */

export interface LoadedSource {
  doc: PDFDocument
  /** Set when the file was encrypted (the export is written without encryption). */
  encryption: { permissions: number; opened: 'user' | 'owner' } | null
}

export class SourceLoadError extends Error {
  readonly code: 'wrong-password' | 'unsupported-encryption' | 'unreadable'
  constructor(code: SourceLoadError['code'], message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.code = code
  }
}

const ENDOBJ = Array.from('endobj', (c) => c.charCodeAt(0))
const N = (s: string) => PDFName.of(s)

/** Internals of pdf-lib's parser we drive directly (stable in pdf-lib 1.x). */
interface ParserInternals {
  context: PDFContext
  shouldWaitForTick: () => boolean
  parseIndirectObjectHeader(): PDFRef
  skipWhitespaceAndComments(): void
  parseObject(): PDFObject
  matchKeyword(keyword: number[]): boolean
  parseDocument(): Promise<PDFContext>
  parseIndirectObject: () => Promise<PDFRef>
}

type Transform = (ref: PDFRef, object: PDFObject) => PDFObject

function makeParser(bytes: Uint8Array, transform: Transform | null, parseObjectStreams: boolean): ParserInternals {
  const parser = PDFParser.forBytesWithOptions(bytes, 500, false) as unknown as ParserInternals
  parser.parseIndirectObject = async function (this: ParserInternals) {
    const ref = this.parseIndirectObjectHeader()
    this.skipWhitespaceAndComments()
    let object = this.parseObject()
    this.skipWhitespaceAndComments()
    this.matchKeyword(ENDOBJ)
    const type = object instanceof PDFRawStream ? object.dict.lookup(N('Type')) : undefined
    if (type === N('XRef') && object instanceof PDFRawStream) {
      PDFXRefStreamParser.forStream(object).parseIntoContext()
      return ref
    }
    if (transform) object = transform(ref, object)
    if (type === N('ObjStm') && object instanceof PDFRawStream && parseObjectStreams) {
      await PDFObjectStreamParser.forStream(object, this.shouldWaitForTick).parseIntoContext()
    } else {
      this.context.assign(ref, object)
    }
    return ref
  }
  return parser
}

const bytesOf = (o: PDFObject | undefined): Uint8Array | undefined =>
  o instanceof PDFString || o instanceof PDFHexString ? o.asBytes() : undefined

/** Quick check: "/Encrypt" appears in an unencrypted trailer or xref-stream dictionary. */
export function mayBeEncrypted(bytes: Uint8Array): boolean {
  const needle = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74] // "/Encrypt"
  outer: for (let i = 0; i <= bytes.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer
    return true
  }
  return false
}

function cryptMethod(encrypt: PDFDict, key: 'StmF' | 'StrF'): CryptMethod {
  const v = encrypt.lookupMaybe(N('V'), PDFNumber)?.asNumber() ?? 0
  if (v < 4) return 'rc4'
  const name = encrypt.lookup(N(key))
  if (!(name instanceof PDFName) || name === N('Identity')) return 'identity'
  const filter = encrypt.lookupMaybe(N('CF'), PDFDict)?.lookup(name)
  const cfm = filter instanceof PDFDict ? filter.lookup(N('CFM')) : undefined
  if (cfm === N('AESV2')) return 'aesv2'
  if (cfm === N('AESV3')) return 'aesv3'
  if (cfm === N('V2')) return 'rc4'
  if (cfm === N('None') || cfm === undefined) return 'identity'
  throw new UnsupportedEncryptionError(`Crypt filter ${String(cfm)} is not supported`)
}

function readEncryptInfo(context: PDFContext): EncryptInfo {
  const encrypt = context.lookup(context.trailerInfo.Encrypt)
  if (!(encrypt instanceof PDFDict)) throw new UnsupportedEncryptionError('Encryption dictionary not found')
  const num = (k: string, d = 0) => encrypt.lookupMaybe(N(k), PDFNumber)?.asNumber() ?? d
  const filter = encrypt.lookup(N('Filter'))
  const idArray = context.lookup(context.trailerInfo.ID)
  const id0 = idArray instanceof PDFArray ? bytesOf(idArray.lookup(0)) : undefined
  const em = encrypt.lookup(N('EncryptMetadata'))
  const stmF = cryptMethod(encrypt, 'StmF')
  const strF = cryptMethod(encrypt, 'StrF')
  const stdCf = encrypt.lookupMaybe(N('CF'), PDFDict)?.lookup(N('StdCF'))
  const cfLength = stdCf instanceof PDFDict ? stdCf.lookupMaybe(N('Length'), PDFNumber)?.asNumber() : undefined
  return {
    filter: filter instanceof PDFName ? filter.decodeText() : '',
    v: num('V'),
    r: num('R'),
    length: num('Length', 40),
    o: bytesOf(encrypt.lookup(N('O'))) ?? new Uint8Array(0),
    u: bytesOf(encrypt.lookup(N('U'))) ?? new Uint8Array(0),
    oe: bytesOf(encrypt.lookup(N('OE'))),
    ue: bytesOf(encrypt.lookup(N('UE'))),
    p: num('P') | 0,
    encryptMetadata: !(em instanceof PDFBool) || em.asBoolean(),
    stmF,
    strF,
    cfLength: stmF === 'aesv2' || strF === 'aesv2' ? 16 : cfLength,
    id0: id0 ?? new Uint8Array(0),
  }
}

function decryptStrings(obj: PDFObject, d: Decryptor, num: number, gen: number): PDFObject {
  if (obj instanceof PDFString || obj instanceof PDFHexString) {
    const plain = d.decryptString(obj.asBytes(), num, gen)
    return PDFHexString.of(Array.from(plain, (b) => b.toString(16).padStart(2, '0')).join(''))
  }
  if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) obj.set(i, decryptStrings(obj.get(i), d, num, gen))
    return obj
  }
  if (obj instanceof PDFDict) {
    for (const [k, v] of obj.entries()) obj.set(k, decryptStrings(v, d, num, gen))
    return obj
  }
  return obj
}

function decryptObject(ref: PDFRef, object: PDFObject, d: Decryptor, encryptRef: PDFObject | undefined): PDFObject {
  if (encryptRef instanceof PDFRef && ref === encryptRef) return object
  if (object instanceof PDFRawStream) {
    decryptStrings(object.dict, d, ref.objectNumber, ref.generationNumber)
    const isMetadata = object.dict.lookup(N('Type')) === N('Metadata')
    if (isMetadata && !d.encryptMetadata) return object
    // A stream can opt out with an Identity crypt filter.
    const filter = object.dict.lookup(N('Filter'))
    const filters = filter instanceof PDFArray ? filter.asArray() : filter ? [filter] : []
    if (filters.some((f) => f === N('Crypt'))) {
      const kept = filters.filter((f) => f !== N('Crypt'))
      object.dict.set(N('Filter'), object.dict.context.obj(kept))
      object.dict.delete(N('DecodeParms'))
      return object
    }
    return PDFRawStream.of(object.dict, d.decryptStream(object.contents, ref.objectNumber, ref.generationNumber))
  }
  return decryptStrings(object, d, ref.objectNumber, ref.generationNumber)
}

/** Opens `bytes` with pdf-lib, decrypting if needed. */
export async function loadSource(bytes: Uint8Array, password = ''): Promise<LoadedSource> {
  try {
    if (!mayBeEncrypted(bytes)) {
      return { doc: await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }), encryption: null }
    }
    // Pass 1: read the trailer and the encryption dictionary (never inside an object stream).
    const probe = await makeParser(bytes, null, false).parseDocument()
    if (!probe.lookup(probe.trailerInfo.Encrypt)) {
      return { doc: await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }), encryption: null }
    }
    const info = readEncryptInfo(probe)
    const decryptor = await openStandardSecurity(info, password)
    if (!decryptor) throw new SourceLoadError('wrong-password', 'The password does not open this PDF for export.')
    const encryptRef = probe.trailerInfo.Encrypt

    // Pass 2: parse again, decrypting each object before object streams are unpacked.
    const context = await makeParser(bytes, (ref, obj) => decryptObject(ref, obj, decryptor, encryptRef), true).parseDocument()
    if (encryptRef instanceof PDFRef) context.delete(encryptRef)
    context.trailerInfo.Encrypt = undefined
    const Ctor = PDFDocument as unknown as new (context: PDFContext, ignoreEncryption: boolean, updateMetadata: boolean) => PDFDocument
    return { doc: new Ctor(context, false, false), encryption: { permissions: decryptor.permissions, opened: decryptor.opened } }
  } catch (error) {
    if (error instanceof SourceLoadError) throw error
    if (error instanceof UnsupportedEncryptionError) {
      throw new SourceLoadError('unsupported-encryption', `This PDF uses encryption the export engine cannot read (${error.message}).`, { cause: error })
    }
    throw new SourceLoadError('unreadable', 'The structure of this PDF could not be read for export.', { cause: error })
  }
}

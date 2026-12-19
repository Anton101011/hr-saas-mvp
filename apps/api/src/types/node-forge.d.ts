/** The part of node-forge used to open PKCS#12 (.pfx) certificates; the package ships no types. */
declare module 'node-forge' {
  interface Bag { key?: object; cert?: object }
  interface Pkcs12 { getBags(filter: { bagType: string }): Record<string, Bag[] | undefined> }
  const forge: {
    asn1: { fromDer(bytes: string): object };
    pkcs12: { pkcs12FromAsn1(asn1: object, strict: boolean, password: string): Pkcs12 };
    pki: { oids: Record<string, string>; privateKeyToPem(key: object): string; certificateToPem(cert: object): string };
  };
  export = forge;
}

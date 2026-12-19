import { createHash, createPrivateKey, createSign, X509Certificate } from 'node:crypto';
import forge = require('node-forge');

/**
 * XMLDSig for eSocial events (Manual de Orientação do Desenvolvedor, "Assinatura digital"): enveloped signature of the
 * whole event (Reference URI=""), inclusive C14N 1.0, RSA-SHA256 and SHA-256, the employer's ICP-Brasil A1 certificate
 * in KeyInfo. The events built in esocial.ts are already in canonical form (no XML declaration in the signed node set,
 * one default namespace, text escaped as C14N writes it), so the digest is taken over their bytes as they are.
 */
const DSIG = 'http://www.w3.org/2000/09/xmldsig#', C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';

export interface SigningCertificate { keyPem: string; certBase64: string; subject: string; cnpj: string | null; validFrom: Date; validTo: Date }

/** Opens an A1 certificate (.pfx/.p12): the private key and the certificate that matches it, not the chain's CAs. */
export function readPfx(pfx: Buffer, password: string): SigningCertificate {
  const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(pfx.toString('binary')), false, password);
  const bags = (type: string) => p12.getBags({ bagType: forge.pki.oids[type] })[forge.pki.oids[type]] ?? [];
  const key = [...bags('pkcs8ShroudedKeyBag'), ...bags('keyBag')].find(bag => bag.key)?.key;
  if (!key) throw new Error('The certificate file has no private key');
  const keyPem = forge.pki.privateKeyToPem(key), privateKey = createPrivateKey(keyPem);
  const cert = bags('certBag').flatMap(bag => bag.cert ? [new X509Certificate(forge.pki.certificateToPem(bag.cert))] : []).find(item => item.checkPrivateKey(privateKey));
  if (!cert) throw new Error('No certificate in the file matches its private key');
  // ICP-Brasil e-CNPJ: the subject CN is "RAZÃO SOCIAL:CNPJ" (DOC-ICP-04).
  const cnpj = /CN=[^\n]*:(\d{14})(?:\n|$)/.exec(cert.subject)?.[1] ?? null;
  return { keyPem, certBase64: cert.raw.toString('base64'), subject: cert.subject, cnpj, validFrom: new Date(cert.validFrom), validTo: new Date(cert.validTo) };
}

/** Signs one unsigned event: the Signature becomes the last child of <eSocial>, as the event XSDs require. */
export function signEvent(xml: string, cert: SigningCertificate): string {
  const doc = xml.replace(/^<\?xml[^>]*\?>/, '');
  if (!doc.startsWith('<eSocial xmlns="') || !doc.endsWith('</eSocial>') || doc.includes('<Signature')) throw new Error('Not an unsigned eSocial event');
  const digest = createHash('sha256').update(doc, 'utf8').digest('base64');
  const signedInfo = `<SignedInfo xmlns="${DSIG}"><CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod><SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></SignatureMethod><Reference URI=""><Transforms><Transform Algorithm="${DSIG}enveloped-signature"></Transform><Transform Algorithm="${C14N}"></Transform></Transforms><DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></DigestMethod><DigestValue>${digest}</DigestValue></Reference></SignedInfo>`;
  // SignedInfo is signed in its canonical form, which carries the xmldsig default namespace inherited from <Signature>.
  const value = createSign('RSA-SHA256').update(signedInfo, 'utf8').sign(cert.keyPem, 'base64');
  const signature = `<Signature xmlns="${DSIG}">${signedInfo.replace(` xmlns="${DSIG}"`, '')}<SignatureValue>${value}</SignatureValue><KeyInfo><X509Data><X509Certificate>${cert.certBase64}</X509Certificate></X509Data></KeyInfo></Signature>`;
  return `<?xml version="1.0" encoding="UTF-8"?>${doc.slice(0, -'</eSocial>'.length)}${signature}</eSocial>`;
}

/** Why the certificate cannot sign this employer's events now, or null when it can. */
export function certificateProblem(cert: SigningCertificate, employerCnpj: string, now: Date): string | null {
  if (now < cert.validFrom) return 'CERT_NOT_YET_VALID';
  if (now > cert.validTo) return 'CERT_EXPIRED';
  if (cert.cnpj && cert.cnpj.slice(0, 8) !== employerCnpj.slice(0, 8)) return 'CERT_OTHER_EMPLOYER';
  return null;
}

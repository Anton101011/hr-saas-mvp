import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash, createVerify, X509Certificate } from 'node:crypto';
import path from 'node:path';

const build = process.env.HR_API_BUILD ?? path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'main.js'));
const forge = require('node-forge');
const S = require(path.join(build, 'payroll/br/esocial-sign.js')), E = require(path.join(build, 'payroll/br/esocial.js'));
const employer = { cnpj: '12345678000195', environment: 2 };

/** A self-signed stand-in for an ICP-Brasil e-CNPJ A1, optionally behind a CA, packed as a password-protected .pfx. */
function pfx({ cn = 'TRANSPORTES TESTE LTDA:12345678000195', days = 365, start = -1, withCa = false, password = 'segredo' } = {}) {
  const make = (subject, issuer, signer, publicKey) => {
    const cert = forge.pki.createCertificate();
    cert.publicKey = publicKey; cert.serialNumber = String(Math.floor(Math.random() * 1e9));
    cert.validity.notBefore = new Date(Date.now() + start * 86400000); cert.validity.notAfter = new Date(Date.now() + days * 86400000);
    cert.setSubject(subject); cert.setIssuer(issuer); cert.sign(signer, forge.md.sha256.create());
    return cert;
  };
  const keys = forge.pki.rsa.generateKeyPair(2048), leafName = [{ name: 'countryName', value: 'BR' }, { name: 'commonName', value: cn }];
  let leaf, chain = [];
  if (withCa) {
    const ca = forge.pki.rsa.generateKeyPair(2048), caName = [{ name: 'commonName', value: 'AC TESTE' }];
    const caCert = make(caName, caName, ca.privateKey, ca.publicKey);
    leaf = make(leafName, caName, ca.privateKey, keys.publicKey); chain = [caCert];
  } else leaf = make(leafName, leafName, keys.privateKey, keys.publicKey);
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [...chain, leaf], password, { algorithm: '3des' });
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
}

/** Verifies like a receiver would: digest of the document without its Signature, then the RSA signature of SignedInfo. */
function verify(signed) {
  const sig = /<Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">.*<\/Signature>/.exec(signed)[0];
  const doc = signed.replace(/^<\?xml[^>]*\?>/, '').replace(sig, '');
  const digest = /<DigestValue>([^<]+)</.exec(sig)[1], value = /<SignatureValue>([^<]+)</.exec(sig)[1];
  const signedInfo = /<SignedInfo>.*<\/SignedInfo>/.exec(sig)[0].replace('<SignedInfo>', '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">');
  const cert = new X509Certificate(Buffer.from(/<X509Certificate>([^<]+)</.exec(sig)[1], 'base64'));
  return createHash('sha256').update(doc).digest('base64') === digest && createVerify('RSA-SHA256').update(signedInfo).verify(cert.publicKey, value, 'base64');
}

const event = () => E.buildS1010(employer, E.eventId(employer, '20261219120000', 1), { ...E.ESOCIAL_DEFAULT_RUBRICS.SALARIO, dscRubr: 'Salário "base" & d\'água <mês>' }, 'FOLHA', '2026-12');

test('reads the A1 certificate: key, matching certificate, CNPJ from the ICP-Brasil CN, validity', () => {
  const cert = S.readPfx(pfx(), 'segredo');
  assert.equal(cert.cnpj, '12345678000195');
  assert.match(cert.subject, /CN=TRANSPORTES TESTE LTDA:12345678000195/);
  assert.ok(cert.validTo > new Date() && cert.validFrom < new Date());
  assert.throws(() => S.readPfx(pfx(), 'errada'));
});

test('a .pfx with its CA chain signs with the leaf that matches the key', () => {
  const cert = S.readPfx(pfx({ withCa: true }), 'segredo');
  assert.equal(cert.cnpj, '12345678000195');
  assert.ok(verify(S.signEvent(event(), cert)));
});

test('signed event: enveloped, Reference URI="", RSA-SHA256 over canonical SignedInfo, Signature last in <eSocial>', () => {
  const signed = S.signEvent(event(), S.readPfx(pfx(), 'segredo'));
  assert.ok(verify(signed));
  assert.match(signed, /^<\?xml version="1\.0" encoding="UTF-8"\?><eSocial xmlns="http:\/\/www\.esocial\.gov\.br\/schema\/evt\/evtTabRubrica\/v_S_01_03_00"><evtTabRubrica Id="ID1123456780000002026121912000000001">/);
  assert.match(signed, /<\/evtTabRubrica><Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">.*<\/Signature><\/eSocial>$/);
  for (const algorithm of ['http://www.w3.org/TR/2001/REC-xml-c14n-20010315', 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', 'http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/04/xmlenc#sha256']) assert.ok(signed.includes(`Algorithm="${algorithm}"`), algorithm);
  assert.ok(signed.includes('<Reference URI="">'));
  assert.ok(signed.includes('<dscRubr>Salário "base" &amp; d\'água &lt;mês&gt;</dscRubr>'), 'text escaped as C14N writes it');
  assert.equal(verify(signed.replace('FOLHA', 'FOLHB')), false, 'any change breaks the signature');
  assert.throws(() => S.signEvent(signed, S.readPfx(pfx(), 'segredo')), /unsigned/);
});

test('certificate problems: not yet valid, expired, another employer; a CN without CNPJ is accepted', () => {
  const now = new Date();
  assert.equal(S.certificateProblem(S.readPfx(pfx(), 'segredo'), employer.cnpj, now), null);
  assert.equal(S.certificateProblem(S.readPfx(pfx(), 'segredo'), '12345678000276', now), null, 'same root, other establishment');
  assert.equal(S.certificateProblem(S.readPfx(pfx({ days: -1, start: -30 }), 'segredo'), employer.cnpj, now), 'CERT_EXPIRED');
  assert.equal(S.certificateProblem(S.readPfx(pfx({ start: 2, days: 30 }), 'segredo'), employer.cnpj, now), 'CERT_NOT_YET_VALID');
  assert.equal(S.certificateProblem(S.readPfx(pfx({ cn: 'OUTRA EMPRESA:99888777000100' }), 'segredo'), employer.cnpj, now), 'CERT_OTHER_EMPLOYER');
  assert.equal(S.readPfx(pfx({ cn: 'TESTE' }), 'segredo').cnpj, null);
});

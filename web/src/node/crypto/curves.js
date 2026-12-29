import { failure } from './errors.js';

export const CURVES = [
  { name: 'prime256v1', id: 3, size: 32, oid: '1.2.840.10045.3.1.7', jwk: 'P-256', aliases: ['P-256', 'secp256r1'] },
  { name: 'secp384r1', id: 4, size: 48, oid: '1.3.132.0.34', jwk: 'P-384', aliases: ['P-384'] },
  { name: 'secp521r1', id: 5, size: 66, oid: '1.3.132.0.35', jwk: 'P-521', aliases: ['P-521'] },
  { name: 'secp256k1', id: 12, size: 32, oid: '1.3.132.0.10', jwk: 'secp256k1', aliases: [] },
  { name: 'secp224r1', id: 2, size: 28, oid: '1.3.132.0.33', aliases: ['P-224'] },
  { name: 'prime192v1', id: 1, size: 24, oid: '1.2.840.10045.3.1.1', aliases: ['P-192', 'secp192r1'] },
  { name: 'brainpoolP256r1', id: 6, size: 32, oid: '1.3.36.3.3.2.8.1.1.7', aliases: [] },
  { name: 'brainpoolP384r1', id: 7, size: 48, oid: '1.3.36.3.3.2.8.1.1.11', aliases: [] },
  { name: 'brainpoolP512r1', id: 8, size: 64, oid: '1.3.36.3.3.2.8.1.1.13', aliases: [] },
];

export function curveNamed(name) {
  const curve = CURVES.find((each) => each.name === name || each.aliases.includes(name));
  if (!curve) throw failure(TypeError, 'ERR_CRYPTO_INVALID_CURVE', 'Invalid EC curve name');
  return curve;
}

export const getCurves = () => CURVES.map(({ name }) => name).sort();

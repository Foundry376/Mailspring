import { RegExpUtils } from 'mailspring-exports';
import { Value } from 'slate';

export function currentSignatureIdSlate(value: Value) {
  const sigNode = value.document
    .getBlocksByType('uneditable')
    .toArray()
    .find((a) => a.data.get('html').startsWith('<signature '));
  if (!sigNode) return null;

  const signatureRegex = RegExpUtils.mailspringSignatureRegex();
  const signatureMatch = signatureRegex.exec(sigNode.data.get('html'));
  return signatureMatch && signatureMatch[1];
}

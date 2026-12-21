import RegExpUtils from '../regexp-utils';

type DraftSignature = { id: string; body: string };

function numberOfTrailingBRs(text: string) {
  let count = 0;
  text = text.trim();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (text.endsWith('<br/>')) {
      text = text.substr(0, text.length - 5);
    } else if (text.endsWith('<div></div>')) {
      text = text.substr(0, text.length - 11);
    } else {
      break;
    }
    text = text.trim();
    count++;
  }
  return count;
}

// The quote can hold signatures of its own (from earlier Mailspring messages), which are part of
// the quoted text and never the draft's signature.
function splitAtQuote(body: string) {
  const quoteStart = body.search(RegExpUtils.nativeQuoteStartRegex());
  return quoteStart === -1
    ? { reply: body, quote: '' }
    : { reply: body.slice(0, quoteStart), quote: body.slice(quoteStart) };
}

export function currentSignature(body: string): DraftSignature | null {
  const match = RegExpUtils.mailspringSignatureRegex().exec(splitAtQuote(body).reply);
  if (!match) return null;
  const [element, id] = match;
  return { id, body: element.slice(element.indexOf('>') + 1, -'</signature>'.length) };
}

export function currentSignatureId(body: string) {
  return currentSignature(body)?.id ?? null;
}

// Puts the signature above the quote, replacing the one the body has. Without a signature, only
// removes the current one.
export function applySignature(body: string, signature: DraftSignature | null | undefined) {
  const { reply, quote } = splitAtQuote(body);
  const unsigned = reply.replace(RegExpUtils.mailspringSignatureRegex(), '');
  if (!signature) return `${unsigned}${quote}`;

  const isReplacing = unsigned !== reply;
  const spacer = isReplacing || numberOfTrailingBRs(unsigned) > 1 ? '' : '<br/>';
  return `${unsigned}${spacer}<signature id="${signature.id}">${signature.body}</signature>${quote}`;
}

import {
  parseConfigHead,
  parseConfigStream,
  requirePersistedConfig,
  splitConfigStream,
} from '@/features/config/document/stream';

function readSaveYaml({ doc, first, multiple }: ReturnType<typeof parseConfigStream>) {
  requirePersistedConfig(doc);
  const root = doc.toJS();
  if (!first.includes('<<')) return { doc, root, merged: root, multiple };
  // Only the capability checks that already support merge keys should see inherited fields.
  doc.setSchema('1.2', { merge: true });
  return { doc, root, merged: doc.toJS(), multiple };
}

function readPreviousYaml(content: string) {
  try {
    // The server copy may itself need repair. Only the submitted draft must
    // pass full validation, and only the old head can affect feature checks.
    return readSaveYaml(parseConfigHead(content));
  } catch {
    return {
      doc: undefined,
      root: undefined,
      merged: undefined,
      multiple: splitConfigStream(content).multiple,
    };
  }
}

// Keep raw and inherited values distinct. Only the head document applies,
// but writing or replacing a multi-document stream needs server support.
export function compareConfigYaml(
  content: string,
  previousContent?: string,
  expectedContent?: string
) {
  const current = readSaveYaml(parseConfigStream(content));
  const previous =
    previousContent === undefined
      ? undefined
      : previousContent === content
        ? current
        : readPreviousYaml(previousContent);
  const needsDocuments =
    current.multiple ||
    previous?.multiple ||
    (expectedContent !== undefined &&
      expectedContent !== previousContent &&
      splitConfigStream(expectedContent).multiple);

  const mappingChanged = (value: unknown, before: unknown) =>
    previous === undefined ? value !== undefined : JSON.stringify(value) !== JSON.stringify(before);

  return { current, previous, needsDocuments, mappingChanged };
}
export type YamlComparison = ReturnType<typeof compareConfigYaml>;
export type YamlRoot = YamlComparison['current']['root'];

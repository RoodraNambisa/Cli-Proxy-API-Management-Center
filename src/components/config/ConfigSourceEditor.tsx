import { useMemo, type Ref } from 'react';
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { EditorState } from '@codemirror/state';
import { yaml } from '@codemirror/lang-yaml';
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { keymap, type ViewUpdate } from '@codemirror/view';

// Strip a pasted file signature in the same undo step. Waiting for React to
// resync the value leaves a one-character offset during consecutive edits.
const stripPastedSignature = EditorState.transactionFilter.of((transaction) => {
  if (
    !transaction.docChanged ||
    !transaction.changes.touchesRange(0) ||
    transaction.newDoc.sliceString(0, 1) !== '\uFEFF'
  )
    return transaction;
  return [transaction, { changes: { from: 0, to: 1 }, sequential: true }];
});

type ConfigSourceEditorProps = {
  value: string;
  onChange: (value: string, update: ViewUpdate) => void;
  editorRef?: Ref<ReactCodeMirrorRef>;
  theme: 'light' | 'dark';
  editable: boolean;
  placeholder: string;
};

export default function ConfigSourceEditor({
  value,
  onChange,
  editorRef,
  theme,
  editable,
  placeholder,
}: ConfigSourceEditorProps) {
  const extensions = useMemo(
    () => [
      stripPastedSignature,
      yaml(),
      search(),
      highlightSelectionMatches(),
      keymap.of(searchKeymap),
    ],
    []
  );

  return (
    <CodeMirror
      ref={editorRef}
      value={value}
      onChange={onChange}
      extensions={extensions}
      theme={theme}
      editable={editable}
      readOnly={!editable}
      placeholder={placeholder}
      height="100%"
      style={{ height: '100%' }}
      basicSetup={{
        lineNumbers: true,
        highlightActiveLineGutter: true,
        highlightActiveLine: true,
        foldGutter: true,
        dropCursor: true,
        allowMultipleSelections: true,
        indentOnInput: true,
        bracketMatching: true,
        closeBrackets: true,
        autocompletion: false,
        rectangularSelection: true,
        crosshairCursor: false,
        highlightSelectionMatches: true,
        closeBracketsKeymap: true,
        searchKeymap: true,
        foldKeymap: true,
        completionKeymap: false,
        lintKeymap: true,
      }}
    />
  );
}

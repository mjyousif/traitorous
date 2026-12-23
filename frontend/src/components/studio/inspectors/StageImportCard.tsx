import {
  ClipboardPaste,
  Copy,
  Download,
  FileCode2,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { copyText } from '../../../utils/clipboard';
import {
  buildStageAiPrompt,
  exportStagePayload,
} from '../../../utils/studio/stageAiPrompts';
import { importStagePayload } from '../../../utils/studio/stageImport';
import type {
  StudioDraft,
  StudioStage,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import styles from './StudioInspector.module.css';

export interface StageImportCardProps {
  draft: StudioDraft;
  stage: StudioStage;
  title?: string;
  accept?: string;
  hint?: string;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

export function StageImportCard({
  draft,
  stage,
  title = 'AI / File Import & Export',
  accept = '.json,application/json',
  hint = 'Upload or paste JSON generated externally, export the current stage, or copy an AI schema prompt.',
  onCommitDraft,
  triggerToast,
}: StageImportCardProps) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const applyRaw = (rawText: string, filename = '') => {
    setError(null);
    try {
      const outcome = importStagePayload(draft, stage, rawText, filename);
      onCommitDraft(() => outcome.draft, {
        recordUndo: true,
        syncEdges: stage === 'nodes' || stage === 'publish',
      });
      setPasteOpen(false);
      setPasteText('');
      triggerToast?.(outcome.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    applyRaw(text, file.name);
  };

  const handleExport = () => {
    const { filename, content } = exportStagePayload(draft, stage);
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyPrompt = async () => {
    const prompt = buildStageAiPrompt(draft, stage);
    if (await copyText(prompt)) {
      triggerToast?.(`Copied AI ${stage} prompt to clipboard.`);
    } else {
      setPasteOpen(true);
      setPasteText(prompt);
      triggerToast?.('Clipboard unavailable — prompt shown in box below.');
    }
  };

  return (
    <div
      className={styles.sectionCard}
      data-testid={`studio-import-card-${stage}`}
    >
      <h3 className={styles.sectionTitle}>
        <FileCode2
          size={12}
          style={{ verticalAlign: 'text-bottom', marginRight: 5 }}
        />
        {title}
      </h3>
      <p className={styles.mutedHint}>{hint}</p>

      <div className={styles.row2}>
        <label className={styles.fileDropLabel}>
          <Upload size={13} />
          <span>Upload File</span>
          <input
            type="file"
            accept={accept}
            data-testid={`studio-import-file-${stage}`}
            className={styles.hiddenFileInput}
            onChange={(e) => {
              void handleFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        <Button
          size="sm"
          variant="secondary"
          data-testid={`studio-toggle-paste-${stage}`}
          onClick={() => {
            setPasteOpen((v) => !v);
            setError(null);
          }}
        >
          <ClipboardPaste size={13} />
          <span>{pasteOpen ? 'Close Paste' : 'Paste Code'}</span>
        </Button>
      </div>

      <div className={styles.row2}>
        <Button
          size="sm"
          variant="ghost"
          data-testid={`studio-export-stage-${stage}`}
          onClick={handleExport}
        >
          <Download size={13} />
          <span>Export JSON</span>
        </Button>
        <Button
          size="sm"
          variant="ghost"
          data-testid={`studio-copy-prompt-${stage}`}
          onClick={() => void handleCopyPrompt()}
        >
          <Copy size={13} />
          <span>Copy AI Prompt</span>
        </Button>
      </div>

      {pasteOpen && (
        <div className={styles.pasteBox}>
          <textarea
            rows={5}
            className={styles.pasteTextarea}
            data-testid={`studio-paste-textarea-${stage}`}
            placeholder="Paste JSON (or labeled SVG on Borders)..."
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
          />
          <Button
            size="sm"
            variant="primary"
            fullWidth
            disabled={!pasteText.trim()}
            data-testid={`studio-import-paste-${stage}`}
            onClick={() => applyRaw(pasteText)}
          >
            Apply to Studio
          </Button>
        </div>
      )}

      {error && (
        <div className={styles.importError} role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
